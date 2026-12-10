/*
 * Antifraude no banco (Passo 20): regras e faixas, lista de bloqueio, rede de vínculos e análises.
 * A decisão (quais regras disparam, nota e faixa) é pura e fica em detectar.ts e nota.ts;
 * aqui só se levantam os fatos e se grava o resultado. O efeito no status do pedido fica no
 * módulo de pedidos (pedidos/repositorio.ts), que chama estas funções dentro da própria transação.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { banco, schema } from "@/db";
import type { EnderecoPedido } from "@/db/schema";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { cifrar, decifrar, sha256 } from "@/modules/auth/cripto";
import { cartaoDaCobranca } from "@/modules/pagamentos";
import { STATUS_VENDIDOS, type StatusPedido } from "@/modules/pedidos";
import { dataParaApagar, FOTOS_DOCUMENTO, HORAS_LINK_DOCUMENTO, percentual, podeEnviarDocumento, regrasMaisFrequentes, ROTULO_CHARGEBACK, ROTULO_SITUACAO, type AcaoRisco, type ChargebackTipo, type FotoDocumento, type SituacaoChargeback, type StatusDocumento } from "./decisao";
import { DIAS_CLIENTE_RECORRENTE, detectarSinais } from "./detectar";
import { apagarFotos, gravarFoto, prepararFoto } from "./documentos";
import { calcularNota, CONFIG_RISCO_PADRAO, configValida, REGRAS_PADRAO, type ConfigRisco, type Faixa, type Motivo, type RegraRisco, type Sinal } from "./nota";
import { chaveEndereco, dadosDoPedido, normalizarDado, ROTULO_DADO, rotuloDado, TIPOS_DADO, type Dado, type TipoDado } from "./vinculos";

const { configuracao, regraRisco, bloqueio, vinculo, analiseRisco, pedido, cliente, pedidoHistorico, documentoRisco, chargeback, decisaoRisco, pagamento } = schema;

const vAp = alias(vinculo, "v_ap");

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}
type Banco = ReturnType<typeof db>;
type Tx = Parameters<Parameters<Banco["transaction"]>[0]>[0];
export type Executor = Banco | Tx;
type Quem = Pick<UsuarioSessao, "id" | "nome">;

/** Pedido que ainda não saiu da loja: a nota dele ainda pode mudar o que acontece. */
export const STATUS_ANTES_DO_ENVIO: StatusPedido[] = ["aguardando_pagamento", "em_analise", "pago", "em_separacao", "faturado"];

/* ================================================================ regras e faixas */

export type RegrasRisco = { regras: RegraRisco[]; config: ConfigRisco };

/** Regras do código com o que o painel mudou por cima (peso, liga/desliga, parâmetro). */
export async function carregarRegras(ex: Executor = db()): Promise<RegrasRisco> {
  const [linhas, [cfg]] = await Promise.all([ex.select().from(regraRisco), ex.select().from(configuracao).where(eq(configuracao.chave, "antifraude")).limit(1)]);
  const porCodigo = new Map(linhas.map((l) => [l.codigo, l]));
  const regras = REGRAS_PADRAO.map((r) => {
    const l = porCodigo.get(r.codigo);
    return l ? { ...r, peso: l.peso, ativa: l.ativa, parametro: r.parametro === undefined ? undefined : (l.parametro ?? r.parametro) } : r;
  });
  const c = { ...CONFIG_RISCO_PADRAO, ...((cfg?.valor as Partial<ConfigRisco>) ?? {}) };
  return { regras, config: configValida(c) ? CONFIG_RISCO_PADRAO : c };
}

export type EntradaRegras = { regras: { codigo: string; peso: number; ativa: boolean; parametro?: number | null }[]; config: ConfigRisco };

/** Salva pesos, liga/desliga e faixas (auditado com o antes e o depois) e recalcula as notas abertas. */
export async function salvarRegras(e: EntradaRegras, u: Quem, ctx: Contexto): Promise<{ ok: true; recalculados: number } | { ok: false; erro: string }> {
  const erroCfg = configValida(e.config);
  if (erroCfg) return { ok: false, erro: erroCfg };
  const conhecidas = new Map(REGRAS_PADRAO.map((r) => [r.codigo, r]));
  for (const r of e.regras) {
    if (!conhecidas.has(r.codigo)) return { ok: false, erro: "Regra desconhecida." };
    if (!Number.isInteger(r.peso) || r.peso < -100 || r.peso > 100) return { ok: false, erro: `Peso de "${conhecidas.get(r.codigo)!.descricao}" precisa ser inteiro entre -100 e 100.` };
    if (r.parametro != null && (!Number.isInteger(r.parametro) || r.parametro < 0)) return { ok: false, erro: "Valor da regra inválido." };
  }
  const antes = await carregarRegras();
  const mudancas: string[] = [];
  await db().transaction(async (tx) => {
    for (const r of e.regras) {
      const a = antes.regras.find((x) => x.codigo === r.codigo)!;
      const parametro = a.parametro === undefined ? null : (r.parametro ?? a.parametro ?? null);
      if (a.peso === r.peso && a.ativa === r.ativa && (a.parametro ?? null) === parametro) continue;
      const d: string[] = [];
      if (a.ativa !== r.ativa) d.push(r.ativa ? "ligada" : "desligada");
      if (a.peso !== r.peso) d.push(`peso ${a.peso} → ${r.peso}`);
      if ((a.parametro ?? null) !== parametro) d.push(`valor ${a.parametro} → ${parametro}`);
      mudancas.push(`${a.descricao}: ${d.join(", ")}`);
      await tx
        .insert(regraRisco)
        .values({ codigo: r.codigo, descricao: a.descricao, peso: r.peso, ativa: r.ativa, parametro, ordem: REGRAS_PADRAO.findIndex((x) => x.codigo === r.codigo), atualizadoPor: u.nome })
        .onConflictDoUpdate({ target: regraRisco.codigo, set: { peso: r.peso, ativa: r.ativa, parametro, atualizadoEm: new Date(), atualizadoPor: u.nome } });
    }
    const c = e.config;
    if (c.base !== antes.config.base || c.aprova !== antes.config.aprova || c.revisao !== antes.config.revisao) {
      mudancas.push(`faixas: base ${antes.config.base} → ${c.base}, aprova até ${antes.config.aprova} → ${c.aprova}, revisão até ${antes.config.revisao} → ${c.revisao}`);
      await tx
        .insert(configuracao)
        .values({ chave: "antifraude", valor: c, atualizadoPor: u.nome })
        .onConflictDoUpdate({ target: configuracao.chave, set: { valor: c, atualizadoEm: new Date(), atualizadoPor: u.nome } });
    }
  });
  if (!mudancas.length) return { ok: true, recalculados: 0 };
  await registrar({ categoria: "acao", acao: "antifraude.regras", descricao: `Alterou as regras do antifraude: ${mudancas.join("; ")}`, usuario: u, alvo: "Regras do antifraude", detalhe: { antes, depois: e }, ip: ctx.ip });
  const recalculados = await recalcularNotas(u.nome);
  return { ok: true, recalculados };
}

