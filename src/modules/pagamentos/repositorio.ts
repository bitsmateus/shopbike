/*
 * Cartão pela Rede no pedido (Passos 17 e 19). Fluxo:
 * 1. A página do pedido manda 1 ou 2 cartões (ou 1 cartão + Pix); aqui eles são conferidos e vão para a Rede
 *    só em memória.
 * 2. A Rede autoriza SEM capturar (ou pede autenticação no banco, 3DS 2). As partes de uma tentativa
 *    formam uma cobrança (mesmo `grupo`; 1 cartão = grupo de 1). Se uma parte falha, as autorizadas
 *    são canceladas: nada é cobrado.
 *    Pix + cartão: o cartão é autorizado primeiro; depois a página mostra o QR do resto (./pix.ts, mesmo grupo).
 *    Sem o Pix pago, o pedido expira e a autorização é cancelada.
 * 3. Cobrança completa (todas as partes autorizadas e o Pix pago, se houver): o pedido passa pelo antifraude de novo (com
 *    titular, 3DS e cartões tentados). Nota boa → "Pago" e as autorizações são capturadas. Revisão →
 *    "Em análise" com as autorizações seguras.
 * 4. Na fila: aprovar captura; recusar cancela as autorizações (nada foi cobrado).
 * 5. Pedido cancelado ou expirado com autorização aberta: a autorização é cancelada.
 * A rotina de cada minuto refaz capturas e cancelamentos que falharam e confere as autenticações
 * que o cliente não terminou.
 */
import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, lte, lt, or, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import { STATUS_VENDIDOS, type StatusPedido } from "@/modules/pedidos";
import { confirmarPagamento } from "@/modules/pedidos/repositorio";
import { LIMITE_SEM_CONFIRMACAO_REDE } from "@/modules/precos/parcelamento";
import { redeAcimaDe12x } from "@/modules/precos/repositorio";
import { autorizar, cancelar, capturar, consultar } from "./rede";
import {
  AUTENTICACAO_MINUTOS,
  binEFinal,
  configRede,
  dividirEmDoisCartoes,
  dividirPixECartao,
  dividirPixEDoisCartoes,
  doisCartoesLigado,
  esperaAcertoMin,
  limitador,
  MAX_ACERTOS_AUTOMATICOS,
  MAX_TENTATIVAS_PEDIDO,
  mensagemRecusaCliente,
  pixCartaoLigado,
  recusaPorParcelas,
  redeConfigurada,
  situacaoDoGrupo,
  STATUS_FALHOS,
  textoRecusa,
  titularConfere,
  validarCartao,
  type Aparelho3DS,
  type Autorizacao,
  type Cartao,
  type CartaoEntrada,
  type DadosTransacao,
  type Parte,
} from "./regras";
import { pixLigado } from "./pix-regras";

const { pedido, pagamento, pagamentoPix, pedidoHistorico, vinculo, integracaoLog } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

type Pagamento = typeof pagamento.$inferSelect;
/** Pagamento em curso: não deixa começar outro no mesmo pedido (a não ser que a cobrança dele já tenha falhado). */
const EM_CURSO = ["enviando", "autenticando", "autorizado", "desconhecido"];
const INDISPONIVEL = "O pagamento com cartão está indisponível no momento. Fale com a gente no WhatsApp.";

export const cartaoDisponivel = () => redeConfigurada(configRede());
/** Pix + cartão: precisa do cartão, do Pix e da chave própria */
const pixCartaoDisponivel = () => pixCartaoLigado() && pixLigado() && cartaoDisponivel();
/** depois do cartão autorizado, o cliente tem pelo menos isto para pagar o Pix (o QR vence 2 min antes) */
const PRAZO_PIX_DEPOIS_DO_CARTAO_MIN = 20;

const urlDaLoja = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
const reaisTexto = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/** ordem da parte dentro da cobrança, pelo número da tentativa na referência (10234-3 → 3) */
const ordemDa = (referencia: string) => Number(referencia.split("-").pop());
const emOrdem = <T extends { referencia: string }>(l: T[]) => [...l].sort((a, b) => ordemDa(a.referencia) - ordemDa(b.referencia));

/** Situação de cada cobrança (grupo) a partir das partes. */
function situacoes(partes: { grupo: string; status: string }[]) {
  const porGrupo = new Map<string, string[]>();
  for (const p of partes) porGrupo.set(p.grupo, [...(porGrupo.get(p.grupo) ?? []), p.status]);
  return new Map([...porGrupo].map(([g, s]) => [g, situacaoDoGrupo(s)]));
}

/** Log da integração: só códigos e status, nunca cartão nem dado pessoal. */
async function log(pedidoId: string, operacao: string, resultado: "ok" | "aviso" | "erro", mensagem: string, ms?: number) {
  await db().insert(integracaoLog).values({ servico: "rede", operacao, pedidoId, resultado, mensagem: mensagem.slice(0, 300), ms: ms ?? null });
}

async function historico(pedidoId: string, motivo: string) {
  const [p] = await db().select({ status: pedido.status }).from(pedido).where(eq(pedido.id, pedidoId));
  if (p) await db().insert(pedidoHistorico).values({ pedidoId, de: p.status, para: p.status, motivo: motivo.slice(0, 500), quem: "Rede" });
}

const porIp = limitador();

export type EntradaCartao = { cartao: CartaoEntrada; aparelho?: Aparelho3DS };
export type EntradaDoisCartoes = { cartoes: [CartaoEntrada, CartaoEntrada]; primeiraCentavos: number; aparelho?: Aparelho3DS };
export type EntradaPixECartao = { cartao: CartaoEntrada; cartaoCentavos: number; aparelho?: Aparelho3DS };
export type EntradaPixEDoisCartoes = { cartoes: [CartaoEntrada, CartaoEntrada]; cartoesCentavos: [number, number]; aparelho?: Aparelho3DS };
export type ResultadoCartao =
  /** pix: cartão autorizado, falta pagar o resto no Pix */
  | { ok: true; status: "pago" | "em_analise" | "verificando" | "pix" }
  | { ok: true; status: "autenticar"; url: string }
  | { ok: false; erro: string };

