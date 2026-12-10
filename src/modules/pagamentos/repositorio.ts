/*
 * Cartão pela Rede no pedido (Passo 17). Fluxo:
 * 1. A página do pedido manda o cartão; aqui ele é conferido e vai para a Rede só em memória.
 * 2. A Rede autoriza SEM capturar (ou pede autenticação no banco, 3DS 2).
 * 3. Autorizado: o pedido passa pelo antifraude de novo (com titular, 3DS e cartões tentados).
 *    Nota boa → "Pago" e a autorização é capturada. Revisão → "Em análise" com a autorização segura.
 * 4. Na fila: aprovar captura; recusar cancela a autorização (nada foi cobrado).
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
  esperaAcertoMin,
  limitador,
  MAX_ACERTOS_AUTOMATICOS,
  MAX_TENTATIVAS_PEDIDO,
  mensagemRecusaCliente,
  recusaPorParcelas,
  redeConfigurada,
  textoRecusa,
  titularConfere,
  validarCartao,
  type Aparelho3DS,
  type Autorizacao,
  type CartaoEntrada,
  type DadosTransacao,
} from "./regras";

const { pedido, pagamento, pedidoHistorico, vinculo, integracaoLog } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

type Pagamento = typeof pagamento.$inferSelect;
/** Pagamento em curso: não deixa começar outro no mesmo pedido. */
const EM_CURSO = ["enviando", "autenticando", "autorizado", "desconhecido"];

export const cartaoDisponivel = () => redeConfigurada(configRede());

const urlDaLoja = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");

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
export type ResultadoCartao =
  | { ok: true; status: "pago" | "em_analise" | "verificando" }
  | { ok: true; status: "autenticar"; url: string }
  | { ok: false; erro: string };

/** Cobra o pedido no cartão. Nunca grava nem loga o cartão. */
export async function pagarComCartao(token: string, e: EntradaCartao, ctx: { ip?: string; navegador?: string }): Promise<ResultadoCartao> {
  const cfg = configRede();
  if (!redeConfigurada(cfg)) return { ok: false, erro: "O pagamento com cartão está indisponível no momento. Fale com a gente no WhatsApp." };
  const v = validarCartao(e.cartao);
  if (!v.ok) return v;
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
    const anteriores = await tx.select({ status: pagamento.status }).from(pagamento).where(eq(pagamento.pedidoId, p.id));
    if (anteriores.some((a) => EM_CURSO.includes(a.status))) return { ok: false as const, erro: "Já existe um pagamento em andamento neste pedido. Aguarde a confirmação." };
    if (anteriores.length >= MAX_TENTATIVAS_PEDIDO) return { ok: false as const, erro: "Limite de tentativas de cartão neste pedido. Fale com a gente no WhatsApp." };
    const { bin, final } = binEFinal(v.cartao.numero);
    const [pg] = await tx
      .insert(pagamento)
      .values({ pedidoId: p.id, referencia: `${p.numero}-${anteriores.length + 1}`, valorCentavos: p.total, parcelas: p.parcelas, bin, final, titularConfere: titularConfere(v.cartao.titular, p.contato.nome) })
      .returning();
    // todo cartão tentado entra na rede de vínculos (lista de bloqueio, "muitos cartões")
    await tx.insert(vinculo).values({ pedidoId: p.id, documento: p.contato.documento, tipo: "cartao", valor: `${bin}|${final}` }).onConflictDoNothing();
    // a autenticação no banco leva alguns minutos: a reserva não acaba no meio dela
    const minimo = new Date(agora.getTime() + AUTENTICACAO_MINUTOS * 60_000);
    if (p.expiraEm && p.expiraEm < minimo) await tx.update(pedido).set({ expiraEm: minimo }).where(eq(pedido.id, p.id));
    return { ok: true as const, pg, token };
  });
  if (!preparo.ok) return preparo;
  const { pg } = preparo;

  const retorno = `${urlDaLoja()}/api/rede/retorno?pedido=${encodeURIComponent(token)}`;
  const inicio = Date.now();
  const r = await autorizar({
    referencia: pg.referencia,
    valorCentavos: pg.valorCentavos,
    parcelas: pg.parcelas,
    cartao: v.cartao,
    tresDS: cfg.tresDS ? { aparelho: e.aparelho, navegador: ctx.navegador ?? "", urlSucesso: `${retorno}&r=ok`, urlFalha: `${retorno}&r=falha` } : undefined,
  });
  return aplicarAutorizacao(pg, r, Date.now() - inicio);
}

