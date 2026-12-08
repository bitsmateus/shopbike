/*
 * Avaliações e perguntas no banco (Passo 25).
 *
 * Avaliação: o cliente logado que tem pedido enviado ou entregue com o produto (e o pedido aparece na
 * área dele, ou seja, com e-mail confirmado) avalia uma vez; editar volta para a moderação.
 * Pergunta: qualquer visitante, com limite por rede (hash do IP do dia, nunca o IP).
 * Nada aparece na loja antes de a equipe publicar. Moderar e responder ficam na auditoria, sem o texto
 * nem o nome de quem escreveu (LGPD).
 */
import "server-only";
import { and, asc, avg, count, desc, eq, gte, inArray, isNotNull, lt, sql, type SQL } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { sha256 } from "@/modules/auth/cripto";
import {
  AvaliacaoEntrada,
  LIMITE_PERGUNTAS_HORA,
  nomePublico,
  PerguntaEntrada,
  RespostaEntrada,
  resumoNotas,
  STATUS_COMPRA_VERIFICADA,
  type ResumoNotas,
  type StatusModeracao,
} from "./regras";

const { avaliacao, pergunta, produto, pedido, pedidoItem, cliente } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}
export type Quem = Pick<UsuarioSessao, "id" | "nome">;
type Resultado<T = object> = ({ ok: true } & T) | { ok: false; erro: string };
const erroDe = (e: { issues: { message: string }[] }) => ({ ok: false as const, erro: e.issues[0]?.message ?? "Dados inválidos." });

function hashIp(ip: string | undefined) {
  if (!ip) return null;
  return sha256(`${process.env.TOTP_CHAVE ?? ""}|pergunta|${new Date().toISOString().slice(0, 10)}|${ip}`);
}

/* ================================================================ loja */

export type AvaliacaoLoja = { id: string; nome: string; nota: number; titulo: string; texto: string; resposta: string; data: string; verificada: boolean };
export type PerguntaLoja = { id: string; nome: string; texto: string; resposta: string; data: string };

/** Publicadas do produto: resumo de todas e as 20 mais recentes. */
export async function avaliacoesDoProduto(produtoId: string): Promise<{ resumo: ResumoNotas; lista: AvaliacaoLoja[] }> {
  const b = banco();
  if (!b) return { resumo: resumoNotas([]), lista: [] };
  const publicada = and(eq(avaliacao.produtoId, produtoId), eq(avaliacao.status, "publicada"));
  const [notas, rs] = await Promise.all([
    b.db.select({ nota: avaliacao.nota, n: count() }).from(avaliacao).where(publicada).groupBy(avaliacao.nota),
    b.db.select().from(avaliacao).where(publicada).orderBy(desc(avaliacao.criadoEm)).limit(20),
  ]);
  return {
    resumo: resumoNotas(notas.flatMap((x) => Array<number>(x.n).fill(x.nota))),
    lista: rs.map((a) => ({ id: a.id, nome: a.nomePublico, nota: a.nota, titulo: a.titulo, texto: a.texto, resposta: a.resposta, data: a.criadoEm.toISOString(), verificada: a.pedidoId !== null })),
  };
}

/** Perguntas publicadas (sempre com resposta), as 30 mais recentes. */
export async function perguntasDoProduto(produtoId: string): Promise<PerguntaLoja[]> {
  const b = banco();
  if (!b) return [];
  const rs = await b.db
    .select()
    .from(pergunta)
    .where(and(eq(pergunta.produtoId, produtoId), eq(pergunta.status, "publicada")))
    .orderBy(desc(pergunta.respondidoEm))
    .limit(30);
  return rs.map((p) => ({ id: p.id, nome: p.nomePublico, texto: p.texto, resposta: p.resposta, data: p.criadoEm.toISOString() }));
}

