/*
 * API para integrações (Passo 26): tokens, limite por minuto, log das chamadas e as consultas da IA.
 *
 * Token: "sb_live_" + 32 bytes aleatórios. Só o hash (sha256) vai para o banco; o painel mostra o token
 * uma única vez. Revogar é imediato. Cada chamada entra em api_log (rota e resultado, nunca parâmetros:
 * a consulta de pedido leva CPF) e o limite por minuto conta essas linhas.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { and, count, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { sha256 } from "@/modules/auth/cripto";
import { buscar } from "@/modules/busca/repositorio";
import { cardsParaApi, catalogoParaApi, categoriasParaApi, produtoDaLoja, urlDaLoja, variacaoParaFrete } from "@/modules/loja/repositorio";
import { slugCor } from "@/modules/loja/regras";
import { simularFrete } from "@/modules/pedidos/repositorio";
import type { StatusPedido, FormaPagamento } from "@/modules/pedidos/regras";
import {
  cardParaIa,
  DIAS_LOG_API,
  filtrarCards,
  freteParaIa,
  idDoLink,
  lerIdProduto,
  linhasDoFeed,
  pedidoParaIa,
  PREFIXO_TOKEN,
  prefixoVisivel,
  produtoParaIa,
  ROTULO_ESCOPO,
  TokenEntrada,
  type Escopo,
  type FiltroProdutos,
} from "./regras";

const { tokenApi, apiLog, pedido, pedidoItem } = schema;
// na subconsulta o Drizzle escreve "id" sem a tabela (e o Postgres pegaria o id do log)
const ID_TOKEN = sql.raw('"token_api"."id"');

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}
export type Quem = Pick<UsuarioSessao, "id" | "nome">;
type Resultado<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

/* ---------------------------------------------------------------- painel: tokens */

export async function listarTokens() {
  const umDia = new Date(Date.now() - 86_400_000).toISOString();
  return db()
    .select({
      id: tokenApi.id,
      nome: tokenApi.nome,
      prefixo: tokenApi.prefixo,
      escopos: tokenApi.escopos,
      limitePorMinuto: tokenApi.limitePorMinuto,
      criadoEm: tokenApi.criadoEm,
      ultimoUsoEm: tokenApi.ultimoUsoEm,
      chamadas24h: sql<number>`(select count(*)::int from ${apiLog} l where l.token_id = ${ID_TOKEN} and l.criado_em >= ${umDia}::timestamptz)`,
      erros24h: sql<number>`(select count(*)::int from ${apiLog} l where l.token_id = ${ID_TOKEN} and l.criado_em >= ${umDia}::timestamptz and l.status >= 400)`,
    })
    .from(tokenApi)
    .where(isNull(tokenApi.revogadoEm))
    .orderBy(desc(tokenApi.criadoEm));
}
export type TokenListado = Awaited<ReturnType<typeof listarTokens>>[number];

/** Cria o token e devolve o valor em claro (a única vez que ele existe fora de quem recebeu). */
export async function criarToken(bruto: unknown, u: Quem, ctx: Contexto): Promise<Resultado<{ token: string }>> {
  const e = TokenEntrada.safeParse(bruto);
  if (!e.success) return { ok: false, erro: e.error.issues[0]?.message ?? "Dados inválidos." };
  const token = PREFIXO_TOKEN + randomBytes(32).toString("base64url");
  const [t] = await db()
    .insert(tokenApi)
    .values({ nome: e.data.nome, tokenHash: sha256(token), prefixo: prefixoVisivel(token), escopos: e.data.escopos, limitePorMinuto: e.data.limitePorMinuto, criadoPor: u.id })
    .returning({ id: tokenApi.id });
  await registrar({
    categoria: "acao",
    acao: "api.token_criado",
    descricao: `Criou o token de API "${e.data.nome}" (${e.data.escopos.map((x) => ROTULO_ESCOPO[x].split(" (")[0]).join(", ")}; ${e.data.limitePorMinuto}/min)`,
    usuario: u,
    alvo: t.id,
    detalhe: { escopos: e.data.escopos, limitePorMinuto: e.data.limitePorMinuto },
    ip: ctx.ip,
  });
  return { ok: true, token };
}