async function aplicarAutorizacao(pg: Pagamento, r: Autorizacao, ms: number): Promise<ResultadoCartao> {
  const d = r.dados;
  const base = { tid: d.tid || null, nsu: d.nsu || null, autorizacao: d.autorizacao || null, codigoRetorno: d.codigo || null, mensagemRetorno: d.mensagem || null, atualizadoEm: new Date() };
  if (r.resultado === "aprovado") {
    await log(pg.pedidoId, "autorizacao", "ok", `Autorizado (código ${d.codigo}, ${pg.parcelas}x)`, ms);
    return aprovar(pg, "enviando", base, false);
  }
  if (r.resultado === "autenticar") {
    await db().update(pagamento).set({ ...base, status: "autenticando" }).where(eq(pagamento.id, pg.id));
    await log(pg.pedidoId, "autorizacao", "ok", `Autenticação no banco (3DS) pedida (código ${d.codigo})`, ms);
    return { ok: true, status: "autenticar", url: r.url };
  }
  if (r.resultado === "recusado") {
    if (r.erroConfig) {
      await db().update(pagamento).set({ ...base, status: "erro" }).where(eq(pagamento.id, pg.id));
      await log(pg.pedidoId, "autorizacao", "erro", r.erroConfig, ms);
      console.log(JSON.stringify({ nivel: "erro", evento: "rede.configuracao", motivo: r.erroConfig }));
      return { ok: false, erro: "O pagamento com cartão está indisponível no momento. Fale com a gente no WhatsApp." };
    }
    const parcelas = recusaPorParcelas(d.mensagem, pg.parcelas);
    await db().update(pagamento).set({ ...base, status: "recusado", recusaParcelas: parcelas }).where(eq(pagamento.id, pg.id));
    await log(pg.pedidoId, "autorizacao", "aviso", `Recusado (código ${d.codigo || "-"})`, ms);
    await historico(pg.pedidoId, textoRecusa(parcelas ? `Cartão recusado pelo número de parcelas (${pg.parcelas}x)` : "Cartão recusado", d));
    return { ok: false, erro: mensagemRecusaCliente(pg.parcelas, parcelas) };
  }
  // sem resposta: a rotina consulta pela referência
  await db().update(pagamento).set({ ...base, status: "desconhecido" }).where(eq(pagamento.id, pg.id));
  await log(pg.pedidoId, "autorizacao", "erro", "Sem resposta da Rede: a consulta confere em seguida", ms);
  await historico(pg.pedidoId, "A Rede não respondeu ao pagamento com cartão; conferindo pela consulta");
  return { ok: true, status: "verificando" };
}

/**
 * Autorização aprovada: grava (só um processo vence, pela condição no status), passa pelo antifraude
 * e captura se ele aprovar. Pedido que não aguarda mais pagamento (expirou no meio) tem a autorização cancelada.
 */