/** Pedido enviado/entregue do cliente com o produto, que aparece na área dele (e-mail confirmado). */
async function pedidoQueComprova(clienteId: string, produtoId: string) {
  const [c] = await db().select({ confirmados: cliente.emailsConfirmados }).from(cliente).where(eq(cliente.id, clienteId));
  if (!c?.confirmados.length) return null;
  const [p] = await db()
    .select({ id: pedido.id })
    .from(pedido)
    .innerJoin(pedidoItem, eq(pedidoItem.pedidoId, pedido.id))
    .where(
      and(
        eq(pedido.clienteId, clienteId),
        eq(pedidoItem.produtoId, produtoId),
        inArray(pedido.status, [...STATUS_COMPRA_VERIFICADA]),
        inArray(sql`lower(${pedido.contato}->>'email')`, c.confirmados),
      ),
    )
    .orderBy(desc(pedido.criadoEm))
    .limit(1);
  return p?.id ?? null;
}

export type SituacaoAvaliacao =
  | { pode: false; motivo: "entrar" | "sem_compra" }
  | { pode: true; existente: { nota: number; titulo: string; texto: string; status: StatusModeracao } | null };

export async function situacaoAvaliacao(clienteId: string | null, produtoId: string): Promise<SituacaoAvaliacao> {
  if (!clienteId) return { pode: false, motivo: "entrar" };
  if (!(await pedidoQueComprova(clienteId, produtoId))) return { pode: false, motivo: "sem_compra" };
  const [a] = await db()
    .select()
    .from(avaliacao)
    .where(and(eq(avaliacao.clienteId, clienteId), eq(avaliacao.produtoId, produtoId)));
  return { pode: true, existente: a ? { nota: a.nota, titulo: a.titulo, texto: a.texto, status: a.status as StatusModeracao } : null };
}

/** Grava (ou edita) a avaliação do cliente. Sempre volta para "pendente". */
export async function avaliar(clienteId: string, produtoId: string, bruto: unknown): Promise<Resultado> {
  const lido = AvaliacaoEntrada.safeParse(bruto);
  if (!lido.success) return erroDe(lido.error);
  const pedidoId = await pedidoQueComprova(clienteId, produtoId);
  if (!pedidoId) return { ok: false, erro: "Só quem comprou este produto (pedido enviado ou entregue) pode avaliar." };
  const [c] = await db().select({ nome: cliente.nome }).from(cliente).where(eq(cliente.id, clienteId));
  const v = { nota: lido.data.nota, titulo: lido.data.titulo, texto: lido.data.texto, nomePublico: nomePublico(c?.nome ?? ""), pedidoId, status: "pendente", resposta: "", moderadoPor: null, moderadoEm: null, atualizadoEm: new Date() };
  await db()
    .insert(avaliacao)
    .values({ clienteId, produtoId, ...v })
    .onConflictDoUpdate({ target: [avaliacao.clienteId, avaliacao.produtoId], set: v });
  return { ok: true };
}

export async function perguntar(produtoId: string, bruto: unknown, clienteId: string | null, ctx: Contexto): Promise<Resultado> {
  const lido = PerguntaEntrada.safeParse(bruto);
  if (!lido.success) return erroDe(lido.error);
  const [p] = await db().select({ status: produto.status }).from(produto).where(eq(produto.id, produtoId));
  if (p?.status !== "ativo") return { ok: false, erro: "Produto não encontrado." };
  const ipHash = hashIp(ctx.ip);
  if (ipHash) {
    const [{ n }] = await db()
      .select({ n: count() })
      .from(pergunta)
      .where(and(eq(pergunta.ipHash, ipHash), gte(pergunta.criadoEm, new Date(Date.now() - 3_600_000))));
    if (n >= LIMITE_PERGUNTAS_HORA) return { ok: false, erro: "Muitas perguntas em sequência. Tente de novo mais tarde." };
  }
  await db().insert(pergunta).values({ produtoId, clienteId, nomePublico: nomePublico(lido.data.nome), texto: lido.data.texto, ipHash });
  return { ok: true };
}

/* ================================================================ painel */

