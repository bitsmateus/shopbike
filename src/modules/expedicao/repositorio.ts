/*
 * Expedição no banco (Passo 22): quadro, ficha, avanço do pedido e dados das etiquetas.
 * Cada avanço é uma transação (trava o pedido, confere a regra, grava envio, status e histórico).
 * A auditoria fica nas ações do painel (acoes.ts).
 */
import "server-only";
import { and, asc, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { banco, schema } from "@/db";
import { ROTULO_FORMA, type FormaPagamento, type StatusPedido } from "@/modules/pedidos";
import { acoesDoPedido, DIAS_ENVIADOS_NO_QUADRO, etapaDoPedido, motivoHistorico, podeFazer, statusDepois, type AcaoExpedicao, type Etapa } from "./regras";

const { pedido, pedidoItem, pedidoHistorico, envio, pagamento, pagamentoPix, decisaoRisco } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}
type Tx = Parameters<Parameters<ReturnType<typeof db>["transaction"]>[0]>[0];

/**
 * Retido na expedição: depois do pagamento, um dado do pedido entrou na lista de bloqueio (nota refeita
 * com faixa "bloqueia") e ninguém do antifraude liberou depois disso. Nada é despachado assim.
 */
// Colunas com o nome da tabela escrito: numa consulta só de "pedido", o Drizzle escreve "id" sem a
// tabela, e dentro da subconsulta isso viraria o id da analise_risco.
const retidoSql = sql<boolean>`(
  "pedido"."faixa_risco" = 'bloqueia' and exists (
    select 1 from analise_risco a
    where a.pedido_id = "pedido"."id" and a.faixa = 'bloqueia' and a.momento in ('bloqueio', 'regras')
      and a.criado_em > coalesce("pedido"."pago_em", "pedido"."criado_em")
      and not exists (select 1 from decisao_risco d where d.pedido_id = "pedido"."id" and d.acao = 'aprovar' and d.criado_em > a.criado_em)
  )
)`;

export type CardExpedicao = {
  id: string;
  numero: number;
  cliente: string;
  itens: number;
  envio: string;
  retirada: boolean;
  status: StatusPedido;
  /** null: fora do quadro (entregue, retirada já entregue...) */
  etapa: Etapa | null;
  nf: string | null;
  /** NF emitida na Bruning (sem número aqui) */
  nfBruning: boolean;
  transportadora: string | null;
  codigo: string | null;
  retido: boolean;
  acoes: AcaoExpedicao[];
  pagoEm: string | null;
  enviadoEm: string | null;
};

/** Uma consulta para o quadro, a ficha e as etiquetas. */
async function selecionar(onde: SQL | undefined, limite = 500): Promise<CardExpedicao[]> {
  const linhas = await db()
    .select({
      id: pedido.id,
      numero: pedido.numero,
      contato: pedido.contato,
      freteNome: pedido.freteNome,
      freteTipo: pedido.freteTipo,
      status: pedido.status,
      pagoEm: pedido.pagoEm,
      nf: envio.nf,
      prontoEm: envio.prontoEm,
      enviadoEm: envio.enviadoEm,
      transportadora: envio.transportadora,
      codigo: envio.codigo,
      nfBruning: sql<boolean>`exists (select 1 from erp_venda v where v.pedido_id = "pedido"."id" and v.situacao = 'emitida')`,
      itens: sql<number>`(select coalesce(sum(i.qtd), 0) from pedido_item i where i.pedido_id = "pedido"."id")::int`,
      retido: retidoSql,
    })
    .from(pedido)
    .leftJoin(envio, eq(envio.pedidoId, pedido.id))
    .where(onde)
    .orderBy(asc(sql`coalesce(${pedido.pagoEm}, ${pedido.criadoEm})`))
    .limit(limite);
  return linhas.map((l) => {
    const estado = { status: l.status as StatusPedido, retirada: l.freteTipo === "retirada", prontoEm: l.prontoEm, retido: Boolean(l.retido) };
    return {
      id: l.id,
      numero: l.numero,
      cliente: l.contato.nome,
      itens: l.itens,
      envio: l.freteNome,
      retirada: estado.retirada,
      status: estado.status,
      etapa: etapaDoPedido(estado),
      nf: l.nf,
      nfBruning: Boolean(l.nfBruning),
      transportadora: l.transportadora,
      codigo: l.codigo,
      retido: estado.retido,
      acoes: acoesDoPedido(estado),
      pagoEm: l.pagoEm?.toISOString() ?? null,
      enviadoEm: l.enviadoEm?.toISOString() ?? null,
    };
  });
}

/** Pedidos do quadro: pagos até enviados nos últimos dias, mais antigos primeiro (quem pagou antes sai antes). */
export async function quadroExpedicao(agora = new Date()): Promise<CardExpedicao[]> {
  const desde = new Date(agora.getTime() - DIAS_ENVIADOS_NO_QUADRO * 86_400_000).toISOString();
  const cards = await selecionar(
    sql`${pedido.status} in ('pago', 'em_separacao', 'faturado') or (${pedido.status} = 'enviado' and ${pedido.freteTipo} <> 'retirada' and coalesce(${envio.enviadoEm}, ${pedido.atualizadoEm}) >= ${desde}::timestamptz)`,
  );
  return cards.filter((c) => c.etapa !== null);
}