async function aprovar(pg: Pagamento, de: string, campos: Partial<Pagamento>, tresDS: boolean): Promise<ResultadoCartao> {
  const [ganhou] = await db()
    .update(pagamento)
    .set({ ...campos, status: "autorizado", tresDS })
    .where(and(eq(pagamento.id, pg.id), eq(pagamento.status, de)))
    .returning({ id: pagamento.id });
  if (!ganhou) return { ok: true, status: "verificando" };
  const c = await confirmarPagamento(pg.pedidoId, `Cartão autorizado na Rede${tresDS ? " com autenticação do banco (3DS)" : ""} (${pg.parcelas}x, final ${pg.final})`, { tipo: "sistema" });
  await acertarCartao(pg.pedidoId);
  if (!c.ok) return { ok: false, erro: "O prazo deste pedido acabou antes da confirmação. Nada foi cobrado: a autorização foi cancelada." };
  return { ok: true, status: c.status === "pago" ? "pago" : "em_analise" };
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
      .set({ status: "recusado", recusaParcelas: parcelas, codigoRetorno: c.dados.codigo || null, mensagemRetorno: c.dados.mensagem || c.tresDS?.mensagem || null, atualizadoEm: new Date() })
      .where(and(eq(pagamento.id, pg.id), eq(pagamento.status, pg.status)))
      .returning({ id: pagamento.id });
    if (mudou) {
      await log(pg.pedidoId, "consulta", "aviso", `Recusado na consulta (código ${c.dados.codigo || "-"}${c.tresDS ? `, 3DS ${c.tresDS.codigo}` : ""})`);
      await historico(pg.pedidoId, textoRecusa(veioDo3DS ? "Cartão recusado na autenticação do banco" : "Cartão recusado", c.dados, c.tresDS));
    }
    return;
  }
  // ainda pendente ou não achada na Rede
  if (!o.expirar && o.banco !== "falha") return;
  const [mudou] = await db()
    .update(pagamento)
    .set({ status: veioDo3DS ? "abandonado" : "recusado", atualizadoEm: new Date() })
    .where(and(eq(pagamento.id, pg.id), eq(pagamento.status, pg.status)))
    .returning({ id: pagamento.id });
  if (mudou)
    await historico(
      pg.pedidoId,
      o.banco === "falha" ? "Compra não autenticada no banco. Nada foi cobrado." : veioDo3DS ? `Autenticação no banco não concluída em ${AUTENTICACAO_MINUTOS} minutos. Nada foi cobrado.` : "A Rede não tem esta transação: nada foi cobrado.",
    );
}

/** Volta do banco (3DS): confere o pagamento do pedido na Rede. O resultado nunca vem da URL. */
export async function retornoDoBanco(token: string, banco: "ok" | "falha" | undefined, esperasMs?: number[]) {
  const [pg] = await db()
    .select({ id: pagamento.id })
    .from(pagamento)
    .innerJoin(pedido, eq(pedido.id, pagamento.pedidoId))
    .where(and(eq(pedido.token, token), eq(pagamento.status, "autenticando")))
    .orderBy(desc(pagamento.criadoEm))
    .limit(1);
  if (pg) await resolverPagamento(pg.id, { banco, esperasMs });
}

/**
 * Captura ou cancela as autorizações abertas do pedido conforme o status dele: vendido captura;
 * cancelado ou barrado cancela; aguardando ou em análise não mexe. Captura/cancelamento que falha
 * tenta de novo pela rotina (2, 4, 8… min); cancelamento que não sai vira estorno pendente.
 */