/** Cobra o pedido em 1 cartão. Nunca grava nem loga o cartão. */
export async function pagarComCartao(token: string, e: EntradaCartao, ctx: { ip?: string; navegador?: string }): Promise<ResultadoCartao> {
  return cobrar(token, [e.cartao], null, e.aparelho, ctx);
}

type Divisao = { tipo: "dois"; primeiraCentavos: number } | { tipo: "pix"; cartoesCentavos: number[] };

/** Pix + cartão (Passo 19): autoriza o cartão; o resto vai num Pix. Sem o Pix pago, a autorização é cancelada. */
export async function pagarComPixECartao(token: string, e: EntradaPixECartao, ctx: { ip?: string; navegador?: string }): Promise<ResultadoCartao> {
  if (!pixCartaoDisponivel()) return { ok: false, erro: "O pagamento com Pix + cartão não está disponível. Pague com um cartão só." };
  return cobrar(token, [e.cartao], { tipo: "pix", cartoesCentavos: [e.cartaoCentavos] }, e.aparelho, ctx);
}

/** Pix + 2 cartões: os dois cartões autorizados (se um falha, o outro é cancelado) e depois o Pix do resto. */
export async function pagarComPixEDoisCartoes(token: string, e: EntradaPixEDoisCartoes, ctx: { ip?: string; navegador?: string }): Promise<ResultadoCartao> {
  if (!pixCartaoDisponivel() || !doisCartoesLigado()) return { ok: false, erro: "O pagamento com Pix + 2 cartões não está disponível. Pague com um cartão só." };
  return cobrar(token, e.cartoes, { tipo: "pix", cartoesCentavos: e.cartoesCentavos }, e.aparelho, ctx);
}

/** Cobra o pedido em 2 cartões (Passo 19): se um falhar, a autorização do outro é cancelada. */
export async function pagarComDoisCartoes(token: string, e: EntradaDoisCartoes, ctx: { ip?: string; navegador?: string }): Promise<ResultadoCartao> {
  if (!doisCartoesLigado()) return { ok: false, erro: "O pagamento com 2 cartões não está disponível. Pague com um cartão só." };
  return cobrar(token, e.cartoes, { tipo: "dois", primeiraCentavos: e.primeiraCentavos }, e.aparelho, ctx);
}

const ORDINAL = ["1º", "2º"];

async function cobrar(token: string, entradas: CartaoEntrada[], divisao: Divisao | null, aparelho: Aparelho3DS | undefined, ctx: { ip?: string; navegador?: string }): Promise<ResultadoCartao> {
  const cfg = configRede();
  if (!redeConfigurada(cfg)) return { ok: false, erro: INDISPONIVEL };
  const dois = entradas.length === 2;
  const cartoes: Cartao[] = [];
  for (const [i, c] of entradas.entries()) {
    const v = validarCartao(c);
    if (!v.ok) return dois ? { ok: false, erro: `${ORDINAL[i]} cartão: ${v.erro}` } : v;
    cartoes.push(v.cartao);
  }
  if (dois && cartoes[0].numero === cartoes[1].numero) return { ok: false, erro: "Use dois cartões diferentes." };
  if (ctx.ip && porIp(ctx.ip)) return { ok: false, erro: "Muitas tentativas de pagamento. Aguarde alguns minutos e tente de novo." };

  const agora = new Date();
  const preparo = await db().transaction(async (tx) => {
    const [p] = await tx
      .select({ id: pedido.id, numero: pedido.numero, status: pedido.status, forma: pedido.formaPagamento, total: pedido.totalCentavos, parcelas: pedido.parcelas, expiraEm: pedido.expiraEm, contato: pedido.contato })
      .from(pedido)
      .where(eq(pedido.token, token))
      .for("update");
    if (!p) return { ok: false as const, erro: "Pedido não encontrado." };
    if (p.status !== "aguardando_pagamento") return { ok: false as const, erro: "Este pedido não está aguardando pagamento." };
    if (p.forma !== "cartao" || p.total <= 0) return { ok: false as const, erro: "Este pedido não é pago com cartão." };
    if (p.expiraEm && p.expiraEm <= agora) return { ok: false as const, erro: "O prazo deste pedido acabou. Faça o pedido de novo." };
    const limite = redeAcimaDe12x() ? 21 : LIMITE_SEM_CONFIRMACAO_REDE;
    if (p.parcelas > limite) return { ok: false as const, erro: `Parcelamento acima de ${limite}x indisponível. Fale com a gente no WhatsApp.` };
    let partes: Parte[] = [{ valorCentavos: p.total, parcelas: p.parcelas }];
    let pixCentavos: number | null = null;
    if (divisao?.tipo === "dois") {
      const d = dividirEmDoisCartoes(p.total, divisao.primeiraCentavos, p.parcelas);
      if (!d.ok) return d;
      partes = d.partes;
    } else if (divisao?.tipo === "pix") {
      const [c1 = 0, c2] = divisao.cartoesCentavos;
      if (dois) {
        const d = dividirPixEDoisCartoes(p.total, c1, c2 ?? 0, p.parcelas);
        if (!d.ok) return d;
        partes = d.partes;
        pixCentavos = d.pixCentavos;
      } else {
        const d = dividirPixECartao(p.total, c1, p.parcelas);
        if (!d.ok) return d;
        partes = [d.cartao];
        pixCentavos = d.pixCentavos;
      }
    }
    const anteriores = await tx.select({ status: pagamento.status, grupo: pagamento.grupo }).from(pagamento).where(eq(pagamento.pedidoId, p.id));
    const sit = situacoes(anteriores);
    if (anteriores.some((a) => EM_CURSO.includes(a.status) && sit.get(a.grupo) !== "falhou")) return { ok: false as const, erro: "Já existe um pagamento em andamento neste pedido. Aguarde a confirmação." };
    if (sit.size >= MAX_TENTATIVAS_PEDIDO) return { ok: false as const, erro: "Limite de tentativas de cartão neste pedido. Fale com a gente no WhatsApp." };
    const grupo = `${p.numero}-${anteriores.length + 1}`;
    const pgs: Pagamento[] = [];
    for (const [i, c] of cartoes.entries()) {
      const { bin, final } = binEFinal(c.numero);
      const [pg] = await tx
        .insert(pagamento)
        .values({ pedidoId: p.id, referencia: `${p.numero}-${anteriores.length + 1 + i}`, grupo, valorCentavos: partes[i].valorCentavos, pixCentavos, parcelas: partes[i].parcelas, bin, final, titularConfere: titularConfere(c.titular, p.contato.nome) })
        .returning();
      pgs.push(pg);
      // todo cartão tentado entra na rede de vínculos (lista de bloqueio, "muitos cartões")
      await tx.insert(vinculo).values({ pedidoId: p.id, documento: p.contato.documento, tipo: "cartao", valor: `${bin}|${final}` }).onConflictDoNothing();
    }
    // a autenticação no banco leva alguns minutos: a reserva não acaba no meio dela
    const minimo = new Date(agora.getTime() + AUTENTICACAO_MINUTOS * 60_000);
    if (p.expiraEm && p.expiraEm < minimo) await tx.update(pedido).set({ expiraEm: minimo }).where(eq(pedido.id, p.id));
    return { ok: true as const, pgs };
  });
  if (!preparo.ok) return preparo;

  const resultados: { pg: Pagamento; r: ResultadoCartao }[] = [];
  for (const [i, pg] of preparo.pgs.entries()) {
    // o 1º cartão foi recusado: o 2º nem vai para a Rede
    if (resultados.some((x) => !x.r.ok)) {
      await db().update(pagamento).set({ status: "cancelado", mensagemRetorno: "Não enviado: o outro cartão foi recusado", atualizadoEm: new Date() }).where(eq(pagamento.id, pg.id));
      continue;
    }
    const retorno = `${urlDaLoja()}/api/rede/retorno?pedido=${encodeURIComponent(token)}&pg=${pg.id}`;
    const inicio = Date.now();
    const r = await autorizar({
      referencia: pg.referencia,
      valorCentavos: pg.valorCentavos,
      parcelas: pg.parcelas,
      cartao: cartoes[i],
      tresDS: cfg.tresDS ? { aparelho, navegador: ctx.navegador ?? "", urlSucesso: `${retorno}&r=ok`, urlFalha: `${retorno}&r=falha` } : undefined,
    });
    resultados.push({ pg, r: await aplicarAutorizacao(pg, r, Date.now() - inicio, dois ? `${ORDINAL[i]} cartão (final ${pg.final}): ` : "") });
  }

  const recusa = resultados.find((x) => !x.r.ok);
  if (recusa && !recusa.r.ok) return dois ? { ok: false, erro: `${recusa.r.erro} A cobrança nos 2 cartões foi desfeita.` } : recusa.r;
  const autenticar = resultados.find((x) => x.r.ok && x.r.status === "autenticar");
  if (autenticar) {
    // o cliente vai agora para o banco deste cartão; o link do outro fica guardado para a volta
    await db().update(pagamento).set({ urlAutenticacao: null }).where(eq(pagamento.id, autenticar.pg.id));
    return autenticar.r;
  }
  return resultados[resultados.length - 1].r;
}

