/*
 * Busca da loja: índice no Meilisearch, sinônimos, produtos fixados por termo e log de pesquisas.
 *
 * Sincronização (enquanto o worker não existe): cada gravação do catálogo manda os produtos mexidos
 * para o índice na hora, sem segurar a tela se o Meilisearch estiver fora; ao subir o servidor, o índice
 * vazio é reconstruído; e o painel tem "Reconstruir índice". Se o Meilisearch cair, a loja continua
 * buscando no Postgres (busca reserva, sem tolerância a erro de digitação).
 */
import "server-only";
import { and, asc, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { buscarNaLoja, cardsPorIds } from "@/modules/loja/repositorio";
import type { CardLoja } from "@/modules/loja";
import * as meili from "./meili";
import { aplicarFixados, documentoDoProduto, lerEquivalentes, normalizarTermo, sinonimosParaMeili, type DocumentoBusca } from "./regras";

const { produto, variacao, marca, categoria, produtoCategoria, buscaSinonimo, buscaFixado, buscaLog } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

type Quem = Pick<UsuarioSessao, "id" | "nome">;
const auditar = (u: Quem, ctx: Contexto, acao: string, descricao: string, alvo: string, detalhe: Record<string, unknown> = {}) =>
  registrar({ categoria: "acao", acao, descricao, usuario: u, alvo, detalhe, ip: ctx.ip });

const log = (nivel: "info" | "aviso", evento: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ nivel, evento, ...extra }));

/* ---------------------------------------------------------------- documentos do índice */

const LOTE = 1_000;

/** Documentos dos produtos ativos (todos, ou só os ids pedidos). */
async function documentos(ids?: string[]): Promise<DocumentoBusca[]> {
  const ps = await db()
    .select({ id: produto.id, nome: produto.nome, codigo: produto.codigo, ean: produto.ean, tags: produto.tags, ficha: produto.ficha, sobConsulta: produto.sobConsulta, marca: sql<string>`coalesce(${marca.nome}, '')` })
    .from(produto)
    .leftJoin(marca, eq(marca.id, produto.marcaId))
    .where(and(eq(produto.status, "ativo"), ids ? inArray(produto.id, ids) : undefined));
  if (!ps.length) return [];
  const pids = ps.map((p) => p.id);
  const [vs, links, cats] = await Promise.all([
    db()
      .select({ produtoId: variacao.produtoId, sku: variacao.sku, ean: variacao.ean, tamanho: variacao.tamanho, cor: variacao.cor, aro: variacao.aro, disponivel: sql<number>`greatest(${variacao.estoque} - ${variacao.reservado}, 0)::int` })
      .from(variacao)
      .where(and(inArray(variacao.produtoId, pids), eq(variacao.ativo, true))),
    db().select().from(produtoCategoria).where(inArray(produtoCategoria.produtoId, pids)),
    db().select({ id: categoria.id, nome: categoria.nome, paiId: categoria.paiId, ativo: categoria.ativo }).from(categoria),
  ]);
  const porId = new Map(cats.map((c) => [c.id, c]));
  // a categoria e as de cima (achar "bicicleta" num produto da subcategoria MTB)
  const acima = (id: string) => {
    const r: { id: string; nome: string }[] = [];
    for (let c = porId.get(id); c && !r.some((x) => x.id === c!.id); c = c.paiId ? porId.get(c.paiId) : undefined) r.push({ id: c.id, nome: c.nome });
    return r;
  };
  return ps.map((p) =>
    documentoDoProduto({
      ...p,
      categorias: links.filter((l) => l.produtoId === p.id).flatMap((l) => acima(l.categoriaId)),
      variacoes: vs.filter((v) => v.produtoId === p.id),
    }),
  );
}

async function sinonimosAtuais() {
  return sinonimosParaMeili(await db().select({ termo: buscaSinonimo.termo, equivalentes: buscaSinonimo.equivalentes }).from(buscaSinonimo));
}

/** Manda os produtos para o índice: os ativos entram/atualizam, os outros saem. */
export async function indexarProdutos(ids: string[]) {
  if (!meili.meiliConfigurado() || !ids.length) return null;
  const docs = await documentos(ids);
  const ativos = new Set(docs.map((d) => d.id));
  const fora = ids.filter((id) => !ativos.has(id));
  const tarefas = [];
  if (docs.length) tarefas.push(await meili.enviarDocumentos(docs));
  if (fora.length) tarefas.push(await meili.apagarDocumentos(fora));
  return tarefas;
}

/**
 * Reconstrói o índice do zero num índice novo e troca pelo atual quando estiver pronto
 * (a loja não fica sem busca no meio). Leva alguns segundos com o catálogo inteiro.
 */
