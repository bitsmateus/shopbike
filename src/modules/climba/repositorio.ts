/*
 * Endereços da Climba no banco (Passo 28): importação do sitemap, resolução na hora da visita,
 * painel de cobertura e destino manual (auditado). A regra fica em regras.ts.
 */
import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { gunzipSync, strFromU8 } from "fflate";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { paginaNoAr } from "@/modules/vitrine";
import { sitePublicado } from "@/modules/vitrine/armazenamento";
import {
  comQuery,
  destinoValido,
  lerCaminhoClimba,
  lerPaginaClimba,
  lerSitemap,
  normalizarCaminho,
  resolverEndereco,
  type EnderecoLido,
  type Indices,
  type Resolucao,
  type Situacao,
  type TipoEndereco,
} from "./regras";

const { enderecoClimba, produto, slugAntigoProduto, categoria, slugAntigoCategoria, marca } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

/* ------------------------------------------------------------------ índices (cache de 60 s) */

let cacheIndices: { quando: number; idx: Indices } | null = null;
const VALIDADE_INDICES_MS = 60_000;

export function limparCacheEnderecos() {
  cacheIndices = null;
}

async function montarIndices(): Promise<Indices> {
  const [prods, antigosP, cats, antigosC, marcas, site] = await Promise.all([
    db().select({ id: produto.id, slug: produto.slug }).from(produto).where(eq(produto.status, "ativo")),
    db().select({ antigo: slugAntigoProduto.slug, slug: produto.slug }).from(slugAntigoProduto).innerJoin(produto, eq(produto.id, slugAntigoProduto.produtoId)).where(eq(produto.status, "ativo")),
    db().select({ id: categoria.id, slug: categoria.slug }).from(categoria).where(eq(categoria.ativo, true)),
    db().select({ antigo: slugAntigoCategoria.slug, slug: categoria.slug }).from(slugAntigoCategoria).innerJoin(categoria, eq(categoria.id, slugAntigoCategoria.categoriaId)).where(eq(categoria.ativo, true)),
    // só marcas com produto no ar (a busca pela marca tem resultado)
    db()
      .selectDistinct({ slug: marca.slug, nome: marca.nome })
      .from(marca)
      .innerJoin(produto, and(eq(produto.marcaId, marca.id), eq(produto.status, "ativo"))),
    sitePublicado().catch(() => null),
  ]);
  const agora = new Date();
  return {
    produtoPorId: new Map(prods.map((p) => [p.id, p.slug])),
    produtoPorSlug: new Map([...antigosP.map((a) => [a.antigo, a.slug] as const), ...prods.map((p) => [p.slug, p.slug] as const)]),
    categoriaPorId: new Map(cats.map((c) => [c.id, c.slug])),
    categoriaPorSlug: new Map([...antigosC.map((a) => [a.antigo, a.slug] as const), ...cats.map((c) => [c.slug, c.slug] as const)]),
    marcaPorSlug: new Map(marcas.map((m) => [m.slug, m.nome])),
    paginas: new Set(
      site
        ? Object.entries(site.paginas)
            .filter(([k, p]) => k !== "inicial" && p.slug !== "/" && paginaNoAr(p, agora))
            .map(([, p]) => p.slug.replace(/^\/+/, "").toLowerCase())
        : [],
    ),
  };
}

async function indices() {
  if (cacheIndices && Date.now() - cacheIndices.quando < VALIDADE_INDICES_MS) return cacheIndices.idx;
  const idx = await montarIndices();
  cacheIndices = { quando: Date.now(), idx };
  return idx;
}

const lido = (r: { tipo: string; caminho: string; climbaId: number | null }): EnderecoLido =>
  lerCaminhoClimba(r.caminho) ?? lerPaginaClimba(r.caminho) ?? { tipo: r.tipo as TipoEndereco, slugs: [], climbaId: r.climbaId ?? undefined };

function contarAcesso(caminho: string) {
  db()
    .update(enderecoClimba)
    .set({ acessos: sql`${enderecoClimba.acessos} + 1`, ultimoAcesso: new Date() })
    .where(eq(enderecoClimba.caminho, caminho))
    .catch(() => {});
}

/* ------------------------------------------------------------------ visita */