export type FichaPedido = CardExpedicao & {
  criadoEm: string;
  canal: string;
  clienteId: string;
  contato: { nome: string; documento: string; email: string; whatsapp: string };
  entrega: { destinatario: string; endereco: string; bairro: string; cidade: string; uf: string; cep: string } | null;
  prazo: string;
  itensLista: { nome: string; variacao: string; sku: string; qtd: number; precoCentavos: number }[];
  freteCentavos: number;
  totalCentavos: number;
  pagamento: { forma: string; parcelas: number; detalhe: string | null };
  historico: { para: string; motivo: string; quem: string; quando: string }[];
};

const CANAL: Record<string, string> = { site: "Site", link: "Link do vendedor", ia: "IA no WhatsApp" };

/** Ficha completa para a expedição (só quem tem a permissão "expedicao" chega aqui). */
export async function fichaExpedicao(id: string): Promise<FichaPedido | null> {
  const card = (await quadroDe([id]))[0];
  if (!card) return null;
  const [p] = await db().select().from(pedido).where(eq(pedido.id, id)).limit(1);
  const itens = await db()
    .select({ nome: pedidoItem.nome, variacao: pedidoItem.variacaoTexto, sku: pedidoItem.sku, qtd: pedidoItem.qtd, preco: pedidoItem.precoUnitarioCentavos })
    .from(pedidoItem)
    .where(eq(pedidoItem.pedidoId, id))
    .orderBy(asc(pedidoItem.nome));
  const cartoes = await db()
    .select({ final: pagamento.final, parcelas: pagamento.parcelas, valor: pagamento.valorCentavos })
    .from(pagamento)
    .where(and(eq(pagamento.pedidoId, id), eq(pagamento.status, "capturado")))
    .orderBy(asc(pagamento.criadoEm));
  const [pix] = await db().select({ valor: pagamentoPix.valorCentavos }).from(pagamentoPix).where(and(eq(pagamentoPix.pedidoId, id), eq(pagamentoPix.status, "pago"))).limit(1);
  const hist = await db().select({ para: pedidoHistorico.para, motivo: pedidoHistorico.motivo, quem: pedidoHistorico.quem, quando: pedidoHistorico.quando }).from(pedidoHistorico).where(eq(pedidoHistorico.pedidoId, id)).orderBy(desc(pedidoHistorico.quando)).limit(20);
  const e = p.entrega;
  const detalhe = [...cartoes.map((c) => `Cartão final ${c.final}${c.parcelas > 1 ? ` em ${c.parcelas}x` : ""}`), ...(pix && cartoes.length ? ["Pix"] : [])].join(" + ") || null;
  return {
    ...card,
    criadoEm: p.criadoEm.toISOString(),
    canal: CANAL[p.canal] ?? p.canal,
    clienteId: p.clienteId,
    contato: p.contato,
    entrega: e ? { destinatario: e.destinatario, endereco: `${e.logradouro}, ${e.numero}${e.complemento ? ` · ${e.complemento}` : ""}`, bairro: e.bairro, cidade: e.cidade, uf: e.uf, cep: e.cep } : null,
    prazo: p.fretePrazo,
    itensLista: itens.map((i) => ({ nome: i.nome, variacao: i.variacao, sku: i.sku, qtd: i.qtd, precoCentavos: i.preco })),
    freteCentavos: p.freteCentavos,
    totalCentavos: p.totalCentavos,
    pagamento: { forma: ROTULO_FORMA[p.formaPagamento as FormaPagamento] ?? p.formaPagamento, parcelas: p.parcelas, detalhe },
    historico: hist.map((h) => ({ para: h.para, motivo: h.motivo, quem: h.quem, quando: h.quando.toISOString() })),
  };
}

/** Cards de pedidos específicos (mesma regra do quadro, sem o corte dos enviados). */
const quadroDe = (ids: string[]) => (ids.length ? selecionar(inArray(pedido.id, ids), ids.length) : Promise.resolve([]));

export type DadosAcao = { nf?: string; transportadora?: string; codigo?: string };
export type ResultadoAcao = { ok: true; numero: number; status: StatusPedido } | { ok: false; erro: string };

/**
 * Avança o pedido na expedição. Os dados já chegam normalizados (acoes.ts). Retirada na loja não
 * tem despacho; pedido retido pelo antifraude não anda.
 */