export async function reconstruirIndice() {
  if (!meili.meiliConfigurado()) return { ok: false as const, erro: "Meilisearch não configurado (MEILISEARCH_URL)." };
  const atual = meili.nomeIndice();
  const novo = meili.nomeIndice("_novo");
  const inicio = Date.now();
  await meili.apagarIndice(novo).then((t) => meili.esperar(t).catch(() => {}));
  const sinonimos = await sinonimosAtuais();
  await meili.esperar(await meili.configurarIndice(sinonimos, novo));
  // o atual precisa existir para a troca
  await meili.esperar(await meili.configurarIndice(sinonimos, atual));
  const docs = await documentos();
  for (let i = 0; i < docs.length; i += LOTE) await meili.esperar(await meili.enviarDocumentos(docs.slice(i, i + LOTE), novo), 120_000);
  await meili.esperar(await meili.trocarIndices(atual, novo));
  await meili.esperar(await meili.apagarIndice(novo)).catch(() => {});
  log("info", "busca.indice_reconstruido", { produtos: docs.length, ms: Date.now() - inicio });
  return { ok: true as const, produtos: docs.length };
}

/** Só atualiza os sinônimos no índice (a cada mudança no painel). */
export async function sincronizarSinonimos() {
  if (!meili.meiliConfigurado()) return null;
  return meili.configurarIndice(await sinonimosAtuais());
}

/** Ao subir o servidor: configura o índice e, se estiver vazio com produtos ativos no banco, reconstrói. */
export async function garantirIndice() {
  if (!meili.meiliConfigurado()) return;
  try {
    await meili.esperar(await meili.configurarIndice(await sinonimosAtuais()));
    const s = await meili.saude();
    const [{ ativos }] = await db().select({ ativos: count() }).from(produto).where(eq(produto.status, "ativo"));
    if (s.ok && s.documentos === 0 && ativos > 0) await reconstruirIndice();
  } catch (e) {
    log("aviso", "busca.indice_nao_preparado", { motivo: (e as Error).message });
  }
}

/** Depois de gravar produtos no painel. Nunca derruba a gravação: se o índice falhar, só registra. */
export async function aoMudarProdutos(ids: string[]) {
  try {
    await indexarProdutos(ids);
  } catch (e) {
    log("aviso", "busca.indice_desatualizado", { produtos: ids.length, motivo: (e as Error).message });
  }
}

/** Categoria ou marca mudou (nome, árvore): reconstrói em segundo plano, sem segurar a tela. */
export function aoMudarCatalogo() {
  if (!meili.meiliConfigurado()) return;
  void reconstruirIndice().catch((e) => log("aviso", "busca.indice_desatualizado", { motivo: (e as Error).message }));
}

/* ---------------------------------------------------------------- busca da loja */

export type ResultadoBusca = { termo: string; cards: CardLoja[]; motor: "meilisearch" | "postgres" };

async function fixadosDo(termo: string) {
  const [f] = await db().select({ produtoIds: buscaFixado.produtoIds }).from(buscaFixado).where(eq(buscaFixado.termo, termo)).limit(1);
  return f?.produtoIds ?? [];
}

/**
 * Busca da loja: Meilisearch (erro de digitação, sinônimos) com os fixados do termo no topo;
 * sem ele, a busca reserva no Postgres. `registrarLog` só na página de resultados (não a cada letra).
 */
export async function buscar(q: string, o: { limite?: number; registrarLog?: boolean } = {}): Promise<ResultadoBusca> {
  const termo = normalizarTermo(q);
  const limite = o.limite ?? 60;
  if (termo.length < 2) return { termo, cards: [], motor: "postgres" };
  const fixados = await fixadosDo(termo);
  let motor: ResultadoBusca["motor"] = "postgres";
  let cards: CardLoja[];
  try {
    if (!meili.meiliConfigurado()) throw new meili.ErroMeili("não configurado");
    const r = await meili.pesquisar(q.slice(0, 100), { limite });
    cards = await cardsPorIds(aplicarFixados(r.ids, fixados));
    motor = "meilisearch";
  } catch (e) {
    if (meili.meiliConfigurado()) log("aviso", "busca.reserva_postgres", { motivo: (e as Error).message });
    const achados = await buscarNaLoja(q, limite);
    const extras = fixados.length ? await cardsPorIds(fixados) : [];
    const ordem = aplicarFixados(
      achados.map((c) => c.id),
      extras.map((c) => c.id),
    );
    const todos = new Map([...achados, ...extras].map((c) => [c.id, c]));
    cards = ordem.map((id) => todos.get(id)!).filter(Boolean);
  }
  cards = cards.slice(0, limite + fixados.length);
  if (o.registrarLog) await db().insert(buscaLog).values({ termo, resultados: cards.length }).catch(() => {});
  return { termo, cards, motor };
}