/**
 * Peso ou faixa mudou: refaz a nota dos pedidos que ainda não saíram da loja a partir dos sinais
 * guardados (sem detectar de novo). Só muda a nota; o que acontece com o pedido é decidido no
 * próximo passo dele (pagamento, revisão, expedição).
 */
export async function recalcularNotas(quem: string): Promise<number> {
  const { regras, config } = await carregarRegras();
  const ultimas = await db()
    .selectDistinctOn([analiseRisco.pedidoId], { pedidoId: analiseRisco.pedidoId, sinais: analiseRisco.sinais, nota: pedido.notaRisco, faixa: pedido.faixaRisco })
    .from(analiseRisco)
    .innerJoin(pedido, eq(pedido.id, analiseRisco.pedidoId))
    .where(inArray(pedido.status, [...STATUS_ANTES_DO_ENVIO, "bloqueado"]))
    .orderBy(analiseRisco.pedidoId, desc(analiseRisco.criadoEm));
  let n = 0;
  for (const u of ultimas) {
    const r = calcularNota(u.sinais, regras, config);
    if (r.nota === u.nota && r.faixa === u.faixa) continue;
    await gravarAnalise(db(), u.pedidoId, "regras", { sinais: u.sinais, ...r }, null, quem);
    n++;
  }
  return n;
}

/* ================================================================ análise */

export type EntradaAnalise = {
  /** ao reanalisar: o próprio pedido não conta como "compra anterior" nem como "outro CPF" */
  pedidoId?: string;
  documento: string;
  nome: string;
  email: string;
  whatsapp: string;
  entrega: EnderecoPedido | null;
  cobranca: EnderecoPedido | null;
  aparelho?: string | null;
  totalCentavos: number;
  /** cartão(ões) autorizado(s) na Rede (Passos 17 e 19): chaves 6 primeiros | 4 últimos, titular e 3DS de todos */
  cartao?: { chaves: string[]; titularConfere: boolean; tresDS: boolean } | null;
};

export type ResultadoAnalise = { sinais: Sinal[]; nota: number; faixa: Faixa; motivos: Motivo[]; dados: Dado[]; ms: number };

/** Levanta os fatos no banco e calcula a nota. Roda dentro da transação do pedido. */
export async function analisar(ex: Executor, e: EntradaAnalise, rr?: RegrasRisco): Promise<ResultadoAnalise> {
  const inicio = performance.now();
  const { regras, config } = rr ?? (await carregarRegras(ex));
  const dados = dadosDoPedido({ ...e, cartao: e.cartao?.chaves ?? null });
  const outroPedido = e.pedidoId ? ne(vinculo.pedidoId, e.pedidoId) : undefined;

  const naLista = dados.length
    ? await ex
        .select({ tipo: bloqueio.tipo, valor: bloqueio.valor, motivo: bloqueio.motivo })
        .from(bloqueio)
        .where(or(...dados.map((d) => and(eq(bloqueio.tipo, d.tipo), eq(bloqueio.valor, d.valor)))))
    : [];

  const chaveEntrega = e.entrega ? chaveEndereco(e.entrega) : null;
  const [{ outros }] = chaveEntrega
    ? await ex
        .select({ outros: sql<number>`count(distinct ${vinculo.documento})::int` })
        .from(vinculo)
        .where(and(eq(vinculo.tipo, "endereco"), eq(vinculo.valor, chaveEntrega), ne(vinculo.documento, e.documento), outroPedido))
    : [{ outros: 0 }];

  const corte = new Date(Date.now() - DIAS_CLIENTE_RECORRENTE * 86_400_000);
  const [compras] = await ex
    .select({
      pagas: sql<number>`count(*)::int`,
      antigas: sql<number>`(count(*) filter (where ${pedido.pagoEm} < ${corte.toISOString()}::timestamptz))::int`,
    })
    .from(pedido)
    .innerJoin(cliente, eq(cliente.id, pedido.clienteId))
    .where(and(eq(cliente.documento, e.documento), inArray(pedido.status, STATUS_VENDIDOS), e.pedidoId ? ne(pedido.id, e.pedidoId) : undefined));

  // cartões diferentes tentados no pedido ou em pedidos do mesmo aparelho nas últimas 24 h
  const doAparelho = e.aparelho
    ? ex.select({ id: vAp.pedidoId }).from(vAp).where(and(eq(vAp.tipo, "aparelho"), eq(vAp.valor, e.aparelho), gte(vAp.criadoEm, new Date(Date.now() - 86_400_000))))
    : null;
  const [{ cartoes }] =
    e.pedidoId || doAparelho
      ? await ex
          .select({ cartoes: sql<number>`count(distinct ${vinculo.valor})::int` })
          .from(vinculo)
          .where(and(eq(vinculo.tipo, "cartao"), or(e.pedidoId ? eq(vinculo.pedidoId, e.pedidoId) : undefined, doAparelho ? inArray(vinculo.pedidoId, doAparelho) : undefined)))
      : [{ cartoes: 0 }];

  const sinais = detectarSinais(
    {
      nome: e.nome,
      email: e.email,
      totalCentavos: e.totalCentavos,
      bloqueados: naLista.map((b) => ({ tipo: b.tipo as TipoDado, valor: b.valor, motivo: b.motivo || null })),
      outrosDocumentosNoEndereco: outros,
      comprasPagas: compras.pagas,
      comprasPagasAntigas: compras.antigas,
      cartao: e.cartao ? { titularConfere: e.cartao.titularConfere, tresDS: e.cartao.tresDS } : null,
      cartoesTentados: cartoes,
    },
    regras,
  );
  const r = calcularNota(sinais, regras, config);
  return { sinais, ...r, dados, ms: Math.round(performance.now() - inicio) };
}