export async function revogarToken(id: string, u: Quem, ctx: Contexto): Promise<Resultado> {
  const [t] = await db()
    .update(tokenApi)
    .set({ revogadoEm: new Date(), revogadoPor: u.nome })
    .where(and(eq(tokenApi.id, id), isNull(tokenApi.revogadoEm)))
    .returning({ nome: tokenApi.nome });
  if (!t) return { ok: false, erro: "Token não encontrado ou já revogado." };
  await registrar({ categoria: "acao", acao: "api.token_revogado", descricao: `Revogou o token de API "${t.nome}"`, usuario: u, alvo: id, ip: ctx.ip });
  return { ok: true };
}

/** Resumo do card "Agente de IA (n8n)": há token ativo de catálogo e quando foi a última chamada. */
export async function resumoApi() {
  const [r] = await db()
    .select({ ativos: count(), ultimo: sql<Date | null>`max(${tokenApi.ultimoUsoEm})` })
    .from(tokenApi)
    .where(isNull(tokenApi.revogadoEm));
  return { ativos: r?.ativos ?? 0, ultimoUso: r?.ultimo ? new Date(r.ultimo) : null };
}

/* ---------------------------------------------------------------- borda: autenticação, limite e log */

export type TokenAutenticado = { id: string; nome: string };
export type FalhaAuth = { status: 401 | 403 | 429; erro: string; tokenId?: string };

/** Confere o token, o escopo e o limite do último minuto. */
export async function autenticar(token: string | null, escopo: Escopo): Promise<{ ok: true; t: TokenAutenticado } | ({ ok: false } & FalhaAuth)> {
  if (!token) return { ok: false, status: 401, erro: "Token ausente ou inválido. Use Authorization: Bearer sb_live_…" };
  const [t] = await db()
    .select({ id: tokenApi.id, nome: tokenApi.nome, escopos: tokenApi.escopos, limite: tokenApi.limitePorMinuto })
    .from(tokenApi)
    .where(and(eq(tokenApi.tokenHash, sha256(token)), isNull(tokenApi.revogadoEm)))
    .limit(1);
  if (!t) return { ok: false, status: 401, erro: "Token ausente ou inválido. Use Authorization: Bearer sb_live_…" };
  if (!t.escopos.includes(escopo)) return { ok: false, status: 403, erro: `Este token não tem acesso a "${escopo}".`, tokenId: t.id };
  const umMinuto = new Date(Date.now() - 60_000).toISOString();
  const [{ n }] = await db()
    .select({ n: count() })
    .from(apiLog)
    .where(and(eq(apiLog.tokenId, t.id), gte(apiLog.criadoEm, sql`${umMinuto}::timestamptz`)));
  if (n >= t.limite) return { ok: false, status: 429, erro: `Limite de ${t.limite} chamadas por minuto. Tente de novo em instantes.`, tokenId: t.id };
  return { ok: true, t: { id: t.id, nome: t.nome } };
}

export async function registrarChamada(c: { tokenId: string | null; metodo: string; rota: string; status: number; ms: number }) {
  try {
    await db().insert(apiLog).values({ tokenId: c.tokenId, metodo: c.metodo, rota: c.rota.slice(0, 120), status: c.status, ms: c.ms });
    if (c.tokenId && c.status < 400) await db().update(tokenApi).set({ ultimoUsoEm: new Date() }).where(eq(tokenApi.id, c.tokenId));
  } catch {
    // log de chamada não derruba a resposta
  }
}

export async function limparLogApi() {
  const limite = new Date(Date.now() - DIAS_LOG_API * 86_400_000).toISOString();
  await db().delete(apiLog).where(lt(apiLog.criadoEm, sql`${limite}::timestamptz`));
}

/* ---------------------------------------------------------------- consultas */

export async function produtosParaIa(f: FiltroProdutos) {
  const base = urlDaLoja();
  let cards;
  if (f.q) {
    const r = await buscar(f.q, { limite: 100 });
    cards = f.categoria ? await cardsParaApi({ categoriaSlug: f.categoria, ids: r.cards.map((c) => c.id) }) : r.cards;
  } else cards = await cardsParaApi({ categoriaSlug: f.categoria });
  const achados = filtrarCards(cards, f);
  return { total: achados.length, produtos: achados.map((c) => cardParaIa(c, base)) };
}