/* ---------------------------------------------------------------- sinônimos */

export const SinonimoEntrada = z.object({
  id: z.string().uuid().optional(),
  termo: z.string().max(100),
  equivalentes: z.union([z.string().max(1000), z.array(z.string().max(100)).max(20)]),
});

export async function listarSinonimos() {
  const lista = await db().select().from(buscaSinonimo).orderBy(asc(buscaSinonimo.termo));
  // quantos produtos o termo acha (avisa sinônimo que não resolve nada)
  const ok = meili.meiliConfigurado();
  const totais = await Promise.all(lista.map((s) => (ok ? meili.pesquisar(s.termo, { limite: 0 }).then((r) => r.total).catch(() => null) : Promise.resolve(null))));
  return lista.map((s, i) => ({ id: s.id, termo: s.termo, equivalentes: s.equivalentes, produtos: totais[i] }));
}

type Resultado = { ok: true; id: string; aviso?: string } | { ok: false; erro: string };

async function depoisDosSinonimos(): Promise<string | undefined> {
  try {
    await sincronizarSinonimos();
  } catch (e) {
    log("aviso", "busca.sinonimos_nao_enviados", { motivo: (e as Error).message });
    return "Gravado. A busca recebe a mudança quando o Meilisearch voltar (Reconstruir índice).";
  }
}

export async function salvarSinonimo(bruto: unknown, u: Quem, ctx: Contexto): Promise<Resultado> {
  const e = SinonimoEntrada.safeParse(bruto);
  if (!e.success) return { ok: false, erro: "Dados inválidos." };
  const termo = normalizarTermo(e.data.termo);
  if (termo.length < 2) return { ok: false, erro: "Termo com pelo menos 2 letras." };
  const equivalentes = lerEquivalentes(e.data.equivalentes, termo);
  if (!equivalentes.length) return { ok: false, erro: "Informe pelo menos uma palavra equivalente." };
  const [outro] = await db().select({ id: buscaSinonimo.id }).from(buscaSinonimo).where(eq(buscaSinonimo.termo, termo)).limit(1);
  if (outro && outro.id !== e.data.id) return { ok: false, erro: `Já existe o sinônimo "${termo}". Edite o que já existe.` };
  let id = e.data.id;
  if (id) {
    const [antes] = await db().select().from(buscaSinonimo).where(eq(buscaSinonimo.id, id)).limit(1);
    if (!antes) return { ok: false, erro: "Sinônimo não encontrado." };
    await db().update(buscaSinonimo).set({ termo, equivalentes, atualizadoEm: new Date() }).where(eq(buscaSinonimo.id, id));
    await auditar(u, ctx, "busca.sinonimo", `Alterou o sinônimo "${termo}": ${antes.equivalentes.join(", ")} → ${equivalentes.join(", ")}`, termo);
  } else {
    [{ id }] = await db().insert(buscaSinonimo).values({ termo, equivalentes }).returning({ id: buscaSinonimo.id });
    await auditar(u, ctx, "busca.sinonimo", `Criou o sinônimo "${termo}" = ${equivalentes.join(", ")}`, termo);
  }
  return { ok: true, id: id!, aviso: await depoisDosSinonimos() };
}

export async function excluirSinonimo(id: string, u: Quem, ctx: Contexto): Promise<Resultado> {
  const [s] = await db().delete(buscaSinonimo).where(eq(buscaSinonimo.id, id)).returning();
  if (!s) return { ok: false, erro: "Sinônimo não encontrado." };
  await auditar(u, ctx, "busca.sinonimo", `Removeu o sinônimo "${s.termo}" (${s.equivalentes.join(", ")})`, s.termo);
  return { ok: true, id, aviso: await depoisDosSinonimos() };
}

/* ---------------------------------------------------------------- produtos fixados por termo */

export const FixadoEntrada = z.object({
  id: z.string().uuid().optional(),
  termo: z.string().max(100),
  produtoIds: z.array(z.string().uuid()).max(12, "Até 12 produtos fixados por termo."),
});