/** Para onde vai uma visita num endereço da Climba (produto, categoria, marca, busca). */
export async function redirecionar(caminhoBruto: string, query: URLSearchParams): Promise<Resolucao | null> {
  const e = lerCaminhoClimba(caminhoBruto, query);
  if (!e) return null;
  const caminho = normalizarCaminho(caminhoBruto);
  const [v] = await db()
    .select({ destinoManual: enderecoClimba.destinoManual, produtoId: enderecoClimba.produtoId, categoriaId: enderecoClimba.categoriaId })
    .from(enderecoClimba)
    .where(eq(enderecoClimba.caminho, caminho))
    .limit(1);
  if (v) contarAcesso(caminho);
  const r = resolverEndereco(e, v ?? {}, await indices());
  return r.destino ? { ...r, destino: comQuery(r.destino, query) } : r;
}

/** Página de um segmento sem página no editor (/contato, /pages/seguro): destino manual, se houver. */
export async function destinoDePaginaClimba(slug: string): Promise<string | null> {
  const c = normalizarCaminho(slug);
  const linhas = await db()
    .select({ caminho: enderecoClimba.caminho, destino: enderecoClimba.destinoManual })
    .from(enderecoClimba)
    .where(inArray(enderecoClimba.caminho, [c, `/pages${c}`]));
  const l = linhas.find((x) => x.destino);
  if (!l) return null;
  contarAcesso(l.caminho);
  return l.destino;
}

/* ------------------------------------------------------------------ importação */

export type ResultadoImportacao = { lidos: number; novos: number; ignorados: number };

/** Grava os endereços do sitemap. Os que já existem ficam como estão (vínculo e destino manual). */
export async function importarSitemap(xml: string, u: UsuarioSessao | null, ctx: Contexto = {}): Promise<ResultadoImportacao> {
  const caminhos = lerSitemap(xml);
  const linhas = caminhos.flatMap((c) => {
    const e = lerCaminhoClimba(c) ?? lerPaginaClimba(c);
    return e ? [{ caminho: c, tipo: e.tipo, climbaId: e.climbaId ?? null, origem: "sitemap" as const }] : [];
  });
  let novos = 0;
  for (let i = 0; i < linhas.length; i += 500) {
    const r = await db().insert(enderecoClimba).values(linhas.slice(i, i + 500)).onConflictDoNothing().returning({ c: enderecoClimba.caminho });
    novos += r.length;
  }
  const res = { lidos: caminhos.length, novos, ignorados: caminhos.length - linhas.length };
  await registrar({ categoria: "acao", acao: "climba.sitemap_importado", descricao: `Importou o sitemap da Climba: ${res.lidos} endereços, ${res.novos} novos`, usuario: u, ip: ctx.ip, detalhe: res });
  limparCacheEnderecos();
  return res;
}

// só estes domínios (o painel não vira um "baixador" de qualquer endereço)
const DOMINIOS_SITEMAP = ["www.shopbike.com.br", "shopbike.com.br", "feeds.climbacommerce.com.br"];
const LIMITE_SITEMAP = 30 * 1024 * 1024;

async function baixar(url: string): Promise<string> {
  const u = new URL(url);
  if (u.protocol !== "https:" || !DOMINIOS_SITEMAP.includes(u.hostname)) throw new Error(`Endereço fora da lista permitida: ${u.hostname}`);
  const r = await fetch(u, { signal: AbortSignal.timeout(30_000), redirect: "error", headers: { "User-Agent": "ShopBike-migracao/1.0" } });
  if (!r.ok) throw new Error(`O sitemap respondeu ${r.status}`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.length > LIMITE_SITEMAP) throw new Error("Sitemap grande demais");
  return textoDoSitemap(bytes);
}

/** XML puro ou .gz (o sitemap da Climba vem comprimido). */
export function textoDoSitemap(bytes: Uint8Array) {
  const gz = bytes[0] === 0x1f && bytes[1] === 0x8b;
  const dados = gz ? gunzipSync(bytes) : bytes;
  if (dados.length > LIMITE_SITEMAP * 4) throw new Error("Sitemap grande demais");
  return strFromU8(dados);
}

/** Baixa o sitemap da loja antiga, seguindo o índice (sitemapindex) se houver. */
export async function baixarSitemapClimba(url = process.env.CLIMBA_SITEMAP_URL || "https://www.shopbike.com.br/sitemap.xml") {
  const xml = await baixar(url);
  if (!/<sitemapindex/i.test(xml)) return xml;
  const filhos = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]).slice(0, 20);
  const partes: string[] = [];
  for (const f of filhos) partes.push(await baixar(f));
  return partes.join("\n");
}

/**
 * Vínculos da exportação da Climba (Passo 12): id da Climba → produto ou categoria da loja nova.
 * Só preenche o vínculo; o destino manual continua vencendo.
 */