async function aplicarAutorizacao(pg: Pagamento, r: Autorizacao, ms: number, prefixo: string): Promise<ResultadoCartao> {
  const d = r.dados;
  const base = { tid: d.tid || null, nsu: d.nsu || null, autorizacao: d.autorizacao || null, codigoRetorno: d.codigo || null, mensagemRetorno: d.mensagem || null, atualizadoEm: new Date() };
  if (r.resultado === "aprovado") {
    await log(pg.pedidoId, "autorizacao", "ok", `Autorizado (código ${d.codigo}, ${pg.parcelas}x)`, ms);
    return aprovar(pg, "enviando", base, false);
  }
  if (r.resultado === "autenticar") {
    await db().update(pagamento).set({ ...base, status: "autenticando", urlAutenticacao: r.url }).where(eq(pagamento.id, pg.id));
    await log(pg.pedidoId, "autorizacao", "ok", `Autenticação no banco (3DS) pedida (código ${d.codigo})`, ms);
    return { ok: true, status: "autenticar", url: r.url };
  }
  if (r.resultado === "recusado") {
    if (r.erroConfig) {
      await db().update(pagamento).set({ ...base, status: "erro" }).where(eq(pagamento.id, pg.id));
      await log(pg.pedidoId, "autorizacao", "erro", r.erroConfig, ms);
      console.log(JSON.stringify({ nivel: "erro", evento: "rede.configuracao", motivo: r.erroConfig }));
      await avaliarCobranca(pg.grupo);
      return { ok: false, erro: INDISPONIVEL };
    }
    const parcelas = recusaPorParcelas(d.mensagem, pg.parcelas);
    await db().update(pagamento).set({ ...base, status: "recusado", recusaParcelas: parcelas }).where(eq(pagamento.id, pg.id));
    await log(pg.pedidoId, "autorizacao", "aviso", `Recusado (código ${d.codigo || "-"})`, ms);
    await historico(pg.pedidoId, textoRecusa(parcelas ? `Cartão recusado pelo número de parcelas (${pg.parcelas}x)` : `Cartão recusado${prefixo ? ` (final ${pg.final})` : ""}`, d));
    await avaliarCobranca(pg.grupo);
    return { ok: false, erro: `${prefixo}${mensagemRecusaCliente(pg.parcelas, parcelas)}` };
  }
  // sem resposta: a rotina consulta pela referência
  await db().update(pagamento).set({ ...base, status: "desconhecido" }).where(eq(pagamento.id, pg.id));
  await log(pg.pedidoId, "autorizacao", "erro", "Sem resposta da Rede: a consulta confere em seguida", ms);
  await historico(pg.pedidoId, "A Rede não respondeu ao pagamento com cartão; conferindo pela consulta");
  return { ok: true, status: "verificando" };
}

/** Autorização aprovada: grava (só um processo vence, pela condição no status) e confere a cobrança inteira. */
async function aprovar(pg: Pagamento, de: string, campos: Partial<Pagamento>, tresDS: boolean): Promise<ResultadoCartao> {
  const [ganhou] = await db()
    .update(pagamento)
    .set({ ...campos, status: "autorizado", tresDS, urlAutenticacao: null })
    .where(and(eq(pagamento.id, pg.id), eq(pagamento.status, de)))
    .returning({ id: pagamento.id });
  if (!ganhou) return { ok: true, status: "verificando" };
  return avaliarCobranca(pg.grupo);
}