/** Grava a análise e a última nota no pedido. */
export async function gravarAnalise(ex: Executor, pedidoId: string, momento: "checkout" | "pagamento" | "regras" | "bloqueio", r: Pick<ResultadoAnalise, "sinais" | "nota" | "faixa" | "motivos">, ms: number | null, quem = "sistema") {
  await ex.insert(analiseRisco).values({ pedidoId, momento, nota: r.nota, faixa: r.faixa, sinais: r.sinais, motivos: r.motivos, ms, quem });
  await ex.update(pedido).set({ notaRisco: r.nota, faixaRisco: r.faixa }).where(eq(pedido.id, pedidoId));
}

export async function registrarVinculos(ex: Executor, pedidoId: string, documento: string, dados: Dado[]) {
  if (dados.length) await ex.insert(vinculo).values(dados.map((d) => ({ pedidoId, documento, tipo: d.tipo, valor: d.valor }))).onConflictDoNothing();
}

/** Dados de um pedido já gravado, para analisar de novo (aparelho vem dos vínculos). */
export async function entradaDoPedido(ex: Executor, pedidoId: string): Promise<EntradaAnalise | null> {
  const [p] = await ex.select().from(pedido).where(eq(pedido.id, pedidoId)).limit(1);
  if (!p) return null;
  const [ap] = await ex
    .select({ valor: vinculo.valor })
    .from(vinculo)
    .where(and(eq(vinculo.pedidoId, pedidoId), eq(vinculo.tipo, "aparelho")))
    .limit(1);
  // os cartões que valem são os da última cobrança aprovada (1 ou 2 cartões); as recusadas contam só como "cartões tentados"
  const aprovados = await ex
    .select({ grupo: pagamento.grupo, bin: pagamento.bin, final: pagamento.final, titularConfere: pagamento.titularConfere, tresDS: pagamento.tresDS })
    .from(pagamento)
    .where(and(eq(pagamento.pedidoId, pedidoId), inArray(pagamento.status, ["autorizado", "capturado"])))
    .orderBy(desc(pagamento.criadoEm));
  const cartao = cartaoDaCobranca(aprovados.filter((a) => a.grupo === aprovados[0]?.grupo));
  return {
    pedidoId,
    documento: p.contato.documento,
    nome: p.contato.nome,
    email: p.contato.email,
    whatsapp: p.contato.whatsapp,
    entrega: p.entrega,
    cobranca: p.cobranca,
    aparelho: ap?.valor ?? null,
    totalCentavos: p.totalCentavos,
    cartao,
  };
}

/** Pedidos que ainda não saíram e usam algum destes dados. */
export async function pedidosComDado(dados: Dado[], status: StatusPedido[] = STATUS_ANTES_DO_ENVIO): Promise<string[]> {
  if (!dados.length) return [];
  const linhas = await db()
    .selectDistinct({ id: vinculo.pedidoId })
    .from(vinculo)
    .innerJoin(pedido, eq(pedido.id, vinculo.pedidoId))
    .where(and(inArray(pedido.status, status), or(...dados.map((d) => and(eq(vinculo.tipo, d.tipo), eq(vinculo.valor, d.valor))))));
  return linhas.map((l) => l.id);
}

/* ================================================================ lista de bloqueio */

export type BloqueioLista = Awaited<ReturnType<typeof listarBloqueios>>[number];

export async function listarBloqueios(busca = "") {
  const b = busca.trim().toLowerCase().slice(0, 80);
  const linhas = await db()
    .select({
      id: bloqueio.id,
      tipo: bloqueio.tipo,
      valor: bloqueio.valor,
      motivo: bloqueio.motivo,
      origem: bloqueio.origem,
      quem: bloqueio.usuarioNome,
      criadoEm: bloqueio.criadoEm,
      pedidoNumero: pedido.numero,
    })
    .from(bloqueio)
    .leftJoin(pedido, eq(pedido.id, bloqueio.pedidoId))
    .orderBy(desc(bloqueio.criadoEm))
    .limit(500);
  const digitos = b.replace(/\D/g, "");
  return linhas
    .map((l) => ({ ...l, tipo: l.tipo as TipoDado, rotulo: rotuloDado(l.tipo as TipoDado, l.valor) }))
    .filter((l) => !b || l.rotulo.toLowerCase().includes(b) || l.valor.includes(b) || l.motivo.toLowerCase().includes(b) || (digitos.length >= 3 && l.valor.includes(digitos)));
}