export async function vincularEnderecos(lista: { tipo: "produto" | "categoria"; climbaId: number; alvoId: string }[]) {
  let vinculados = 0;
  for (const v of lista) {
    const r = await db()
      .update(enderecoClimba)
      .set(v.tipo === "produto" ? { produtoId: v.alvoId, origem: "exportacao", atualizadoEm: new Date() } : { categoriaId: v.alvoId, origem: "exportacao", atualizadoEm: new Date() })
      .where(and(eq(enderecoClimba.tipo, v.tipo), eq(enderecoClimba.climbaId, v.climbaId)))
      .returning({ c: enderecoClimba.caminho });
    vinculados += r.length;
  }
  limparCacheEnderecos();
  return { vinculados };
}

/* ------------------------------------------------------------------ painel */

export type LinhaEndereco = {
  caminho: string;
  tipo: TipoEndereco;
  climbaId: number | null;
  destino: string | null;
  status: number;
  situacao: Situacao;
  como: string;
  manual: boolean;
  acessos: number;
  ultimoAcesso: Date | null;
};

export type FiltroEnderecos = { tipo?: string; situacao?: string; q?: string; pagina?: number };
const POR_PAGINA = 100;

export async function painelEnderecos(f: FiltroEnderecos = {}) {
  const [linhas, idx] = await Promise.all([db().select().from(enderecoClimba).orderBy(enderecoClimba.tipo, enderecoClimba.caminho), indices()]);
  const todas: LinhaEndereco[] = linhas.map((l) => {
    const r = resolverEndereco(lido(l), l, idx);
    return { caminho: l.caminho, tipo: l.tipo as TipoEndereco, climbaId: l.climbaId, destino: r.destino, status: r.status, situacao: r.situacao, como: r.como, manual: Boolean(l.destinoManual), acessos: l.acessos, ultimoAcesso: l.ultimoAcesso };
  });
  const contagem = { total: todas.length, certo: 0, provisorio: 0, faltando: 0, acessos: 0 };
  const porTipo: Record<string, { total: number; certo: number }> = {};
  for (const l of todas) {
    contagem[l.situacao]++;
    contagem.acessos += l.acessos;
    porTipo[l.tipo] ??= { total: 0, certo: 0 };
    porTipo[l.tipo].total++;
    if (l.situacao === "certo") porTipo[l.tipo].certo++;
  }
  const q = f.q?.trim().toLowerCase();
  const filtradas = todas
    .filter((l) => (!f.tipo || l.tipo === f.tipo) && (!f.situacao || l.situacao === f.situacao) && (!q || l.caminho.includes(q) || (l.destino ?? "").toLowerCase().includes(q)))
    // os mais visitados primeiro (depois da virada, é o que importa corrigir)
    .sort((a, b) => b.acessos - a.acessos);
  const pagina = Math.max(1, f.pagina ?? 1);
  return { contagem, porTipo, total: filtradas.length, pagina, paginas: Math.max(1, Math.ceil(filtradas.length / POR_PAGINA)), linhas: filtradas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA) };
}

/** Todas as linhas resolvidas (exportação CSV e o teste da virada). */
export async function todosEnderecos() {
  const [linhas, idx] = await Promise.all([db().select().from(enderecoClimba).orderBy(enderecoClimba.tipo, enderecoClimba.caminho), indices()]);
  return linhas.map((l) => ({ caminho: l.caminho, tipo: l.tipo, ...resolverEndereco(lido(l), l, idx), acessos: l.acessos }));
}

export async function definirDestino(caminhoBruto: string, destinoBruto: string | null, u: UsuarioSessao, ctx: Contexto = {}) {
  const caminho = normalizarCaminho(caminhoBruto);
  const destino = destinoBruto?.trim() ? destinoValido(destinoBruto) : null;
  if (destinoBruto?.trim() && !destino) return { ok: false as const, erro: "O destino precisa ser um endereço desta loja, começando com / (ex.: /c/pecas)." };
  const [antes] = await db().select({ destino: enderecoClimba.destinoManual }).from(enderecoClimba).where(eq(enderecoClimba.caminho, caminho)).limit(1);
  if (!antes) return { ok: false as const, erro: "Endereço não encontrado." };
  await db().update(enderecoClimba).set({ destinoManual: destino, atualizadoEm: new Date() }).where(eq(enderecoClimba.caminho, caminho));
  await registrar({
    categoria: "acao",
    acao: "climba.destino_alterado",
    descricao: destino ? `Endereço antigo ${caminho} → ${destino}` : `Tirou o destino manual de ${caminho}`,
    usuario: u,
    alvo: caminho,
    ip: ctx.ip,
    detalhe: { antes: antes.destino, depois: destino },
  });
  limparCacheEnderecos();
  return { ok: true as const };
}