export type ItemModeracao = {
  tipo: "avaliacao" | "pergunta";
  id: string;
  produto: string;
  produtoSlug: string;
  nome: string;
  clienteId: string | null;
  nota: number | null;
  titulo: string;
  texto: string;
  resposta: string;
  status: StatusModeracao;
  verificada: boolean;
  criadoEm: string;
  moderadoPor: string | null;
};

/** Fila do painel: avaliações e perguntas juntas, mais antigas primeiro quando pendentes. */
export async function filaModeracao(status: StatusModeracao = "pendente", limite = 100): Promise<ItemModeracao[]> {
  const ordem = status === "pendente" ? asc : desc;
  const [as, ps] = await Promise.all([
    db()
      .select({ a: avaliacao, produto: produto.nome, slug: produto.slug })
      .from(avaliacao)
      .innerJoin(produto, eq(produto.id, avaliacao.produtoId))
      .where(eq(avaliacao.status, status))
      .orderBy(ordem(avaliacao.atualizadoEm))
      .limit(limite),
    db()
      .select({ p: pergunta, produto: produto.nome, slug: produto.slug })
      .from(pergunta)
      .innerJoin(produto, eq(produto.id, pergunta.produtoId))
      .where(eq(pergunta.status, status))
      .orderBy(ordem(pergunta.criadoEm))
      .limit(limite),
  ]);
  const itens: ItemModeracao[] = [
    ...as.map(({ a, produto: nome, slug }) => ({
      tipo: "avaliacao" as const,
      id: a.id,
      produto: nome,
      produtoSlug: slug,
      nome: a.nomePublico,
      clienteId: a.clienteId,
      nota: a.nota,
      titulo: a.titulo,
      texto: a.texto,
      resposta: a.resposta,
      status: a.status as StatusModeracao,
      verificada: a.pedidoId !== null,
      criadoEm: a.atualizadoEm.toISOString(),
      moderadoPor: a.moderadoPor,
    })),
    ...ps.map(({ p, produto: nome, slug }) => ({
      tipo: "pergunta" as const,
      id: p.id,
      produto: nome,
      produtoSlug: slug,
      nome: p.nomePublico,
      clienteId: p.clienteId,
      nota: null,
      titulo: "",
      texto: p.texto,
      resposta: p.resposta,
      status: p.status as StatusModeracao,
      verificada: false,
      criadoEm: p.criadoEm.toISOString(),
      moderadoPor: p.respondidoPor,
    })),
  ];
  return itens.sort((x, y) => (status === "pendente" ? x.criadoEm.localeCompare(y.criadoEm) : y.criadoEm.localeCompare(x.criadoEm))).slice(0, limite);
}

/** Publicar (com resposta pública opcional) ou não publicar uma avaliação. */
export async function moderarAvaliacao(id: string, acao: "publicar" | "recusar", respostaBruta: unknown, u: Quem, ctx: Contexto): Promise<Resultado> {
  const r = RespostaEntrada.safeParse(respostaBruta ?? "");
  if (!r.success) return erroDe(r.error);
  const [a] = await db()
    .update(avaliacao)
    .set({ status: acao === "publicar" ? "publicada" : "recusada", resposta: acao === "publicar" ? r.data : "", moderadoPor: u.nome, moderadoEm: new Date() })
    .where(eq(avaliacao.id, id))
    .returning({ nota: avaliacao.nota, produtoId: avaliacao.produtoId });
  if (!a) return { ok: false, erro: "Avaliação não encontrada." };
  const [p] = await db().select({ nome: produto.nome }).from(produto).where(eq(produto.id, a.produtoId));
  await registrar({
    categoria: "acao",
    acao: acao === "publicar" ? "avaliacao.publicada" : "avaliacao.recusada",
    descricao: `${acao === "publicar" ? "Publicou" : "Não publicou"} uma avaliação de ${a.nota} ${a.nota === 1 ? "estrela" : "estrelas"} de ${p?.nome ?? "produto"}${acao === "publicar" && r.data ? " (com resposta da loja)" : ""}`,
    usuario: u,
    alvo: p?.nome ?? "Avaliação",
    detalhe: { avaliacaoId: id, produtoId: a.produtoId },
    ip: ctx.ip,
  });
  return { ok: true };
}