export type EntradaBloqueio = { tipo: TipoDado; valor: string; motivo: string; pedidoId?: string | null; origem?: "manual" | "pedido" | "chargeback" };

/** Inclui um dado na lista (auditado). Devolve a chave para reanalisar os pedidos ligados. */
export async function adicionarBloqueio(e: EntradaBloqueio, u: Quem, ctx: Contexto): Promise<{ ok: true; dado: Dado } | { ok: false; erro: string }> {
  if (!TIPOS_DADO.includes(e.tipo)) return { ok: false, erro: "Tipo inválido." };
  const valor = normalizarDado(e.tipo, e.valor);
  if (!valor) return { ok: false, erro: `${ROTULO_DADO[e.tipo]} inválido.` };
  const motivo = e.motivo.trim().slice(0, 200);
  if (motivo.length < 3) return { ok: false, erro: "Escreva o motivo do bloqueio." };
  const [novo] = await db()
    .insert(bloqueio)
    .values({ tipo: e.tipo, valor, motivo, origem: e.origem ?? (e.pedidoId ? "pedido" : "manual"), pedidoId: e.pedidoId ?? null, usuarioId: u.id, usuarioNome: u.nome })
    .onConflictDoNothing()
    .returning({ id: bloqueio.id });
  if (!novo) return { ok: false, erro: "Este dado já está na lista." };
  await registrar({
    categoria: "acao",
    acao: "antifraude.bloqueio_incluido",
    descricao: `Incluiu na lista de bloqueio: ${ROTULO_DADO[e.tipo]} ${rotuloDado(e.tipo, valor)} (${motivo})`,
    usuario: u,
    alvo: `bloqueio:${novo.id}`,
    ip: ctx.ip,
  });
  return { ok: true, dado: { tipo: e.tipo, valor } };
}

export async function removerBloqueio(id: string, u: Quem, ctx: Contexto): Promise<{ ok: true; dado: Dado } | { ok: false; erro: string }> {
  const [b] = await db().delete(bloqueio).where(eq(bloqueio.id, id)).returning();
  if (!b) return { ok: false, erro: "Item não encontrado." };
  const tipo = b.tipo as TipoDado;
  await registrar({
    categoria: "acao",
    acao: "antifraude.bloqueio_removido",
    descricao: `Tirou da lista de bloqueio: ${ROTULO_DADO[tipo]} ${rotuloDado(tipo, b.valor)} (incluído por ${b.usuarioNome ?? "sistema"}: ${b.motivo})`,
    usuario: u,
    alvo: `bloqueio:${b.id}`,
    detalhe: { tipo, motivo: b.motivo, origem: b.origem, incluidoEm: b.criadoEm },
    ip: ctx.ip,
  });
  return { ok: true, dado: { tipo, valor: b.valor } };
}

/* ================================================================ fila e detalhe */

export type ItemFila = Awaited<ReturnType<typeof listarFila>>[number];

/**
 * Pedidos que pedem olho humano: pagos e retidos (em análise), aguardando pagamento com nota de
 * revisão ou bloqueio, e os bloqueados no checkout nos últimos 30 dias. Mais antigo primeiro.
 */
export async function listarFila() {
  const desde = new Date(Date.now() - 30 * 86_400_000);
  const cond: SQL = or(
    eq(pedido.status, "em_analise"),
    and(eq(pedido.status, "aguardando_pagamento"), inArray(pedido.faixaRisco, ["revisao", "bloqueia"])),
    and(eq(pedido.status, "bloqueado"), gte(pedido.criadoEm, desde)),
  )!;
  return db()
    .select({
      id: pedido.id,
      numero: pedido.numero,
      nome: sql<string>`${pedido.contato}->>'nome'`,
      status: pedido.status,
      nota: pedido.notaRisco,
      faixa: pedido.faixaRisco,
      totalCentavos: pedido.totalCentavos,
      formaPagamento: pedido.formaPagamento,
      criadoEm: pedido.criadoEm,
      pagoEm: pedido.pagoEm,
      liberadoAte: pedido.riscoLiberadoAte,
      // colunas qualificadas à mão: dentro do sql``, o Drizzle escreve só "id"
      documento: sql<StatusDocumento | null>`(select d.status from documento_risco d where d.pedido_id = "pedido"."id" order by d.solicitado_em desc limit 1)`,
      ultimaDecisao: sql<AcaoRisco | null>`(select x.acao from decisao_risco x where x.pedido_id = "pedido"."id" order by x.criado_em desc limit 1)`,
    })
    .from(pedido)
    .where(cond)
    .orderBy(asc(pedido.criadoEm))
    .limit(300);
}

export async function resumoAntifraude() {
  const desde = new Date(Date.now() - 30 * 86_400_000);
  const [r] = await db()
    .select({
      emAnalise: sql<number>`(count(*) filter (where ${pedido.status} = 'em_analise' or (${pedido.status} = 'aguardando_pagamento' and ${pedido.faixaRisco} in ('revisao', 'bloqueia'))))::int`,
      bloqueados: sql<number>`(count(*) filter (where ${pedido.status} = 'bloqueado' and ${pedido.criadoEm} >= ${desde.toISOString()}::timestamptz))::int`,
      valorBarrado: sql<number>`coalesce(sum(${pedido.totalCentavos}) filter (where ${pedido.status} = 'bloqueado' and ${pedido.criadoEm} >= ${desde.toISOString()}::timestamptz), 0)::int`,
      analisados: sql<number>`(count(*) filter (where ${pedido.notaRisco} is not null and ${pedido.criadoEm} >= ${desde.toISOString()}::timestamptz))::int`,
      aprovadosAuto: sql<number>`(count(*) filter (where ${pedido.faixaRisco} = 'aprova' and ${pedido.criadoEm} >= ${desde.toISOString()}::timestamptz))::int`,
    })
    .from(pedido);
  return r;
}