export async function acertarCartao(pedidoId: string, agora = new Date()): Promise<void> {
  const [p] = await db().select({ status: pedido.status }).from(pedido).where(eq(pedido.id, pedidoId));
  if (!p) return;
  const status = p.status as StatusPedido;
  const capturarAgora = STATUS_VENDIDOS.includes(status);
  const cancelarAgora = status === "cancelado" || status === "bloqueado";
  if (!capturarAgora && !cancelarAgora) return;
  // reserva a vez (só um processo acerta cada pagamento)
  const meus = await db()
    .update(pagamento)
    .set({ proximoAcertoEm: new Date(agora.getTime() + 2 * 60_000) })
    .where(and(eq(pagamento.pedidoId, pedidoId), eq(pagamento.status, "autorizado"), or(isNull(pagamento.proximoAcertoEm), lte(pagamento.proximoAcertoEm, agora))))
    .returning();
  for (const pg of meus) {
    if (!pg.tid) continue;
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
      await historico(pedidoId, capturarAgora ? `Pagamento capturado na Rede (${pg.parcelas}x, final ${pg.final})` : `Autorização do cartão cancelada na Rede (final ${pg.final}): nada foi cobrado`);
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
      if (cancelarAgora) {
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
  const abertos = await db()
    .selectDistinct({ pedidoId: pagamento.pedidoId })
    .from(pagamento)
    .innerJoin(pedido, eq(pedido.id, pagamento.pedidoId))
    .where(and(eq(pagamento.status, "autorizado"), inArray(pedido.status, [...STATUS_VENDIDOS, "cancelado", "bloqueado"]), or(isNull(pagamento.proximoAcertoEm), lte(pagamento.proximoAcertoEm, agora))))
    .limit(50);
  for (const a of abertos) await acertarCartao(a.pedidoId, agora);
}

/** O que a página do pedido (pelo token) precisa saber do cartão: nada do cartão em si. */
export async function situacaoDoCartao(token: string) {
  const lista = await db()
    .select({ id: pagamento.id, status: pagamento.status, parcelas: pagamento.parcelas, recusaParcelas: pagamento.recusaParcelas })
    .from(pagamento)
    .innerJoin(pedido, eq(pedido.id, pagamento.pedidoId))
    .where(eq(pedido.token, token))
    .orderBy(desc(pagamento.criadoEm));
  const ultimo = lista[0];
  return {
    disponivel: cartaoDisponivel(),
    emCurso: Boolean(ultimo && EM_CURSO.includes(ultimo.status) && ultimo.status !== "autorizado"),
    /** id do pagamento esperando o banco ou sem resposta (a página confere antes de mostrar) */
    pendenteId: ultimo && ["autenticando", "desconhecido"].includes(ultimo.status) ? ultimo.id : null,
    tentativasRestantes: Math.max(0, MAX_TENTATIVAS_PEDIDO - lista.length),
    ultimaRecusa: ultimo && ["recusado", "abandonado"].includes(ultimo.status) ? (ultimo.status === "abandonado" ? "A autenticação no banco não foi concluída. Nada foi cobrado. Tente de novo." : mensagemRecusaCliente(ultimo.parcelas, ultimo.recusaParcelas)) : null,
  };
}

/** Cobranças do pedido para o painel: status, códigos da Rede e o final do cartão. */
export async function pagamentosDoPedido(pedidoId: string) {
  return db()
    .select({
      id: pagamento.id,
      referencia: pagamento.referencia,
      status: pagamento.status,
      valorCentavos: pagamento.valorCentavos,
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
const reaisTexto = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Quanto ainda dá para devolver no cartão do pedido (pagamento capturado, menos o já estornado). */
export async function cartaoEstornavel(pedidoId: string) {
  const [pg] = await db()
    .select({ id: pagamento.id, final: pagamento.final, valor: pagamento.valorCentavos, estornado: pagamento.estornadoCentavos })
    .from(pagamento)
    .where(and(eq(pagamento.pedidoId, pedidoId), eq(pagamento.status, "capturado")))
    .orderBy(desc(pagamento.criadoEm))
    .limit(1);
  if (!pg || !cartaoDisponivel()) return null;
  return { pagamentoId: pg.id, final: pg.final, disponivelCentavos: pg.valor - pg.estornado };
}

/**
 * Devolve parte ou todo o valor de um cartão já capturado, pela Rede (Passo 17). O valor é reservado
 * antes da chamada (dois cliques não estornam duas vezes) e volta se a Rede recusar. Sem tentativa
 * automática: quem pediu vê o erro na hora. TODO(confirmar): estorno parcial no mesmo dia da captura.
 */
export async function estornarNoCartao(pedidoId: string, valorCentavos: number, motivo: string, quem: QuemEstorna): Promise<{ ok: true; final: string } | { ok: false; erro: string }> {
  const valor = Math.round(valorCentavos);
  if (!cartaoDisponivel()) return { ok: false, erro: "O cartão pela Rede não está configurado. Faça o estorno no portal da Rede e marque aqui." };
  if (!(valor > 0)) return { ok: false, erro: "Valor do estorno inválido." };
  const [pg] = await db()
    .update(pagamento)
    .set({ estornadoCentavos: sql`${pagamento.estornadoCentavos} + ${valor}`, atualizadoEm: new Date() })
    .where(and(eq(pagamento.pedidoId, pedidoId), eq(pagamento.status, "capturado"), sql`${pagamento.estornadoCentavos} + ${valor} <= ${pagamento.valorCentavos}`))
    .returning();
  if (!pg?.tid) {
    const livre = await cartaoEstornavel(pedidoId);
    return { ok: false, erro: livre ? `No cartão dá para devolver até ${reaisTexto(livre.disponivelCentavos)}.` : "Este pedido não tem pagamento capturado no cartão." };
  }
  const inicio = Date.now();
  const r = await cancelar(pg.tid, valor);
  const ms = Date.now() - inicio;
  if (!r.ok) {
    await db().update(pagamento).set({ estornadoCentavos: sql`${pagamento.estornadoCentavos} - ${valor}` }).where(eq(pagamento.id, pg.id));
    await log(pedidoId, "estorno", "erro", `Estorno de ${reaisTexto(valor)} recusado (código ${r.codigo || "-"}: ${r.mensagem.slice(0, 120)})`, ms);
    return { ok: false, erro: `A Rede não fez o estorno${r.codigo ? ` (código ${r.codigo})` : ""}. Tente de novo em instantes ou faça no portal da Rede.` };
  }
  await log(pedidoId, "estorno", "ok", `Estorno de ${reaisTexto(valor)} (código ${r.codigo})`, ms);
  const [p] = await db().select({ status: pedido.status }).from(pedido).where(eq(pedido.id, pedidoId));
  await db()
    .insert(pedidoHistorico)
    .values({ pedidoId, de: p.status, para: p.status, motivo: `Estorno de ${reaisTexto(valor)} no cartão (final ${pg.final}) pela Rede: ${motivo}`.slice(0, 500), quem: quem.nome, usuarioId: quem.id });
  return { ok: true, final: pg.final };
}

/**
 * "Estorno pendente" de um pedido pago no cartão: cancela a autorização que ficou aberta ou devolve
 * o que foi capturado, e marca o estorno como feito. Auditado. Pix e pagamento na loja seguem à mão.
 */
export async function estornarPedidoNaRede(pedidoId: string, quem: QuemEstorna, ctx: { ip?: string }): Promise<{ ok: true } | { ok: false; erro: string }> {
  const [p] = await db().select({ numero: pedido.numero, estorno: pedido.estorno }).from(pedido).where(eq(pedido.id, pedidoId));
  if (!p || p.estorno !== "pendente") return { ok: false, erro: "Este pedido não tem estorno pendente." };
  let devolvido = 0;
  const abertas = await db().select().from(pagamento).where(and(eq(pagamento.pedidoId, pedidoId), eq(pagamento.status, "autorizado")));
  for (const a of abertas) {
    if (!a.tid) continue;
    const r = await cancelar(a.tid, a.valorCentavos);
    if (!r.ok) return { ok: false, erro: `A Rede não cancelou a autorização${r.codigo ? ` (código ${r.codigo})` : ""}. Tente de novo ou faça no portal da Rede.` };
    await db().update(pagamento).set({ status: "cancelado", canceladoEm: new Date(), proximoAcertoEm: null, atualizadoEm: new Date() }).where(eq(pagamento.id, a.id));
    await log(pedidoId, "cancelamento", "ok", `Autorização cancelada pelo painel (código ${r.codigo})`);
    devolvido += a.valorCentavos;
  }
  const livre = await cartaoEstornavel(pedidoId);
  if (livre && livre.disponivelCentavos > 0) {
    const r = await estornarNoCartao(pedidoId, livre.disponivelCentavos, "pedido recusado depois de pago", quem);
    if (!r.ok) return r;
    devolvido += livre.disponivelCentavos;
  }
  if (!devolvido) return { ok: false, erro: "Não há cartão para estornar pela Rede neste pedido. Faça a devolução no banco e marque o estorno como feito." };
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