/**
 * Confere a cobrança (1 ou 2 cartões) depois de qualquer mudança numa parte:
 * - alguma parte falhou → as autorizadas são canceladas na Rede (nada é cobrado);
 * - todas autorizadas → o pedido passa pelo antifraude e as autorizações são capturadas se ele aprovar;
 * - senão espera a outra parte (banco ou consulta).
 * Pedido que não aguarda mais pagamento (expirou no meio) tem as autorizações canceladas.
 */
export async function avaliarCobranca(grupo: string): Promise<ResultadoCartao> {
  const partes = emOrdem(await db().select().from(pagamento).where(eq(pagamento.grupo, grupo)));
  if (!partes.length) return { ok: false, erro: "Pagamento não encontrado." };
  const pedidoId = partes[0].pedidoId;
  const s = situacaoDoGrupo(partes.map((p) => p.status));
  if (s === "falhou") {
    if (partes.some((p) => p.status === "autorizado")) await acertarCartao(pedidoId);
    return { ok: false, erro: "O pagamento não foi concluído. Nada foi cobrado." };
  }
  if (s === "aguardando") return { ok: true, status: "verificando" };
  // Pix + cartão: o cartão está autorizado; a cobrança só fecha com o Pix pago
  const pixCentavos = partes[0].pixCentavos;
  let pixPago: { tid: string | null; valorCentavos: number } | undefined;
  if (pixCentavos) {
    [pixPago] = await db()
      .select({ tid: pagamentoPix.tid, valorCentavos: pagamentoPix.valorCentavos })
      .from(pagamentoPix)
      .where(and(eq(pagamentoPix.grupo, grupo), eq(pagamentoPix.status, "pago")))
      .orderBy(asc(pagamentoPix.pagoEm))
      .limit(1);
    if (!pixPago) {
      // o cliente ganha tempo para pagar o Pix (a autenticação no banco pode ter comido a reserva)
      await db()
        .update(pedido)
        .set({ expiraEm: new Date(Date.now() + PRAZO_PIX_DEPOIS_DO_CARTAO_MIN * 60_000), atualizadoEm: new Date() })
        .where(and(eq(pedido.id, pedidoId), eq(pedido.status, "aguardando_pagamento"), lt(pedido.expiraEm, new Date(Date.now() + PRAZO_PIX_DEPOIS_DO_CARTAO_MIN * 60_000))));
      return { ok: true, status: "pix" };
    }
  }
  const textoCartao = (p: Pagamento) => `${p.parcelas}x, final ${p.final}${p.tresDS ? ", com autenticação do banco (3DS)" : ""}`;
  const motivo = pixPago
    ? partes.length === 1
      ? `Pix + cartão: ${reaisTexto(partes[0].valorCentavos)} autorizados no cartão (${textoCartao(partes[0])}) e ${reaisTexto(pixPago.valorCentavos)} pagos no Pix (TID ${pixPago.tid})`
      : `Pix + 2 cartões: ${partes.map((p) => `${reaisTexto(p.valorCentavos)} no cartão (${textoCartao(p)})`).join(" e ")} autorizados e ${reaisTexto(pixPago.valorCentavos)} pagos no Pix (TID ${pixPago.tid})`
    : partes.length === 1
      ? `Cartão autorizado na Rede${partes[0].tresDS ? " com autenticação do banco (3DS)" : ""} (${partes[0].parcelas}x, final ${partes[0].final})`
      : `2 cartões autorizados na Rede: ${partes.map((p) => `${reaisTexto(p.valorCentavos)} em ${p.parcelas}x no final ${p.final}${p.tresDS ? " (3DS)" : ""}`).join(" e ")}`;
  const c = await confirmarPagamento(pedidoId, motivo, { tipo: "sistema" });
  await acertarCartao(pedidoId);
  if (c.ok) return { ok: true, status: c.status === "pago" ? "pago" : "em_analise" };
  // outro processo confirmou antes (as duas partes chegaram juntas)
  const [p] = await db().select({ status: pedido.status }).from(pedido).where(eq(pedido.id, pedidoId));
  if (p?.status === "em_analise") return { ok: true, status: "em_analise" };
  if (p && STATUS_VENDIDOS.includes(p.status as StatusPedido)) return { ok: true, status: "pago" };
  return { ok: false, erro: "O prazo deste pedido acabou antes da confirmação. Nada foi cobrado: a autorização foi cancelada." };
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Confere na Rede um pagamento esperando o banco (3DS) ou sem resposta. `banco` = por qual URL o banco
 * devolveu o cliente ("ok"/"falha"): aí consulta mais de uma vez, porque logo depois a transação pode
 * ainda não aparecer. `expirar` encerra a autenticação que passou do prazo (nada foi cobrado).
 */
export async function resolverPagamento(id: string, o: { banco?: "ok" | "falha"; expirar?: boolean; esperasMs?: number[] } = {}): Promise<void> {
  const [pg] = await db().select().from(pagamento).where(eq(pagamento.id, id));
  if (!pg || !["autenticando", "desconhecido"].includes(pg.status)) return;
  const esperas = o.banco ? (o.esperasMs ?? [0, 2000, 3000]) : [0];
  let c: Awaited<ReturnType<typeof consultar>> = { erro: "sem consulta" };
  for (const ms of esperas) {
    if (ms) await esperar(ms);
    c = await consultar({ tid: pg.tid, referencia: pg.referencia });
    // TID não achado: tenta pela referência
    if (!("erro" in c) && !c.achou && pg.tid) c = await consultar({ referencia: pg.referencia });
    if (!("erro" in c) && c.achou && !c.pendente) break;
  }
  if ("erro" in c) {
    await log(pg.pedidoId, "consulta", "erro", c.erro);
    return;
  }
  const veioDo3DS = pg.status === "autenticando";
  if (c.achou && c.aprovado) {
    const d = c.dados;
    await log(pg.pedidoId, "consulta", "ok", `Aprovado na consulta (status ${c.status || "-"}, código ${d.codigo})`);
    await aprovar(pg, pg.status, { tid: d.tid || pg.tid, nsu: d.nsu || null, autorizacao: d.autorizacao || null, codigoRetorno: d.codigo, mensagemRetorno: d.mensagem || null, atualizadoEm: new Date() }, veioDo3DS);
    return;
  }
  if (c.achou && !c.pendente) {
    const parcelas = recusaPorParcelas(`${c.dados.mensagem} ${c.tresDS?.mensagem ?? ""}`, pg.parcelas);
    const [mudou] = await db()
      .update(pagamento)
      .set({ status: "recusado", recusaParcelas: parcelas, codigoRetorno: c.dados.codigo || null, mensagemRetorno: c.dados.mensagem || c.tresDS?.mensagem || null, urlAutenticacao: null, atualizadoEm: new Date() })
      .where(and(eq(pagamento.id, pg.id), eq(pagamento.status, pg.status)))
      .returning({ id: pagamento.id });
    if (mudou) {
      await log(pg.pedidoId, "consulta", "aviso", `Recusado na consulta (código ${c.dados.codigo || "-"}${c.tresDS ? `, 3DS ${c.tresDS.codigo}` : ""})`);
      await historico(pg.pedidoId, textoRecusa(veioDo3DS ? `Cartão recusado na autenticação do banco (final ${pg.final})` : `Cartão recusado (final ${pg.final})`, c.dados, c.tresDS));
      await avaliarCobranca(pg.grupo);
    }
    return;
  }
  // ainda pendente ou não achada na Rede
  if (!o.expirar && o.banco !== "falha") return;
  const [mudou] = await db()
    .update(pagamento)
    .set({ status: veioDo3DS ? "abandonado" : "recusado", urlAutenticacao: null, atualizadoEm: new Date() })
    .where(and(eq(pagamento.id, pg.id), eq(pagamento.status, pg.status)))
    .returning({ id: pagamento.id });
  if (mudou) {
    await historico(
      pg.pedidoId,
      o.banco === "falha" ? `Compra não autenticada no banco (final ${pg.final}). Nada foi cobrado.` : veioDo3DS ? `Autenticação no banco não concluída em ${AUTENTICACAO_MINUTOS} minutos (final ${pg.final}). Nada foi cobrado.` : "A Rede não tem esta transação: nada foi cobrado.",
    );
    await avaliarCobranca(pg.grupo);
  }
}

/**
 * Volta do banco (3DS): confere o pagamento na Rede. O resultado nunca vem da URL. `pagamentoId` diz
 * de qual cartão o cliente voltou (com 2 cartões há duas autenticações).
 */
export async function retornoDoBanco(token: string, banco: "ok" | "falha" | undefined, esperasMs?: number[], pagamentoId?: string) {
  const [pg] = await db()
    .select({ id: pagamento.id })
    .from(pagamento)
    .innerJoin(pedido, eq(pedido.id, pagamento.pedidoId))
    .where(and(eq(pedido.token, token), eq(pagamento.status, "autenticando"), pagamentoId ? eq(pagamento.id, pagamentoId) : undefined))
    .orderBy(desc(pagamento.criadoEm))
    .limit(1);
  if (!pg) return;
  // o cliente já passou pelo banco deste cartão: o link não é mais oferecido
  await db().update(pagamento).set({ urlAutenticacao: null }).where(eq(pagamento.id, pg.id));
  await resolverPagamento(pg.id, { banco, esperasMs });
}

/**
 * Captura ou cancela as autorizações abertas do pedido: cobrança que falhou (o outro cartão foi
 * recusado) ou pedido cancelado/barrado cancela; pedido vendido com a cobrança completa captura;
 * aguardando ou em análise não mexe. Captura/cancelamento que falha tenta de novo pela rotina
 * (2, 4, 8… min); cancelamento que não sai vira estorno pendente.
 */
export async function acertarCartao(pedidoId: string, agora = new Date()): Promise<void> {
  const [p] = await db().select({ status: pedido.status }).from(pedido).where(eq(pedido.id, pedidoId));
  if (!p) return;
  const status = p.status as StatusPedido;
  const vendido = STATUS_VENDIDOS.includes(status);
  const encerrado = status === "cancelado" || status === "bloqueado";
  const todas = await db().select({ id: pagamento.id, grupo: pagamento.grupo, status: pagamento.status }).from(pagamento).where(eq(pagamento.pedidoId, pedidoId));
  const sit = situacoes(todas);
  const acao = new Map<string, "capturar" | "cancelar">();
  for (const a of todas) {
    if (a.status !== "autorizado") continue;
    if (encerrado || sit.get(a.grupo) === "falhou") acao.set(a.id, "cancelar");
    else if (vendido && sit.get(a.grupo) === "completa") acao.set(a.id, "capturar");
  }
  if (!acao.size) return;
  // reserva a vez (só um processo acerta cada pagamento)
  const meus = await db()
    .update(pagamento)
    .set({ proximoAcertoEm: new Date(agora.getTime() + 2 * 60_000) })
    .where(and(inArray(pagamento.id, [...acao.keys()]), eq(pagamento.status, "autorizado"), or(isNull(pagamento.proximoAcertoEm), lte(pagamento.proximoAcertoEm, agora))))
    .returning();
  for (const pg of meus) {
    if (!pg.tid) continue;
    const capturarAgora = acao.get(pg.id) === "capturar";
    const inicio = Date.now();
    const r = capturarAgora ? await capturar(pg.tid, pg.valorCentavos) : await cancelar(pg.tid, pg.valorCentavos);
    const ms = Date.now() - inicio;
    const op = capturarAgora ? "captura" : "cancelamento";
    if (r.ok) {
      await db()
        .update(pagamento)
        .set(capturarAgora ? { status: "capturado", capturadoEm: new Date(), proximoAcertoEm: null, atualizadoEm: new Date() } : { status: "cancelado", canceladoEm: new Date(), proximoAcertoEm: null, atualizadoEm: new Date() })
        .where(eq(pagamento.id, pg.id));
      await log(pedidoId, op, "ok", `${capturarAgora ? "Capturado" : "Autorização cancelada"} (código ${r.codigo})`, ms);
      await historico(pedidoId, capturarAgora ? `Pagamento capturado na Rede (${reaisTexto(pg.valorCentavos)} em ${pg.parcelas}x, final ${pg.final})` : `Autorização do cartão cancelada na Rede (final ${pg.final}): nada foi cobrado`);
      continue;
    }
    const tentativas = pg.tentativasAcerto + 1;
    await db()
      .update(pagamento)
      .set({ tentativasAcerto: tentativas, proximoAcertoEm: new Date(Date.now() + esperaAcertoMin(tentativas) * 60_000), atualizadoEm: new Date() })
      .where(eq(pagamento.id, pg.id));
    await log(pedidoId, op, "erro", `${capturarAgora ? "Captura" : "Cancelamento"} falhou (tentativa ${tentativas}; código ${r.codigo || "-"}: ${r.mensagem.slice(0, 120)})`, ms);
    console.log(JSON.stringify({ nivel: "erro", evento: `rede.${op}_falhou`, tentativas, codigo: r.codigo || null }));
    if (tentativas === MAX_ACERTOS_AUTOMATICOS) {
      if (!capturarAgora) {
        // a equipe cancela no portal da Rede e marca o estorno como feito
        await db().update(pedido).set({ estorno: "pendente", atualizadoEm: new Date() }).where(and(eq(pedido.id, pedidoId), isNull(pedido.estorno)));
        await historico(pedidoId, `Não foi possível cancelar a autorização na Rede depois de ${tentativas} tentativas. Cancele no portal da Rede (final ${pg.final}) e marque o estorno como feito.`);
      } else {
        await historico(pedidoId, `A captura na Rede falhou ${tentativas} vezes. O sistema continua tentando; confira no portal da Rede (final ${pg.final}).`);
      }
    }
  }
}

/** Rotina de cada minuto: capturas/cancelamentos pendentes, autenticações paradas e chamadas sem resposta. */
export async function rotinaCartoes(agora = new Date()) {
  if (!cartaoDisponivel()) return;
  // processo caiu no meio da chamada: vira "sem resposta" e a consulta confere
  await db()
    .update(pagamento)
    .set({ status: "desconhecido", atualizadoEm: agora })
    .where(and(eq(pagamento.status, "enviando"), lt(pagamento.criadoEm, new Date(agora.getTime() - 5 * 60_000))));
  const parados = await db()
    .select({ id: pagamento.id, criadoEm: pagamento.criadoEm })
    .from(pagamento)
    .where(and(inArray(pagamento.status, ["autenticando", "desconhecido"]), lt(pagamento.atualizadoEm, new Date(agora.getTime() - 60_000))))
    .orderBy(asc(pagamento.criadoEm))
    .limit(50);
  for (const p of parados) await resolverPagamento(p.id, { expirar: agora.getTime() - p.criadoEm.getTime() > AUTENTICACAO_MINUTOS * 60_000 });
  // autorizações a acertar: pedido vendido/cancelado/barrado, ou cobrança em 2 cartões que falhou
  const falhos = sql.join(
    STATUS_FALHOS.map((s) => sql`${s}`),
    sql`, `,
  );
  const abertos = await db()
    .selectDistinct({ pedidoId: pagamento.pedidoId })
    .from(pagamento)
    .innerJoin(pedido, eq(pedido.id, pagamento.pedidoId))
    .where(
      and(
        eq(pagamento.status, "autorizado"),
        or(inArray(pedido.status, [...STATUS_VENDIDOS, "cancelado", "bloqueado"]), sql`exists (select 1 from pagamento p2 where p2.grupo = ${pagamento.grupo} and p2.status in (${falhos}))`),
        or(isNull(pagamento.proximoAcertoEm), lte(pagamento.proximoAcertoEm, agora)),
      ),
    )
    .limit(50);
  for (const a of abertos) await acertarCartao(a.pedidoId, agora);
}

/** O que a página do pedido (pelo token) precisa saber do cartão: nada do cartão em si. */
export async function situacaoDoCartao(token: string) {
  const lista = await db()
    .select({ id: pagamento.id, grupo: pagamento.grupo, referencia: pagamento.referencia, status: pagamento.status, valorCentavos: pagamento.valorCentavos, pixCentavos: pagamento.pixCentavos, parcelas: pagamento.parcelas, recusaParcelas: pagamento.recusaParcelas, final: pagamento.final, url: pagamento.urlAutenticacao })
    .from(pagamento)
    .innerJoin(pedido, eq(pedido.id, pagamento.pedidoId))
    .where(eq(pedido.token, token))
    .orderBy(desc(pagamento.criadoEm));
  // a cobrança mais recente (1 ou 2 cartões)
  const partes = emOrdem(lista.filter((l) => l.grupo === lista[0]?.grupo));
  const sit = partes.length ? situacaoDoGrupo(partes.map((p) => p.status)) : null;
  // 2 cartões com 3DS nos dois: o cliente voltou do banco do 1º; falta o 2º
  const falta = sit === "aguardando" ? partes.find((p) => p.status === "autenticando" && p.url) : undefined;
  return {
    disponivel: cartaoDisponivel(),
    doisCartoes: doisCartoesLigado(),
    pixECartao: pixCartaoDisponivel(),
    /** Pix + cartão com o cartão autorizado: a página mostra o QR do resto */
    faltaPix: sit === "completa" && partes[0].pixCentavos ? { cartaoCentavos: partes.reduce((s, p) => s + p.valorCentavos, 0), pixCentavos: partes[0].pixCentavos, finais: partes.map((p) => p.final) } : null,
    emCurso: sit === "aguardando" && !falta,
    autenticar: falta ? { url: falta.url!, ordem: ORDINAL[partes.indexOf(falta)] ?? "", final: falta.final } : null,
    /** pagamentos esperando o banco ou sem resposta (a página confere antes de mostrar) */
    pendentes: sit === "aguardando" ? partes.filter((p) => ["autenticando", "desconhecido"].includes(p.status) && !p.url).map((p) => p.id) : [],
    tentativasRestantes: Math.max(0, MAX_TENTATIVAS_PEDIDO - new Set(lista.map((l) => l.grupo)).size),
    ultimaRecusa: sit === "falhou" ? mensagemDaFalha(partes) : null,
  };
}

function mensagemDaFalha(partes: { status: string; parcelas: number; recusaParcelas: boolean; final: string }[]) {
  const i = partes.findIndex((p) => ["recusado", "abandonado", "erro"].includes(p.status));
  const f = partes[i];
  if (!f) return "O pagamento não foi concluído. Nada foi cobrado. Tente de novo.";
  const m = f.status === "abandonado" ? "A autenticação no banco não foi concluída. Nada foi cobrado. Tente de novo." : f.status === "erro" ? INDISPONIVEL : mensagemRecusaCliente(f.parcelas, f.recusaParcelas);
  return partes.length > 1 ? `${ORDINAL[i]} cartão (final ${f.final}): ${m} A cobrança nos 2 cartões foi desfeita.` : m;
}

/** Cobranças do pedido para o painel: status, códigos da Rede e o final do cartão. */
export async function pagamentosDoPedido(pedidoId: string) {
  return db()
    .select({
      id: pagamento.id,
      referencia: pagamento.referencia,
      grupo: pagamento.grupo,
      status: pagamento.status,
      valorCentavos: pagamento.valorCentavos,
      pixCentavos: pagamento.pixCentavos,
      parcelas: pagamento.parcelas,
      bin: pagamento.bin,
      final: pagamento.final,
      titularConfere: pagamento.titularConfere,
      tresDS: pagamento.tresDS,
      tid: pagamento.tid,
      nsu: pagamento.nsu,
      autorizacao: pagamento.autorizacao,
      codigoRetorno: pagamento.codigoRetorno,
      mensagemRetorno: pagamento.mensagemRetorno,
      criadoEm: pagamento.criadoEm,
    })
    .from(pagamento)
    .where(eq(pagamento.pedidoId, pedidoId))
    .orderBy(asc(pagamento.criadoEm));
}

/** Para a saúde do sistema: autorizações que a rotina não conseguiu acertar. */
export async function resumoCartoes() {
  const [r] = await db()
    .select({ travados: count() })
    .from(pagamento)
    .where(and(eq(pagamento.status, "autorizado"), sql`${pagamento.tentativasAcerto} >= ${MAX_ACERTOS_AUTOMATICOS}`));
  return { configurada: cartaoDisponivel(), ambiente: configRede().ambiente, travados: r?.travados ?? 0 };
}

/* ================================================================ estorno de cartão já capturado */

type QuemEstorna = { id: string; nome: string };

/** Pagamentos capturados do pedido, do último para o primeiro. */
async function capturadosDo(pedidoId: string) {
  const lista = await db()
    .select({ id: pagamento.id, referencia: pagamento.referencia, final: pagamento.final, valor: pagamento.valorCentavos, estornado: pagamento.estornadoCentavos })
    .from(pagamento)
    .where(and(eq(pagamento.pedidoId, pedidoId), eq(pagamento.status, "capturado")));
  return emOrdem(lista).reverse();
}

/** Quanto ainda dá para devolver no(s) cartão(ões) do pedido (pagamentos capturados, menos o já estornado). */
export async function cartaoEstornavel(pedidoId: string) {
  const lista = await capturadosDo(pedidoId);
  if (!lista.length || !cartaoDisponivel()) return null;
  return { final: lista.map((c) => c.final).join(" e "), disponivelCentavos: lista.reduce((s, c) => s + c.valor - c.estornado, 0) };
}

/**
 * Devolve parte ou todo o valor pago no cartão, pela Rede (Passo 17). Com 2 cartões, começa pelo
 * último e passa ao outro se precisar. O valor de cada cartão é reservado antes da chamada (dois
 * cliques não estornam duas vezes) e volta se a Rede recusar. Sem tentativa automática: quem pediu
 * vê o erro na hora. TODO(confirmar): estorno parcial no mesmo dia da captura.
 */
export async function estornarNoCartao(pedidoId: string, valorCentavos: number, motivo: string, quem: QuemEstorna): Promise<{ ok: true; final: string } | { ok: false; erro: string }> {
  const valor = Math.round(valorCentavos);
  if (!cartaoDisponivel()) return { ok: false, erro: "O cartão pela Rede não está configurado. Faça o estorno no portal da Rede e marque aqui." };
  if (!(valor > 0)) return { ok: false, erro: "Valor do estorno inválido." };
  const capturados = await capturadosDo(pedidoId);
  if (!capturados.length) return { ok: false, erro: "Este pedido não tem pagamento capturado no cartão." };
  const livre = capturados.reduce((s, c) => s + c.valor - c.estornado, 0);
  if (valor > livre) return { ok: false, erro: `No cartão dá para devolver até ${reaisTexto(livre)}.` };
  let falta = valor;
  const feitos: { final: string; valor: number }[] = [];
  const parcial = () => (feitos.length ? ` Já foram devolvidos ${reaisTexto(valor - falta)} (final ${feitos.map((f) => f.final).join(" e ")}); confira o histórico do pedido.` : "");
  for (const c of capturados) {
    const parte = Math.min(falta, c.valor - c.estornado);
    if (parte <= 0) continue;
    const [pg] = await db()
      .update(pagamento)
      .set({ estornadoCentavos: sql`${pagamento.estornadoCentavos} + ${parte}`, atualizadoEm: new Date() })
      .where(and(eq(pagamento.id, c.id), eq(pagamento.status, "capturado"), sql`${pagamento.estornadoCentavos} + ${parte} <= ${pagamento.valorCentavos}`))
      .returning();
    if (!pg?.tid) {
      if (pg) await db().update(pagamento).set({ estornadoCentavos: sql`${pagamento.estornadoCentavos} - ${parte}` }).where(eq(pagamento.id, pg.id));
      return { ok: false, erro: `Outro estorno mudou o valor disponível neste cartão. Confira o pedido e tente de novo.${parcial()}` };
    }
    const inicio = Date.now();
    const r = await cancelar(pg.tid, parte);
    const ms = Date.now() - inicio;
    if (!r.ok) {
      await db().update(pagamento).set({ estornadoCentavos: sql`${pagamento.estornadoCentavos} - ${parte}` }).where(eq(pagamento.id, pg.id));
      await log(pedidoId, "estorno", "erro", `Estorno de ${reaisTexto(parte)} recusado (código ${r.codigo || "-"}: ${r.mensagem.slice(0, 120)})`, ms);
      return { ok: false, erro: `A Rede não fez o estorno${r.codigo ? ` (código ${r.codigo})` : ""}. Tente de novo em instantes ou faça no portal da Rede.${parcial()}` };
    }
    await log(pedidoId, "estorno", "ok", `Estorno de ${reaisTexto(parte)} (código ${r.codigo})`, ms);
    const [p] = await db().select({ status: pedido.status }).from(pedido).where(eq(pedido.id, pedidoId));
    await db()
      .insert(pedidoHistorico)
      .values({ pedidoId, de: p.status, para: p.status, motivo: `Estorno de ${reaisTexto(parte)} no cartão (final ${pg.final}) pela Rede: ${motivo}`.slice(0, 500), quem: quem.nome, usuarioId: quem.id });
    feitos.push({ final: pg.final, valor: parte });
    falta -= parte;
    if (!falta) break;
  }
  return { ok: true, final: feitos.map((f) => f.final).join(" e ") };
}

/**
 * "Estorno pendente" de um pedido pago no cartão: cancela as autorizações que ficaram abertas ou devolve
 * o que foi capturado, e marca o estorno como feito. Auditado. Pix e pagamento na loja seguem à mão: no
 * Pix + cartão, o cartão volta pela Rede e o estorno continua pendente até a equipe devolver o Pix.
 * Pedido que continua valendo (o estorno é de um pagamento a mais: 2º Pix, ou autorização de uma cobrança
 * que falhou e não foi cancelada): só desfaz as autorizações das cobranças que falharam; o que pagou o
 * pedido fica.
 */
export async function estornarPedidoNaRede(pedidoId: string, quem: QuemEstorna, ctx: { ip?: string }): Promise<{ ok: true; aviso?: string } | { ok: false; erro: string }> {
  const [p] = await db().select({ numero: pedido.numero, estorno: pedido.estorno, status: pedido.status }).from(pedido).where(eq(pedido.id, pedidoId));
  if (!p || p.estorno !== "pendente") return { ok: false, erro: "Este pedido não tem estorno pendente." };
  const encerrado = p.status === "cancelado" || p.status === "bloqueado";
  let devolvido = 0;
  const todas = await db().select().from(pagamento).where(eq(pagamento.pedidoId, pedidoId));
  const sit = situacoes(todas);
  const abertas = todas.filter((a) => a.status === "autorizado" && (encerrado || sit.get(a.grupo) === "falhou"));
  for (const a of abertas) {
    if (!a.tid) continue;
    const r = await cancelar(a.tid, a.valorCentavos);
    if (!r.ok) return { ok: false, erro: `A Rede não cancelou a autorização${r.codigo ? ` (código ${r.codigo})` : ""}. Tente de novo ou faça no portal da Rede.` };
    await db().update(pagamento).set({ status: "cancelado", canceladoEm: new Date(), proximoAcertoEm: null, atualizadoEm: new Date() }).where(eq(pagamento.id, a.id));
    await log(pedidoId, "cancelamento", "ok", `Autorização cancelada pelo painel (código ${r.codigo})`);
    devolvido += a.valorCentavos;
  }
  const livre = encerrado ? await cartaoEstornavel(pedidoId) : null;
  if (livre && livre.disponivelCentavos > 0) {
    const r = await estornarNoCartao(pedidoId, livre.disponivelCentavos, "pedido recusado depois de pago", quem);
    if (!r.ok) return r;
    devolvido += livre.disponivelCentavos;
  }
  if (!devolvido) return { ok: false, erro: "Não há cartão para estornar pela Rede neste pedido. Faça a devolução no banco e marque o estorno como feito." };
  const [pix] = await db()
    .select({ total: sql<number>`coalesce(sum(${pagamentoPix.valorCentavos}), 0)::int` })
    .from(pagamentoPix)
    .where(and(eq(pagamentoPix.pedidoId, pedidoId), eq(pagamentoPix.status, "pago")));
  if (encerrado && pix.total > 0) {
    // TODO(confirmar): estorno do Pix pela API da Rede. Até lá, a equipe devolve no banco e marca.
    const [s] = await db().select({ status: pedido.status }).from(pedido).where(eq(pedido.id, pedidoId));
    await db()
      .insert(pedidoHistorico)
      .values({ pedidoId, de: s.status, para: s.status, motivo: `Cartão devolvido pela Rede (${reaisTexto(devolvido)}). Falta devolver ${reaisTexto(pix.total)} do Pix no banco e marcar o estorno como feito.`, quem: quem.nome, usuarioId: quem.id });
    await registrar({ categoria: "acao", acao: "pedido.estorno", descricao: `Estornou ${reaisTexto(devolvido)} do pedido #${p.numero} no cartão, pela Rede (falta o Pix)`, usuario: quem, alvo: `pedido:${pedidoId}`, ip: ctx.ip });
    return { ok: true, aviso: `Cartão devolvido pela Rede (${reaisTexto(devolvido)}). Falta devolver ${reaisTexto(pix.total)} do Pix no banco e marcar o estorno como feito.` };
  }
  const [feito] = await db()
    .update(pedido)
    .set({ estorno: "feito", estornoEm: new Date(), atualizadoEm: new Date() })
    .where(and(eq(pedido.id, pedidoId), eq(pedido.estorno, "pendente")))
    .returning({ status: pedido.status });
  if (feito) await db().insert(pedidoHistorico).values({ pedidoId, de: feito.status, para: feito.status, motivo: `Estorno feito pela Rede (${reaisTexto(devolvido)})`, quem: quem.nome, usuarioId: quem.id });
  await registrar({ categoria: "acao", acao: "pedido.estorno", descricao: `Estornou ${reaisTexto(devolvido)} do pedido #${p.numero} no cartão, pela Rede`, usuario: quem, alvo: `pedido:${pedidoId}`, ip: ctx.ip });
  return { ok: true };
}

export type { DadosTransacao };