export type RiscoDoPedido = NonNullable<Awaited<ReturnType<typeof riscoDoPedido>>>;

/** Nota, motivos, histórico de análises e os dados do pedido com o que está ligado a cada um. */
export async function riscoDoPedido(pedidoId: string) {
  const [p] = await db().select({ id: pedido.id, nota: pedido.notaRisco, faixa: pedido.faixaRisco }).from(pedido).where(eq(pedido.id, pedidoId)).limit(1);
  if (!p) return null;
  const analises = await db()
    .select({ momento: analiseRisco.momento, nota: analiseRisco.nota, faixa: analiseRisco.faixa, motivos: analiseRisco.motivos, quem: analiseRisco.quem, ms: analiseRisco.ms, criadoEm: analiseRisco.criadoEm })
    .from(analiseRisco)
    .where(eq(analiseRisco.pedidoId, pedidoId))
    .orderBy(desc(analiseRisco.criadoEm))
    .limit(20);
  const meus = await db().select({ tipo: vinculo.tipo, valor: vinculo.valor, documento: vinculo.documento }).from(vinculo).where(eq(vinculo.pedidoId, pedidoId));
  const ligacoes = meus.length
    ? await db()
        .select({
          tipo: vinculo.tipo,
          valor: vinculo.valor,
          documento: vinculo.documento,
          pedidoId: pedido.id,
          numero: pedido.numero,
          status: pedido.status,
          nome: sql<string>`${pedido.contato}->>'nome'`,
          nota: pedido.notaRisco,
          criadoEm: pedido.criadoEm,
        })
        .from(vinculo)
        .innerJoin(pedido, eq(pedido.id, vinculo.pedidoId))
        .where(and(ne(vinculo.pedidoId, pedidoId), or(...meus.map((d) => and(eq(vinculo.tipo, d.tipo), eq(vinculo.valor, d.valor))))))
        .orderBy(desc(pedido.criadoEm))
        .limit(200)
    : [];
  const naLista = meus.length
    ? await db()
        .select({ tipo: bloqueio.tipo, valor: bloqueio.valor, motivo: bloqueio.motivo, quem: bloqueio.usuarioNome, criadoEm: bloqueio.criadoEm })
        .from(bloqueio)
        .where(or(...meus.map((d) => and(eq(bloqueio.tipo, d.tipo), eq(bloqueio.valor, d.valor)))))
    : [];
  const ordem = (t: string) => TIPOS_DADO.indexOf(t as TipoDado);
  const dados = [...meus]
    .sort((a, b) => ordem(a.tipo) - ordem(b.tipo))
    .map((d) => {
      const outros = ligacoes.filter((l) => l.tipo === d.tipo && l.valor === d.valor);
      const bl = naLista.find((b) => b.tipo === d.tipo && b.valor === d.valor);
      return {
        tipo: d.tipo as TipoDado,
        valor: d.valor,
        rotulo: rotuloDado(d.tipo as TipoDado, d.valor),
        bloqueio: bl ? { motivo: bl.motivo, quem: bl.quem, criadoEm: bl.criadoEm } : null,
        outrosDocumentos: new Set(outros.filter((o) => o.documento !== d.documento).map((o) => o.documento)).size,
        pedidos: outros.slice(0, 5).map((o) => ({ id: o.pedidoId, numero: o.numero, status: o.status as StatusPedido, nome: o.nome, nota: o.nota, mesmoDocumento: o.documento === d.documento })),
        totalPedidos: outros.length,
      };
    });
  return { nota: p.nota, faixa: p.faixa as Faixa | null, analises, dados };
}

/* ================================================================ dados do pedido e bloqueio em lote (Passo 21) */

/** Os dados normalizados que um pedido gravou (CPF, e-mail, telefone, endereços, aparelho). */
export async function dadosGravados(ex: Executor, pedidoId: string): Promise<Dado[]> {
  const linhas = await ex.select({ tipo: vinculo.tipo, valor: vinculo.valor }).from(vinculo).where(eq(vinculo.pedidoId, pedidoId));
  return linhas.map((l) => ({ tipo: l.tipo as TipoDado, valor: l.valor }));
}

/** Põe todos os dados do pedido na lista (os que já estão ficam como estão). Cada inclusão é auditada. */
export async function bloquearDadosDoPedido(pedidoId: string, motivo: string, origem: "pedido" | "chargeback", u: Quem, ctx: Contexto) {
  const dados = await dadosGravados(db(), pedidoId);
  let incluidos = 0;
  for (const d of dados) {
    // a chave gravada do endereço é "cep|número|complemento"; a inclusão lê o formato do painel ("cep, número, complemento")
    const valor = d.tipo === "endereco" ? d.valor.split("|").join(",") : d.valor;
    const r = await adicionarBloqueio({ tipo: d.tipo, valor, motivo, pedidoId, origem }, u, ctx);
    if (r.ok) incluidos++;
  }
  return { dados, incluidos };
}

/* ================================================================ documento com selfie (Passo 21) */

export const linkDocumento = (token: string) => `${(process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "")}/documento/${token}`;