export async function avancarPedido(id: string, acao: AcaoExpedicao, dados: DadosAcao, quem: { id: string; nome: string }): Promise<ResultadoAcao> {
  return db().transaction(async (tx) => {
    const [p] = await tx.select({ id: pedido.id, numero: pedido.numero, status: pedido.status, freteTipo: pedido.freteTipo, retido: retidoSql }).from(pedido).where(eq(pedido.id, id)).for("update");
    if (!p) return { ok: false as const, erro: "Pedido não encontrado." };
    const [ev] = await tx.select().from(envio).where(eq(envio.pedidoId, id)).for("update");
    const estado = { status: p.status as StatusPedido, retirada: p.freteTipo === "retirada", prontoEm: ev?.prontoEm ?? null, retido: Boolean(p.retido) };
    const erro = podeFazer(estado, acao);
    if (erro) return { ok: false as const, erro };
    if (acao === "nf" && !dados.nf) return { ok: false as const, erro: "Informe o número da nota fiscal." };
    if (acao === "despachar" && (!dados.transportadora || !dados.codigo)) return { ok: false as const, erro: "Informe quem leva e o código de rastreio ou da minuta." };

    const agora = new Date();
    const mudanca: Partial<typeof envio.$inferInsert> = { atualizadoEm: agora };
    if (acao === "separar") mudanca.separadoEm = agora;
    if (acao === "nf") {
      mudanca.nf = dados.nf;
      if (!ev?.separadoEm) mudanca.separadoEm = agora;
    }
    if (acao === "pronto") mudanca.prontoEm = agora;
    if (acao === "despachar") Object.assign(mudanca, { transportadora: dados.transportadora, codigo: dados.codigo, enviadoEm: agora, prontoEm: ev?.prontoEm ?? agora });
    if (acao === "entregar") mudanca.entregueEm = agora;
    await gravarEnvio(tx, id, mudanca);

    const para = statusDepois(estado, acao);
    if (para !== estado.status) await tx.update(pedido).set({ status: para, atualizadoEm: agora }).where(eq(pedido.id, id));
    await tx.insert(pedidoHistorico).values({ pedidoId: id, de: estado.status, para, motivo: motivoHistorico(acao, { ...dados, retirada: estado.retirada }), quem: quem.nome, usuarioId: quem.id });
    return { ok: true as const, numero: p.numero, status: para };
  });
}

async function gravarEnvio(tx: Tx, pedidoId: string, m: Partial<typeof envio.$inferInsert>) {
  await tx
    .insert(envio)
    .values({ pedidoId, ...m })
    .onConflictDoUpdate({ target: envio.pedidoId, set: m });
}

/** Etiqueta impressa: marca "pronto" nos que estavam na etapa Etiqueta (os outros só reimprimem). */
export async function marcarEtiquetasImpressas(ids: string[], quem: { id: string; nome: string }) {
  const cards = await quadroDe(ids);
  let n = 0;
  for (const c of cards) if (c.etapa === "Etiqueta" && !c.retirada && c.acoes.includes("pronto") && (await avancarPedido(c.id, "pronto", {}, quem)).ok) n++;
  return n;
}

/**
 * Liberação do antifraude para um pedido retido na expedição (dado na lista de bloqueio depois de
 * pago). Grava a decisão "aprovar" (quem, nota, motivo) e o histórico.
 */
export async function liberarRetido(id: string, motivo: string, u: { id: string; nome: string }): Promise<ResultadoAcao> {
  return db().transaction(async (tx) => {
    const [p] = await tx.select({ id: pedido.id, numero: pedido.numero, status: pedido.status, nota: pedido.notaRisco, retido: retidoSql }).from(pedido).where(eq(pedido.id, id)).for("update");
    if (!p) return { ok: false as const, erro: "Pedido não encontrado." };
    if (!p.retido) return { ok: false as const, erro: "Este pedido não está retido." };
    await tx.insert(decisaoRisco).values({ pedidoId: id, acao: "aprovar", motivo, nota: p.nota, statusAntes: p.status, usuarioId: u.id, usuarioNome: u.nome });
    await tx.insert(pedidoHistorico).values({ pedidoId: id, de: p.status, para: p.status, motivo: `Liberado para despacho pelo antifraude (nota ${p.nota ?? "—"}): ${motivo}`, quem: u.nome, usuarioId: u.id });
    return { ok: true as const, numero: p.numero, status: p.status as StatusPedido };
  });
}

/** Ids pelos números (as etiquetas chegam por número na URL). */
export async function idsPorNumero(numeros: number[]) {
  if (!numeros.length) return [];
  const r = await db().select({ id: pedido.id, numero: pedido.numero }).from(pedido).where(inArray(pedido.numero, numeros));
  return numeros.map((n) => r.find((x) => x.numero === n)?.id).filter((x): x is string => Boolean(x));
}

/** Fichas dos pedidos, na ordem pedida (a rota das etiquetas confere quem pode ter etiqueta). */
export async function dadosParaEtiquetas(ids: string[]) {
  return (await Promise.all(ids.map((id) => fichaExpedicao(id)))).filter((f): f is FichaPedido => f !== null);
}

/** Contagens do cabeçalho. "Enviados hoje" conta pelo banco (quem já foi entregue também saiu hoje). */
export async function resumoQuadro(cards: CardExpedicao[]) {
  const [h] = await db().select({ n: sql<number>`count(*)::int` }).from(envio).where(sql`(${envio.enviadoEm} at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date`);
  return {
    separar: cards.filter((c) => c.etapa === "Separar").length,
    aguardandoNf: cards.filter((c) => c.etapa === "Aguardando NF").length,
    enviadosHoje: h?.n ?? 0,
  };
}