/** Produto pelo id do feed (slug ou slug~cor); slug antigo segue para o atual (o mesmo 301 da loja). */
export async function produtoParaIaPorId(id: string) {
  const i = lerIdProduto(id);
  if (!i) return null;
  let r = await produtoDaLoja(i.slug);
  if (r?.tipo === "mudou") r = await produtoDaLoja(r.slug);
  return r?.tipo === "produto" ? produtoParaIa(r.p, urlDaLoja(), i.cor, slugCor) : null;
}

/** Feed do catálogo para a sincronização da IA: uma linha por produto + cor, só com estoque. */
export async function feedCatalogo() {
  const base = urlDaLoja();
  const itens = (await catalogoParaApi()).flatMap((x) =>
    linhasDoFeed(
      {
        slug: x.card.slug,
        nome: x.card.nome,
        marca: x.card.marca,
        precoCentavos: x.card.preco,
        precoDeCentavos: x.card.precoDe,
        emPromocao: x.card.emPromocao,
        descontoPix: x.card.descontoPix,
        ehBike: x.card.ehBike,
        seminova: x.seminova,
        trilha: x.trilha,
        descricao: x.descricao,
        variacoes: x.variacoes,
      },
      base,
      slugCor,
    ),
  );
  return { geradoEm: new Date().toISOString(), total: itens.length, itens };
}

export async function categoriasParaIa() {
  const base = urlDaLoja();
  return { categorias: (await categoriasParaApi()).map((c) => ({ ...c, link: `${base}/c/${c.slug}` })) };
}

/** Frete para um produto (id do feed ou link da loja nova) e um CEP: as mesmas opções da página do produto. */
export async function freteParaIaPorProduto(produto: string, cep: string, tamanho?: string) {
  const id = idDoLink(produto);
  const i = id ? lerIdProduto(id) : null;
  if (!i) return { ok: false as const, erro: "Produto inválido: use o id ou o link que veio da busca." };
  const variacaoId = await variacaoParaFrete(i.slug, i.cor, tamanho ?? null);
  if (!variacaoId) return { ok: false as const, erro: "Produto não encontrado." };
  return freteParaIa(await simularFrete(variacaoId, 1, cep), cep);
}

/** Pedido por número + CPF/CNPJ do comprador. Número certo com documento errado responde igual a "não existe". */
export async function pedidoParaIaPorNumero(numero: number, documento: string) {
  const [p] = await db()
    .select({
      id: pedido.id,
      numero: pedido.numero,
      status: pedido.status,
      contato: pedido.contato,
      criadoEm: pedido.criadoEm,
      pagoEm: pedido.pagoEm,
      formaPagamento: pedido.formaPagamento,
      parcelas: pedido.parcelas,
      totalCentavos: pedido.totalCentavos,
      freteNome: pedido.freteNome,
      freteTipo: pedido.freteTipo,
      fretePrazo: pedido.fretePrazo,
    })
    .from(pedido)
    .where(and(eq(pedido.numero, numero), sql`regexp_replace(${pedido.contato}->>'documento', '\\D', '', 'g') = ${documento}`))
    .limit(1);
  if (!p) return null;
  const itens = await db().select({ nome: pedidoItem.nome, variacao: pedidoItem.variacaoTexto, qtd: pedidoItem.qtd }).from(pedidoItem).where(eq(pedidoItem.pedidoId, p.id)).orderBy(pedidoItem.nome);
  return pedidoParaIa({
    numero: p.numero,
    status: p.status as StatusPedido,
    nome: p.contato.nome,
    criadoEm: p.criadoEm,
    pagoEm: p.pagoEm,
    formaPagamento: p.formaPagamento as FormaPagamento,
    parcelas: p.parcelas,
    totalCentavos: p.totalCentavos,
    frete: { nome: p.freteNome, tipo: p.freteTipo, prazo: p.fretePrazo },
    itens,
  });
}