/** Novo pedido de documento (substitui o anterior em aberto, cujas fotos somem na próxima limpeza). */
export async function criarPedidoDocumento(ex: Executor, pedidoId: string, quem: string) {
  const agora = new Date();
  await ex
    .update(documentoRisco)
    .set({ status: "cancelado", apagarEm: agora })
    .where(and(eq(documentoRisco.pedidoId, pedidoId), inArray(documentoRisco.status, ["pendente", "enviado"])));
  const token = randomBytes(24).toString("base64url");
  const expiraEm = new Date(agora.getTime() + HORAS_LINK_DOCUMENTO * 3_600_000);
  await ex.insert(documentoRisco).values({ pedidoId, tokenHash: sha256(token), tokenCifrado: cifrar(token), solicitadoPor: quem, expiraEm });
  return { token, link: linkDocumento(token), expiraEm };
}

/** Decisão tomada: o pedido de documento em aberto fecha e as fotos entram no prazo de retenção. */
export async function encerrarDocumentos(ex: Executor, pedidoId: string, aprovado: boolean) {
  const agora = new Date();
  await ex
    .update(documentoRisco)
    .set({ status: sql`case when ${documentoRisco.status} = 'enviado' then ${aprovado ? "aprovado" : "recusado"} else 'cancelado' end`, apagarEm: dataParaApagar(agora, true) })
    .where(and(eq(documentoRisco.pedidoId, pedidoId), inArray(documentoRisco.status, ["pendente", "enviado"])));
}

/** Para a tela do cliente: o pedido de documento pelo token (nada de dado pessoal além do primeiro nome). */
export async function documentoPorToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [d] = await db()
    .select({ id: documentoRisco.id, status: documentoRisco.status, recebidos: documentoRisco.recebidos, expiraEm: documentoRisco.expiraEm, numero: pedido.numero, nome: sql<string>`${pedido.contato}->>'nome'` })
    .from(documentoRisco)
    .innerJoin(pedido, eq(pedido.id, documentoRisco.pedidoId))
    .where(eq(documentoRisco.tokenHash, sha256(token)))
    .limit(1);
  if (!d) return null;
  return { ...d, primeiroNome: d.nome.split(/\s+/)[0] ?? "", ativo: podeEnviarDocumento(d, new Date()) };
}

/** Link do documento em aberto do pedido (para a tela do pedido do cliente). */
export async function documentoAbertoDoPedido(pedidoId: string) {
  const [d] = await db()
    .select({ tokenCifrado: documentoRisco.tokenCifrado, status: documentoRisco.status, expiraEm: documentoRisco.expiraEm })
    .from(documentoRisco)
    .where(and(eq(documentoRisco.pedidoId, pedidoId), inArray(documentoRisco.status, ["pendente", "enviado"])))
    .orderBy(desc(documentoRisco.solicitadoEm))
    .limit(1);
  if (!d || d.expiraEm <= new Date()) return null;
  return { enviado: d.status === "enviado", caminho: `/documento/${decifrar(d.tokenCifrado)}` };
}

/** O cliente mandou uma foto: confere, refaz sem metadados, cifra e grava. Com as duas, fica "enviado". */
export async function receberFoto(token: string, foto: FotoDocumento, dados: Buffer): Promise<{ ok: true; completo: boolean } | { ok: false; erro: string }> {
  const d = await documentoPorToken(token);
  if (!d) return { ok: false, erro: "Link inválido." };
  if (!d.ativo.ok) return { ok: false, erro: d.ativo.motivo };
  const p = await prepararFoto(dados);
  if (!p.ok) return p;
  await gravarFoto(d.id, foto, p.jpeg);
  return db().transaction(async (tx) => {
    const [atual] = await tx.select().from(documentoRisco).where(eq(documentoRisco.id, d.id)).for("update");
    const recebidos = [...new Set([...atual.recebidos, foto])].filter((f) => FOTOS_DOCUMENTO.includes(f as FotoDocumento));
    const completo = FOTOS_DOCUMENTO.every((f) => recebidos.includes(f));
    const agora = new Date();
    const virouEnviado = completo && atual.status === "pendente";
    await tx
      .update(documentoRisco)
      .set({ recebidos, ...(virouEnviado ? { status: "enviado", enviadoEm: agora, apagarEm: dataParaApagar(agora, false) } : {}) })
      .where(eq(documentoRisco.id, d.id));
    if (virouEnviado) {
      const [p] = await tx.select({ status: pedido.status }).from(pedido).where(eq(pedido.id, atual.pedidoId));
      await tx.insert(pedidoHistorico).values({ pedidoId: atual.pedidoId, de: p.status, para: p.status, motivo: "Cliente enviou a foto do documento e a selfie", quem: "cliente" });
    }
    return { ok: true as const, completo };
  });
}

/** Pedidos de documento de um pedido, para o painel (o link volta a aparecer enquanto vale). */
export async function documentosDoPedido(pedidoId: string) {
  const linhas = await db().select().from(documentoRisco).where(eq(documentoRisco.pedidoId, pedidoId)).orderBy(desc(documentoRisco.solicitadoEm)).limit(10);
  const agora = new Date();
  return linhas.map((d) => ({
    id: d.id,
    status: d.status as StatusDocumento,
    recebidos: d.recebidos as FotoDocumento[],
    solicitadoPor: d.solicitadoPor,
    solicitadoEm: d.solicitadoEm,
    expiraEm: d.expiraEm,
    vencido: d.expiraEm <= agora && d.status === "pendente",
    enviadoEm: d.enviadoEm,
    apagarEm: d.apagarEm,
    apagado: d.apagadoEm !== null,
    link: (d.status === "pendente" || d.status === "enviado") && d.expiraEm > agora ? linkDocumento(decifrar(d.tokenCifrado)) : null,
  }));
}
export type DocumentoDoPedido = Awaited<ReturnType<typeof documentosDoPedido>>[number];