export async function listarFixados() {
  const lista = await db().select().from(buscaFixado).orderBy(asc(buscaFixado.termo));
  const ids = [...new Set(lista.flatMap((f) => f.produtoIds))];
  const ps = ids.length ? await db().select({ id: produto.id, nome: produto.nome, status: produto.status, codigo: produto.codigo }).from(produto).where(inArray(produto.id, ids)) : [];
  const porId = new Map(ps.map((p) => [p.id, p]));
  return lista.map((f) => ({
    id: f.id,
    termo: f.termo,
    // produto apagado some da lista; inativo aparece marcado (a loja não mostra)
    produtos: f.produtoIds.flatMap((pid) => {
      const p = porId.get(pid);
      return p ? [{ id: p.id, nome: p.nome, codigo: p.codigo, ativo: p.status === "ativo" }] : [];
    }),
  }));
}

export async function salvarFixado(bruto: unknown, u: Quem, ctx: Contexto): Promise<Resultado> {
  const e = FixadoEntrada.safeParse(bruto);
  if (!e.success) return { ok: false, erro: e.error.issues[0]?.message ?? "Dados inválidos." };
  const termo = normalizarTermo(e.data.termo);
  if (termo.length < 2) return { ok: false, erro: "Termo com pelo menos 2 letras." };
  const produtoIds = [...new Set(e.data.produtoIds)];
  const [outro] = await db().select({ id: buscaFixado.id }).from(buscaFixado).where(eq(buscaFixado.termo, termo)).limit(1);
  if (outro && outro.id !== e.data.id) return { ok: false, erro: `O termo "${termo}" já tem produtos fixados. Edite o que já existe.` };
  const nomes = produtoIds.length ? (await db().select({ id: produto.id, nome: produto.nome }).from(produto).where(inArray(produto.id, produtoIds))) : [];
  if (nomes.length !== produtoIds.length) return { ok: false, erro: "Algum produto escolhido não existe mais." };
  const texto = produtoIds.map((id) => nomes.find((n) => n.id === id)!.nome).join(", ") || "nenhum";
  let id = e.data.id;
  if (id) {
    const [r] = await db().update(buscaFixado).set({ termo, produtoIds, atualizadoEm: new Date() }).where(eq(buscaFixado.id, id)).returning({ id: buscaFixado.id });
    if (!r) return { ok: false, erro: "Termo não encontrado." };
  } else {
    [{ id }] = await db().insert(buscaFixado).values({ termo, produtoIds }).returning({ id: buscaFixado.id });
  }
  await auditar(u, ctx, "busca.fixado", `Fixou para "${termo}": ${texto}`, termo, { produtoIds });
  return { ok: true, id: id! };
}

export async function excluirFixado(id: string, u: Quem, ctx: Contexto): Promise<Resultado> {
  const [f] = await db().delete(buscaFixado).where(eq(buscaFixado.id, id)).returning();
  if (!f) return { ok: false, erro: "Termo não encontrado." };
  await auditar(u, ctx, "busca.fixado", `Tirou os produtos fixados de "${f.termo}"`, f.termo);
  return { ok: true, id };
}

/* ---------------------------------------------------------------- log de pesquisas */

const diasAtras = (d: number) => new Date(Date.now() - d * 864e5);

export async function resumoBusca() {
  const desde30 = diasAtras(30);
  const [[t], semResultado, maisBuscados, indice] = await Promise.all([
    db()
      .select({ buscas: count(), vazias: sql<number>`count(*) filter (where ${buscaLog.resultados} = 0)::int` })
      .from(buscaLog)
      .where(gte(buscaLog.quando, desde30)),
    db()
      .select({ termo: buscaLog.termo, vezes: count() })
      .from(buscaLog)
      .where(and(gte(buscaLog.quando, diasAtras(7)), eq(buscaLog.resultados, 0)))
      .groupBy(buscaLog.termo)
      .orderBy(desc(count()), asc(buscaLog.termo))
      .limit(15),
    db()
      .select({ termo: buscaLog.termo, vezes: count(), resultados: sql<number>`max(${buscaLog.resultados})::int` })
      .from(buscaLog)
      .where(gte(buscaLog.quando, diasAtras(7)))
      .groupBy(buscaLog.termo)
      .orderBy(desc(count()), asc(buscaLog.termo))
      .limit(10),
    meili.saude(),
  ]);
  return { buscas30d: t.buscas, semResultado30d: t.vazias, semResultado, maisBuscados, indice: { ...indice, configurado: meili.meiliConfigurado() } };
}

/** Apaga o log com mais de 1 ano (o resumo usa 30 dias). Chamado pelo worker quando ele existir. */
// TODO(confirmar): por quanto tempo guardar o log de pesquisas (1 ano por ora); o worker chama isto quando existir
export async function limparLogAntigo() {
  await db().delete(buscaLog).where(sql`${buscaLog.quando} < ${diasAtras(365).toISOString()}::timestamptz`);
}