/** Responder e publicar, ou não publicar, uma pergunta. Publicar exige resposta. */
export async function moderarPergunta(id: string, acao: "publicar" | "recusar", respostaBruta: unknown, u: Quem, ctx: Contexto): Promise<Resultado> {
  const r = RespostaEntrada.safeParse(respostaBruta ?? "");
  if (!r.success) return erroDe(r.error);
  if (acao === "publicar" && r.data.length < 2) return { ok: false, erro: "Escreva a resposta antes de publicar." };
  const [q] = await db()
    .update(pergunta)
    .set(acao === "publicar" ? { status: "publicada", resposta: r.data, respondidoPor: u.nome, respondidoEm: new Date() } : { status: "recusada", respondidoPor: u.nome, respondidoEm: new Date() })
    .where(eq(pergunta.id, id))
    .returning({ produtoId: pergunta.produtoId });
  if (!q) return { ok: false, erro: "Pergunta não encontrada." };
  const [p] = await db().select({ nome: produto.nome }).from(produto).where(eq(produto.id, q.produtoId));
  await registrar({
    categoria: "acao",
    acao: acao === "publicar" ? "pergunta.respondida" : "pergunta.recusada",
    descricao: `${acao === "publicar" ? "Respondeu e publicou" : "Não publicou"} uma pergunta de ${p?.nome ?? "produto"}`,
    usuario: u,
    alvo: p?.nome ?? "Pergunta",
    detalhe: { perguntaId: id, produtoId: q.produtoId },
    ip: ctx.ip,
  });
  return { ok: true };
}

/** Números do topo e notas por produto. */
export async function resumoModeracao() {
  const trinta = new Date(Date.now() - 30 * 86_400_000);
  const [[m], [pa], [pp], [tempo], porProduto] = await Promise.all([
    db()
      .select({ media: avg(avaliacao.nota), total: count() })
      .from(avaliacao)
      .where(eq(avaliacao.status, "publicada")),
    db().select({ n: count() }).from(avaliacao).where(eq(avaliacao.status, "pendente")),
    db().select({ n: count() }).from(pergunta).where(eq(pergunta.status, "pendente")),
    db()
      .select({ horas: sql<string | null>`avg(extract(epoch from (${pergunta.respondidoEm} - ${pergunta.criadoEm})) / 3600)` })
      .from(pergunta)
      .where(and(eq(pergunta.status, "publicada"), isNotNull(pergunta.respondidoEm), gte(pergunta.respondidoEm, trinta))),
    db()
      .select({ produto: produto.nome, media: avg(avaliacao.nota), total: count() })
      .from(avaliacao)
      .innerJoin(produto, eq(produto.id, avaliacao.produtoId))
      .where(eq(avaliacao.status, "publicada"))
      .groupBy(produto.nome)
      .orderBy(desc(count()), asc(produto.nome))
      .limit(8),
  ]);
  return {
    media: m.total ? Math.round(Number(m.media) * 10) / 10 : null,
    publicadas: m.total,
    pendentes: pa.n + pp.n,
    horasResposta: tempo.horas === null ? null : Number(tempo.horas),
    porProduto: porProduto.map((x) => ({ produto: x.produto, nota: Math.round(Number(x.media) * 10) / 10, total: x.total })),
  };
}

/** Limpeza: hash de IP das perguntas com mais de 2 dias. */
export async function limparPerguntas() {
  const conds: SQL[] = [lt(pergunta.criadoEm, new Date(Date.now() - 2 * 86_400_000)), isNotNull(pergunta.ipHash)];
  await db()
    .update(pergunta)
    .set({ ipHash: null })
    .where(and(...conds));
}