/** Para abrir a foto no painel: de que pedido é e se ainda existe. */
export async function documentoParaVer(id: string) {
  const [d] = await db()
    .select({ id: documentoRisco.id, recebidos: documentoRisco.recebidos, apagadoEm: documentoRisco.apagadoEm, numero: pedido.numero, pedidoId: pedido.id })
    .from(documentoRisco)
    .innerJoin(pedido, eq(pedido.id, documentoRisco.pedidoId))
    .where(eq(documentoRisco.id, id))
    .limit(1);
  return d ?? null;
}

/** Apaga as fotos que passaram do prazo de retenção (roda de hora em hora). Fica só o registro. */
export async function apagarDocumentosVencidos(agora = new Date()) {
  const vencidos = await db()
    .select({ id: documentoRisco.id })
    .from(documentoRisco)
    .where(and(lt(documentoRisco.apagarEm, agora), isNull(documentoRisco.apagadoEm)))
    .limit(200);
  for (const v of vencidos) {
    await apagarFotos(v.id);
    await db().update(documentoRisco).set({ apagadoEm: agora }).where(eq(documentoRisco.id, v.id));
  }
  if (vencidos.length) console.log(JSON.stringify({ nivel: "info", evento: "antifraude.documentos_apagados", quantidade: vencidos.length }));
  return vencidos.length;
}

/* ================================================================ chargebacks (Passo 21) */

export type EntradaChargeback = { numero: number; tipo: ChargebackTipo; valorCentavos: number; motivo: string; recebidoEm: Date; situacao: SituacaoChargeback | null; bloquear: boolean };

/** Registra chargeback ou fraude confirmada (auditado). Com "bloquear", os dados do pedido vão para a lista. */
export async function registrarChargeback(e: EntradaChargeback, u: Quem, ctx: Contexto): Promise<{ ok: true; dados: Dado[]; incluidos: number } | { ok: false; erro: string }> {
  const [p] = await db().select({ id: pedido.id, total: pedido.totalCentavos }).from(pedido).where(eq(pedido.numero, e.numero)).limit(1);
  if (!p) return { ok: false, erro: `Pedido #${e.numero} não encontrado.` };
  if (!Number.isInteger(e.valorCentavos) || e.valorCentavos <= 0) return { ok: false, erro: "Informe o valor." };
  if (e.valorCentavos > p.total) return { ok: false, erro: "O valor passa do total do pedido." };
  const motivo = e.motivo.trim().slice(0, 300);
  if (motivo.length < 3) return { ok: false, erro: "Escreva o motivo." };
  if (e.recebidoEm.getTime() > Date.now() + 86_400_000) return { ok: false, erro: "A data não pode estar no futuro." };
  const [novo] = await db()
    .insert(chargeback)
    .values({ pedidoId: p.id, tipo: e.tipo, valorCentavos: e.valorCentavos, motivo, recebidoEm: e.recebidoEm, situacao: e.tipo === "chargeback" ? (e.situacao ?? "em_disputa") : null, bloqueouDados: e.bloquear, usuarioId: u.id, usuarioNome: u.nome })
    .returning({ id: chargeback.id });
  await registrar({
    categoria: "acao",
    acao: "antifraude.chargeback",
    descricao: `Registrou ${ROTULO_CHARGEBACK[e.tipo].toLowerCase()} no pedido #${e.numero} (${(e.valorCentavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}): ${motivo}`,
    usuario: u,
    alvo: `pedido:${p.id}`,
    detalhe: { chargeback: novo.id, bloquear: e.bloquear },
    ip: ctx.ip,
  });
  if (!e.bloquear) return { ok: true, dados: [], incluidos: 0 };
  const b = await bloquearDadosDoPedido(p.id, `${ROTULO_CHARGEBACK[e.tipo]} do pedido #${e.numero}`, "chargeback", u, ctx);
  return { ok: true, ...b };
}

export async function listarChargebacks() {
  return db()
    .select({
      id: chargeback.id,
      pedidoId: chargeback.pedidoId,
      numero: pedido.numero,
      nome: sql<string>`${pedido.contato}->>'nome'`,
      tipo: chargeback.tipo,
      valorCentavos: chargeback.valorCentavos,
      motivo: chargeback.motivo,
      recebidoEm: chargeback.recebidoEm,
      situacao: chargeback.situacao,
      bloqueouDados: chargeback.bloqueouDados,
      quem: chargeback.usuarioNome,
    })
    .from(chargeback)
    .innerJoin(pedido, eq(pedido.id, chargeback.pedidoId))
    .orderBy(desc(chargeback.recebidoEm))
    .limit(300);
}
export type ChargebackLista = Awaited<ReturnType<typeof listarChargebacks>>[number];

export async function mudarSituacaoChargeback(id: string, situacao: SituacaoChargeback, u: Quem, ctx: Contexto): Promise<{ ok: true } | { ok: false; erro: string }> {
  const [c] = await db().update(chargeback).set({ situacao }).where(and(eq(chargeback.id, id), eq(chargeback.tipo, "chargeback"))).returning({ pedidoId: chargeback.pedidoId });
  if (!c) return { ok: false, erro: "Chargeback não encontrado." };
  await registrar({ categoria: "acao", acao: "antifraude.chargeback_situacao", descricao: `Mudou a situação de um chargeback para "${ROTULO_SITUACAO[situacao]}"`, usuario: u, alvo: `pedido:${c.pedidoId}`, ip: ctx.ip });
  return { ok: true };
}

/* ================================================================ relatório (Passo 21) */

/** Indicadores do antifraude num período: aprovação, revisão, tempo, o que foi barrado e o que escapou. */
export async function relatorioAntifraude(dias = 30) {
  const desde = new Date(Date.now() - dias * 86_400_000);
  const d = desde.toISOString();
  const [ped] = await db()
    .select({
      analisados: sql<number>`(count(*) filter (where ${pedido.notaRisco} is not null))::int`,
      vendidos: sql<number>`(count(*) filter (where ${pedido.status} in ('pago', 'em_separacao', 'faturado', 'enviado', 'entregue')))::int`,
      barrados: sql<number>`(count(*) filter (where ${pedido.status} = 'bloqueado'))::int`,
      valorBarrado: sql<number>`coalesce(sum(${pedido.totalCentavos}) filter (where ${pedido.status} = 'bloqueado'), 0)::bigint`,
      estornosPendentes: sql<number>`(count(*) filter (where ${pedido.estorno} = 'pendente'))::int`,
    })
    .from(pedido)
    .where(gte(pedido.criadoEm, desde));
  const decisoes = await db()
    .select({ acao: decisaoRisco.acao, n: sql<number>`count(*)::int`, espera: sql<number | null>`avg(${decisaoRisco.esperaMin})::int`, valor: sql<number>`coalesce(sum(${pedido.totalCentavos}), 0)::bigint` })
    .from(decisaoRisco)
    .innerJoin(pedido, eq(pedido.id, decisaoRisco.pedidoId))
    .where(gte(decisaoRisco.criadoEm, desde))
    .groupBy(decisaoRisco.acao);
  const porAcao = (a: string) => decisoes.find((x) => x.acao === a);
  const finais = decisoes.filter((x) => x.acao !== "pedir_documento");
  const nFinais = finais.reduce((s, x) => s + x.n, 0);
  const esperaMedia = nFinais ? Math.round(finais.reduce((s, x) => s + (x.espera ?? 0) * x.n, 0) / nFinais) : null;
  const recusados = (porAcao("recusar")?.n ?? 0) + (porAcao("recusar_bloquear")?.n ?? 0);
  const valorRecusado = Number(porAcao("recusar")?.valor ?? 0) + Number(porAcao("recusar_bloquear")?.valor ?? 0);
  const cbs = await db()
    .select({ tipo: chargeback.tipo, n: sql<number>`count(*)::int`, valor: sql<number>`coalesce(sum(${chargeback.valorCentavos}), 0)::bigint` })
    .from(chargeback)
    .where(gte(chargeback.recebidoEm, desde))
    .groupBy(chargeback.tipo);
  const cb = (t: string) => cbs.find((x) => x.tipo === t);

  // regras por trás do que foi barrado/recusado e do que escapou (chargeback ou fraude): a última análise de cada pedido
  const ultimaAnalise = async (cond: SQL) =>
    (
      await db()
        .selectDistinctOn([analiseRisco.pedidoId], { motivos: analiseRisco.motivos })
        .from(analiseRisco)
        .where(cond)
        .orderBy(analiseRisco.pedidoId, desc(analiseRisco.criadoEm))
    ).map((l) => l.motivos);
  const barradosIds = sql`select ${pedido.id} from ${pedido} where ${pedido.status} = 'bloqueado' and ${pedido.criadoEm} >= ${d}::timestamptz union select ${decisaoRisco.pedidoId} from ${decisaoRisco} where ${decisaoRisco.acao} in ('recusar', 'recusar_bloquear') and ${decisaoRisco.criadoEm} >= ${d}::timestamptz`;
  const escaparamIds = sql`select ${chargeback.pedidoId} from ${chargeback} where ${chargeback.recebidoEm} >= ${d}::timestamptz`;
  const [regrasBarrados, regrasEscaparam] = await Promise.all([ultimaAnalise(sql`${analiseRisco.pedidoId} in (${barradosIds})`), ultimaAnalise(sql`${analiseRisco.pedidoId} in (${escaparamIds})`)]);

  const recentes = await db()
    .select({ id: decisaoRisco.id, acao: decisaoRisco.acao, motivo: decisaoRisco.motivo, nota: decisaoRisco.nota, esperaMin: decisaoRisco.esperaMin, quem: decisaoRisco.usuarioNome, criadoEm: decisaoRisco.criadoEm, numero: pedido.numero })
    .from(decisaoRisco)
    .innerJoin(pedido, eq(pedido.id, decisaoRisco.pedidoId))
    .orderBy(desc(decisaoRisco.criadoEm))
    .limit(15);

  return {
    dias,
    analisados: ped.analisados,
    vendidos: ped.vendidos,
    taxaAprovacao: percentual(ped.vendidos, ped.analisados),
    revisoes: nFinais,
    aprovadosNaRevisao: porAcao("aprovar")?.n ?? 0,
    documentosPedidos: porAcao("pedir_documento")?.n ?? 0,
    esperaMediaMin: esperaMedia,
    barrados: ped.barrados,
    recusados,
    valorEvitado: Number(ped.valorBarrado) + valorRecusado,
    estornosPendentes: ped.estornosPendentes,
    chargebacks: cb("chargeback")?.n ?? 0,
    valorChargebacks: Number(cb("chargeback")?.valor ?? 0),
    fraudesConfirmadas: cb("fraude")?.n ?? 0,
    regrasBarrados: regrasMaisFrequentes(regrasBarrados),
    regrasEscaparam: regrasMaisFrequentes(regrasEscaparam),
    recentes: recentes.map((r) => ({ ...r, acao: r.acao as AcaoRisco })),
  };
}
export type RelatorioAntifraude = Awaited<ReturnType<typeof relatorioAntifraude>>;
