/*
 * Leitura do catálogo para a loja: só produto ativo, preço vigente (promoção valendo), parcelas pela
 * regra resolvida (produto → marca → categoria → loja), fotos e estoque disponível (estoque − reservado).
 * Endereço antigo de produto ou categoria devolve o slug novo para a página responder com 308 (SEO).
 */
import "server-only";
import { cache } from "react";
import { and, asc, desc, eq, gt, inArray, or, sql, type SQL } from "drizzle-orm";
import { banco, schema } from "@/db";
import { listarRegras, obterConfig, paraRegra, promocoesValendo, redeAcimaDe12x } from "@/modules/precos/repositorio";
import { regraDoProduto } from "@/modules/precos/parcelamento";
import { precoVigente } from "@/modules/precos/promocao";
import { larguraPara, urlMidia } from "@/modules/midia";
import { STATUS_VENDIDOS } from "@/modules/pedidos/regras";
import type { FonteProdutos } from "@/modules/vitrine/tipos";
import {
  arosDoProduto,
  arteDe,
  coresDasVariacoes,
  selosDoProduto,
  SLUG_BICICLETAS,
  slugCor,
  tamanhosDasVariacoes,
  termosDaBusca,
  type CardLoja,
  type FotoLoja,
  type ProdutoLoja,
  type VitrinesLoja,
} from "./regras";

const { produto, variacao, marca, categoria, produtoCategoria, slugAntigoProduto, slugAntigoCategoria, produtoFoto, midia, promocao, promocaoItem, pedido, pedidoItem } = schema;

/* subconsulta citando a tabela de fora (ver catalogo/repositorio.ts) */
const ID_PRODUTO = sql.raw('"produto"."id"');

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

/** Endereço público da loja (links absolutos do sitemap e dos dados estruturados). */
export function urlDaLoja() {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

/* ---------------------------------------------------------------- dados de apoio (uma vez por requisição) */

export type CategoriaLoja = { id: string; nome: string; slug: string; paiId: string | null; ordem: number; ativo: boolean; noMenu: boolean; descricao: string | null; seoTitulo: string | null; seoDescricao: string | null };

const todasCategorias = cache(async (): Promise<CategoriaLoja[]> =>
  db()
    .select({
      id: categoria.id,
      nome: categoria.nome,
      slug: categoria.slug,
      paiId: categoria.paiId,
      ordem: categoria.ordem,
      ativo: categoria.ativo,
      noMenu: categoria.noMenu,
      descricao: categoria.descricao,
      seoTitulo: categoria.seoTitulo,
      seoDescricao: categoria.seoDescricao,
    })
    .from(categoria)
    .orderBy(asc(categoria.ordem), asc(categoria.nome)),
);

const contextoPrecos = cache(async () => {
  const [cfg, regras] = await Promise.all([obterConfig(), listarRegras()]);
  return { cfg, regras: regras.map(paraRegra), rede: redeAcimaDe12x() };
});

/** Da raiz até a categoria (inclusive). */
function caminho(cats: CategoriaLoja[], id: string | null): CategoriaLoja[] {
  const r: CategoriaLoja[] = [];
  let atual = id;
  while (atual && !r.some((c) => c.id === atual)) {
    const c = cats.find((x) => x.id === atual);
    if (!c) break;
    r.unshift(c);
    atual = c.paiId;
  }
  return r;
}

/** Categoria visível na loja: ela e todas as de cima ativas. */
const visivel = (cats: CategoriaLoja[], id: string) => {
  const c = caminho(cats, id);
  return c.length > 0 && c.every((x) => x.ativo);
};

/** A categoria e todas as de baixo (só as ativas). */
function subarvore(cats: CategoriaLoja[], id: string): string[] {
  const r = [id];
  for (let i = 0; i < r.length; i++) for (const c of cats) if (c.paiId === r[i] && c.ativo && !r.includes(c.id)) r.push(c.id);
  return r;
}

/* ---------------------------------------------------------------- montagem dos produtos */

const colunas = {
  id: produto.id,
  codigo: produto.codigo,
  nome: produto.nome,
  slug: produto.slug,
  marcaId: produto.marcaId,
  marca: sql<string>`coalesce(${marca.nome}, '')`,
  precoCentavos: produto.precoCentavos,
  precoDeCentavos: produto.precoDeCentavos,
  sobConsulta: produto.sobConsulta,
  limiteParcelas: produto.limiteParcelas,
  selos: produto.selos,
  ficha: produto.ficha,
  seminova: produto.seminova,
  criadoEm: produto.criadoEm,
  principalId: sql<string | null>`(select pc.categoria_id from ${produtoCategoria} pc where pc.produto_id = ${ID_PRODUTO} order by pc.principal desc limit 1)`,
};

async function linhas(onde: SQL | undefined, ordem: SQL[] = [asc(produto.nome)], limite = 500) {
  return db()
    .select(colunas)
    .from(produto)
    .leftJoin(marca, eq(marca.id, produto.marcaId))
    .where(and(eq(produto.status, "ativo"), onde))
    .orderBy(...ordem)
    .limit(limite);
}

type Linha = Awaited<ReturnType<typeof linhas>>[number];

/** Produto em alguma das categorias (a lista vem da árvore, nunca do cliente). */
const naCategoria = (ids: string[]) =>
  sql`exists (select 1 from ${produtoCategoria} pc where pc.produto_id = ${ID_PRODUTO} and pc.categoria_id in (${sql.join(
    ids.map((i) => sql`${i}::uuid`),
    sql`, `,
  )}))`;

async function variacoesDe(ids: string[]) {
  if (!ids.length) return [];
  return db()
    .select({
      produtoId: variacao.produtoId,
      sku: variacao.sku,
      tamanho: variacao.tamanho,
      cor: variacao.cor,
      corHex: variacao.corHex,
      aro: variacao.aro,
      disponivel: sql<number>`greatest(${variacao.estoque} - ${variacao.reservado}, 0)::int`,
    })
    .from(variacao)
    .where(and(inArray(variacao.produtoId, ids), eq(variacao.ativo, true)))
    .orderBy(asc(variacao.ordem), asc(variacao.sku));
}

const colunasFoto = { produtoId: produtoFoto.produtoId, midiaId: produtoFoto.midiaId, larguras: midia.larguras, largura: midia.largura, altura: midia.altura, alt: produtoFoto.alt, cor: produtoFoto.cor };

async function capasDe(ids: string[]) {
  if (!ids.length) return new Map<string, FotoLoja>();
  const fs = await db()
    .selectDistinctOn([produtoFoto.produtoId], colunasFoto)
    .from(produtoFoto)
    .innerJoin(midia, eq(midia.id, produtoFoto.midiaId))
    .where(inArray(produtoFoto.produtoId, ids))
    .orderBy(produtoFoto.produtoId, asc(produtoFoto.ordem), asc(produtoFoto.criadoEm));
  return new Map(fs.map(({ produtoId, ...f }) => [produtoId, f]));
}

async function montarCards(ls: Linha[]): Promise<CardLoja[]> {
  if (!ls.length) return [];
  const ids = ls.map((l) => l.id);
  const [cats, ctx, vs, capas, promos] = await Promise.all([todasCategorias(), contextoPrecos(), variacoesDe(ids), capasDe(ids), promocoesValendo(ids)]);
  const agora = new Date();
  return ls.map((l) => {
    const trilha = caminho(cats, l.principalId);
    const ehBike = trilha.some((c) => c.slug === SLUG_BICICLETAS);
    const doProduto = vs.filter((v) => v.produtoId === l.id);
    const preco = precoVigente({ precoCentavos: l.precoCentavos, precoDeCentavos: l.precoDeCentavos }, promos.get(l.id) ?? null, agora);
    const regra = regraDoProduto({ limiteParcelas: l.limiteParcelas, marcaId: l.marcaId, categorias: trilha.map((c) => c.id).reverse() }, ctx.regras, ctx.cfg, ctx.rede);
    return {
      id: l.id,
      slug: l.slug,
      nome: l.nome,
      marca: l.marca,
      tipo: trilha.at(-1)?.nome ?? "",
      categoriaSlug: trilha.at(-1)?.slug ?? "",
      ehBike,
      arte: arteDe(
        trilha.map((c) => c.slug),
        ehBike,
      ),
      preco: preco.precoCentavos,
      precoDe: preco.precoDeCentavos,
      emPromocao: preco.emPromocao,
      sobConsulta: l.sobConsulta,
      selos: selosDoProduto(l.selos, preco.emPromocao, !!l.seminova),
      cores: coresDasVariacoes(doProduto),
      tamanhos: tamanhosDasVariacoes(doProduto),
      aros: arosDoProduto(doProduto, l.ficha),
      capa: capas.get(l.id) ?? null,
      parcelas: { maxParcelas: regra.maxParcelas, parcelaMinimaCentavos: regra.parcelaMinimaCentavos },
      descontoPix: ctx.cfg.descontoPix,
      disponivel: doProduto.reduce((s, v) => s + v.disponivel, 0),
      criadoEm: l.criadoEm.toISOString(),
    };
  });
}

/* ---------------------------------------------------------------- produto */

export type ResultadoProduto = { tipo: "produto"; p: ProdutoLoja } | { tipo: "mudou"; slug: string } | null;

export const produtoDaLoja = cache(async (slug: string): Promise<ResultadoProduto> => {
  const [l] = await linhas(eq(produto.slug, slug), undefined, 1);
  if (!l) {
    // endereço antigo de um produto que continua ativo → 308 para o atual
    const [antigo] = await db()
      .select({ slug: produto.slug })
      .from(slugAntigoProduto)
      .innerJoin(produto, eq(produto.id, slugAntigoProduto.produtoId))
      .where(and(eq(slugAntigoProduto.slug, slug), eq(produto.status, "ativo")))
      .limit(1);
    return antigo ? { tipo: "mudou", slug: antigo.slug } : null;
  }
  const [[card], [extra], fotos, vs, cats, promos] = await Promise.all([
    montarCards([l]),
    db()
      .select({
        ean: produto.ean,
        descricaoCurta: produto.descricaoCurta,
        descricao: produto.descricao,
        garantia: produto.garantia,
        disponibilidade: produto.disponibilidade,
        tabelaTamanhos: produto.tabelaTamanhos,
        videoUrl: produto.videoUrl,
        seoTitulo: produto.seoTitulo,
        seoDescricao: produto.seoDescricao,
        atualizadoEm: produto.atualizadoEm,
      })
      .from(produto)
      .where(eq(produto.id, l.id)),
    db().select(colunasFoto).from(produtoFoto).innerJoin(midia, eq(midia.id, produtoFoto.midiaId)).where(eq(produtoFoto.produtoId, l.id)).orderBy(asc(produtoFoto.ordem), asc(produtoFoto.criadoEm)),
    variacoesDe([l.id]),
    todasCategorias(),
    promocoesValendo([l.id]),
  ]);
  const trilha = caminho(cats, l.principalId).filter((c) => c.ativo);
  return {
    tipo: "produto",
    p: {
      ...card,
      ...extra,
      codigo: l.codigo,
      ficha: l.ficha,
      seminova: l.seminova,
      fotos: fotos.map((f) => ({ midiaId: f.midiaId, larguras: f.larguras, largura: f.largura, altura: f.altura, alt: f.alt, cor: f.cor })),
      variacoes: vs.map((v) => ({ sku: v.sku, tamanho: v.tamanho, cor: v.cor, aro: v.aro ?? "", disponivel: v.disponivel })),
      trilha: trilha.map((c) => ({ nome: c.nome, slug: c.slug })),
      promocaoFim: card.emPromocao ? (promos.get(l.id)?.fim.toISOString() ?? null) : null,
      atualizadoEm: extra.atualizadoEm.toISOString(),
    },
  };
});

/** Da mesma categoria principal, sem o próprio produto; com estoque primeiro. */
export async function relacionados(p: Pick<ProdutoLoja, "id" | "categoriaSlug">, quantos = 4) {
  const cats = await todasCategorias();
  const c = cats.find((x) => x.slug === p.categoriaSlug);
  if (!c) return [];
  const ls = await linhas(
    and(sql`${produto.id} <> ${p.id}`, naCategoria([c.id])),
    [desc(produto.atualizadoEm)],
    quantos * 3,
  );
  const cards = await montarCards(ls);
  return cards.sort((a, b) => Number(b.disponivel > 0) - Number(a.disponivel > 0)).slice(0, quantos);
}

/* ---------------------------------------------------------------- categoria */

export type ResultadoCategoria =
  | { tipo: "categoria"; c: CategoriaLoja; trilha: CategoriaLoja[]; atalhos: CategoriaLoja[]; produtos: CardLoja[] }
  | { tipo: "mudou"; slug: string }
  | null;

export const categoriaDaLoja = cache(async (slug: string): Promise<ResultadoCategoria> => {
  const cats = await todasCategorias();
  const c = cats.find((x) => x.slug === slug);
  if (!c) {
    const [antigo] = await db().select({ id: slugAntigoCategoria.categoriaId }).from(slugAntigoCategoria).where(eq(slugAntigoCategoria.slug, slug)).limit(1);
    const atual = antigo && cats.find((x) => x.id === antigo.id);
    return atual && visivel(cats, atual.id) ? { tipo: "mudou", slug: atual.slug } : null;
  }
  if (!visivel(cats, c.id)) return null;
  const filhas = cats.filter((x) => x.paiId === c.id && x.ativo);
  // atalhos: as subcategorias; sem elas, as irmãs (com a própria marcada)
  const atalhos = filhas.length ? filhas : c.paiId ? cats.filter((x) => x.paiId === c.paiId && x.ativo) : [];
  const ids = subarvore(cats, c.id);
  // TODO(volume): passando de 500 produtos numa categoria, paginar e filtrar pelo Meilisearch; até lá, os 500 primeiros por nome
  const ls = await linhas(naCategoria(ids));
  return { tipo: "categoria", c, trilha: caminho(cats, c.id), atalhos, produtos: await montarCards(ls) };
});

/* ---------------------------------------------------------------- busca (Postgres até o Meilisearch, Passo 15) */

// nome, marca, código, etiquetas e as categorias do produto (com a de cima: "bicicleta" acha a MTB)
const TEXTO_BUSCA = sql`translate(lower(${produto.nome} || ' ' || coalesce(${marca.nome}, '') || ' ' || ${produto.codigo} || ' ' || ${produto.tags}::text || ' ' || coalesce((select string_agg(c.nome || ' ' || coalesce(cp.nome, ''), ' ') from ${produtoCategoria} pc join ${categoria} c on c.id = pc.categoria_id left join ${categoria} cp on cp.id = c.pai_id where pc.produto_id = ${ID_PRODUTO}), '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')`;

export async function buscarNaLoja(q: string, limite = 60) {
  const termos = termosDaBusca(q);
  if (!termos.length) return [];
  const nome = sql`translate(lower(${produto.nome}), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')`;
  const ls = await linhas(and(...termos.map((t) => sql`${TEXTO_BUSCA} like ${"%" + t + "%"}`)), [desc(sql`(${nome} like ${"%" + termos[0] + "%"})`), asc(produto.nome)], limite);
  return montarCards(ls);
}

/* ---------------------------------------------------------------- vitrines do editor visual */

/** O bloco de produtos mostra até 8 (editor: 2 a 8). */
const POR_VITRINE = 8;

async function produtosDaFonte(fonte: FonteProdutos): Promise<CardLoja[]> {
  const agora = new Date();
  if (fonte === "promocao") {
    const promoValendo = sql`exists (select 1 from ${promocaoItem} pi join ${promocao} pr on pr.id = pi.promocao_id
      where pi.produto_id = ${ID_PRODUTO} and pi.removido_em is null and pr.cancelada_em is null
      and pr.inicio <= ${agora.toISOString()}::timestamptz and pr.fim > ${agora.toISOString()}::timestamptz and pi.preco_promocional_centavos < ${produto.precoCentavos})`;
    const ls = await linhas(and(eq(produto.sobConsulta, false), or(promoValendo, gt(produto.precoDeCentavos, produto.precoCentavos))), [desc(produto.atualizadoEm)], POR_VITRINE * 2);
    return (await montarCards(ls)).filter((c) => c.precoDe && c.disponivel > 0).slice(0, POR_VITRINE);
  }
  if (fonte === "mais-vendidos") {
    // unidades vendidas (pedidos pagos) nos últimos 30 dias; sem vendas ainda, os atualizados por último completam
    const vendidos = sql`(select coalesce(sum(pi.qtd), 0) from ${pedidoItem} pi join ${pedido} pe on pe.id = pi.pedido_id
      where pi.produto_id = ${ID_PRODUTO} and pe.status in (${sql.join(
        STATUS_VENDIDOS.map((s) => sql`${s}`),
        sql`, `,
      )}) and pe.pago_em >= now() - interval '30 days')`;
    const ls = await linhas(eq(produto.sobConsulta, false), [desc(vendidos), desc(produto.atualizadoEm)], POR_VITRINE * 2);
    return (await montarCards(ls)).filter((c) => c.disponivel > 0).slice(0, POR_VITRINE);
  }
  if (fonte === "lancamentos") {
    // os últimos que entraram na loja (decisão de 10/12/2026); sem data de ativação, o cadastro mais novo
    const ls = await linhas(eq(produto.sobConsulta, false), [sql`${produto.ativadoEm} desc nulls last`, desc(produto.criadoEm)], POR_VITRINE * 2);
    return (await montarCards(ls)).filter((c) => c.disponivel > 0).slice(0, POR_VITRINE);
  }
  const cats = await todasCategorias();
  const c = cats.find((x) => x.slug === fonte);
  if (!c || !visivel(cats, c.id)) return [];
  const ids = subarvore(cats, c.id);
  const ls = await linhas(naCategoria(ids), [desc(produto.atualizadoEm)], POR_VITRINE * 2);
  return (await montarCards(ls)).filter((x) => x.disponivel > 0).slice(0, POR_VITRINE);
}

/** Produtos de cada fonte usada nos blocos (a loja passa só as fontes da página; o editor, todas). */
export async function vitrinesDaLoja(fontes: FonteProdutos[]): Promise<VitrinesLoja> {
  const unicas = [...new Set(fontes)];
  const listas = await Promise.all(unicas.map((f) => produtosDaFonte(f)));
  return Object.fromEntries(unicas.map((f, i) => [f, listas[i]]));
}

/* ---------------------------------------------------------------- mapa do site */

export async function enderecosDoMapa() {
  const cats = await todasCategorias();
  const produtos = await db().select({ slug: produto.slug, atualizadoEm: produto.atualizadoEm }).from(produto).where(eq(produto.status, "ativo")).orderBy(asc(produto.slug));
  return { categorias: cats.filter((c) => visivel(cats, c.id)).map((c) => c.slug), produtos };
}

/* ---------------------------------------------------------------- cards por id (resultado do Meilisearch) */

/** Cards na ordem pedida; id de produto que não está mais ativo fica de fora. */
export async function cardsPorIds(ids: string[]) {
  const unicos = [...new Set(ids)].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (!unicos.length) return [];
  const cards = await montarCards(await linhas(inArray(produto.id, unicos), undefined, unicos.length));
  const pos = new Map(unicos.map((id, i) => [id, i]));
  return cards.sort((a, b) => pos.get(a.id)! - pos.get(b.id)!);
}

/**
 * Produtos para a API da IA (Passo 26): da categoria (e de baixo) e/ou dentre os ids achados pela busca.
 * Sem nenhum dos dois, os atualizados por último. Até 300; os filtros finos (preço, aro, tamanho) vêm depois.
 * Categoria inexistente ou escondida: lista vazia.
 */
export async function cardsParaApi(o: { categoriaSlug?: string; ids?: string[] }): Promise<CardLoja[]> {
  const conds: SQL[] = [];
  if (o.categoriaSlug) {
    const cats = await todasCategorias();
    const c = cats.find((x) => x.slug === o.categoriaSlug);
    if (!c || !visivel(cats, c.id)) return [];
    conds.push(naCategoria(subarvore(cats, c.id)));
  }
  if (o.ids) {
    const ids = [...new Set(o.ids)].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (!ids.length) return [];
    conds.push(inArray(produto.id, ids));
    const cards = await montarCards(await linhas(and(...conds), undefined, ids.length));
    const pos = new Map(ids.map((id, i) => [id, i]));
    return cards.sort((a, b) => pos.get(a.id)! - pos.get(b.id)!);
  }
  return montarCards(await linhas(conds.length ? and(...conds) : undefined, [desc(produto.atualizadoEm)], 300));
}

/**
 * Catálogo inteiro para o feed da IA (Passo 26): os ativos, com preço vigente, trilha, descrição e variações.
 * Uma passada só (sem consulta por produto). "Sob consulta" fica fora: não tem preço para a IA citar.
 */
export async function catalogoParaApi() {
  const ls = await linhas(eq(produto.sobConsulta, false), [asc(produto.nome)], 20_000);
  if (!ls.length) return [];
  const ids = ls.map((l) => l.id);
  const [cards, cats, vs, textos] = await Promise.all([
    montarCards(ls),
    todasCategorias(),
    variacoesDe(ids),
    db().select({ id: produto.id, descricao: produto.descricao }).from(produto).where(inArray(produto.id, ids)),
  ]);
  const porProduto = new Map<string, typeof vs>();
  for (const v of vs) porProduto.set(v.produtoId, [...(porProduto.get(v.produtoId) ?? []), v]);
  const descricao = new Map(textos.map((t) => [t.id, t.descricao]));
  const linha = new Map(ls.map((l) => [l.id, l]));
  return cards.map((c) => {
    const l = linha.get(c.id)!;
    return {
      card: c,
      seminova: !!l.seminova,
      trilha: caminho(cats, l.principalId)
        .filter((x) => x.ativo)
        .map((x) => ({ nome: x.nome, slug: x.slug })),
      descricao: descricao.get(c.id) ?? "",
      variacoes: (porProduto.get(c.id) ?? []).map((v) => ({ sku: v.sku, tamanho: v.tamanho, cor: v.cor, aro: v.aro ?? "", disponivel: v.disponivel })),
    };
  });
}

/** Categorias visíveis na loja, com a trilha ("Bicicletas > Mountain Bike"), para a IA mandar a página certa. */
export async function categoriasParaApi() {
  const cats = await todasCategorias();
  return cats
    .filter((c) => visivel(cats, c.id))
    .map((c) => ({ slug: c.slug, nome: c.nome, trilha: caminho(cats, c.id).map((x) => x.nome).join(" > ") }))
    .sort((a, b) => a.trilha.localeCompare(b.trilha, "pt-BR"));
}

/** Variação para o frete da IA: a do tamanho/cor pedidos com estoque; senão a primeira com estoque; senão a primeira. */
export async function variacaoParaFrete(slug: string, cor: string | null, tamanho: string | null) {
  const [l] = await linhas(eq(produto.slug, slug), undefined, 1);
  if (!l) return null;
  const vs = await db()
    .select({ id: variacao.id, tamanho: variacao.tamanho, cor: variacao.cor, disponivel: sql<number>`greatest(${variacao.estoque} - ${variacao.reservado}, 0)::int` })
    .from(variacao)
    .where(and(eq(variacao.produtoId, l.id), eq(variacao.ativo, true)))
    .orderBy(asc(variacao.ordem), asc(variacao.sku));
  const norm = (x: string) => x.trim().toLowerCase();
  const candidatas = vs.filter((v) => (!cor || slugCor(v.cor) === cor) && (!tamanho || norm(v.tamanho) === norm(tamanho)));
  const escolha = candidatas.find((v) => v.disponivel > 0) ?? vs.find((v) => v.disponivel > 0) ?? vs[0];
  return escolha?.id ?? null;
}

/* ---------------------------------------------------------------- carrinho e pedido (Passo 16) */

export type VariacaoParaPedido = {
  variacaoId: string;
  sku: string;
  produtoId: string;
  slug: string;
  nome: string;
  /** "Tamanho M · Preto · Aro 29" */
  variacaoTexto: string;
  imagem: string | null;
  precoCentavos: number;
  precoDeCentavos: number | null;
  sobConsulta: boolean;
  disponivel: number;
  pesoGramas: number | null;
  manuseioDias: number;
  marcaId: string | null;
  /** todas as categorias do produto e as de cima (cupom por categoria) */
  categorias: string[];
  ehBike: boolean;
  parcelas: { maxParcelas: number; parcelaMinimaCentavos: number };
};

/**
 * Variações vendáveis (produto ativo, variação ativa) com o preço do momento, para o carrinho e para o pedido.
 * As que não voltam saíram da loja e o carrinho avisa.
 */
export async function variacoesParaPedido(variacaoIds: string[]): Promise<VariacaoParaPedido[]> {
  const ids = [...new Set(variacaoIds)].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (!ids.length) return [];
  const vs = await db()
    .select({
      variacaoId: variacao.id,
      sku: variacao.sku,
      produtoId: variacao.produtoId,
      tamanho: variacao.tamanho,
      cor: variacao.cor,
      aro: variacao.aro,
      disponivel: sql<number>`greatest(${variacao.estoque} - ${variacao.reservado}, 0)::int`,
      pesoGramas: produto.pesoGramas,
      manuseioDias: produto.manuseioDias,
    })
    .from(variacao)
    .innerJoin(produto, eq(produto.id, variacao.produtoId))
    .where(and(inArray(variacao.id, ids), eq(variacao.ativo, true), eq(produto.status, "ativo")));
  if (!vs.length) return [];
  const produtoIds = [...new Set(vs.map((v) => v.produtoId))];
  const ls = await linhas(inArray(produto.id, produtoIds), undefined, produtoIds.length);
  const marcaDe = new Map(ls.map((l) => [l.id, l.marcaId]));
  const [cards, cats, vinculos] = await Promise.all([
    montarCards(ls),
    todasCategorias(),
    db().select({ produtoId: produtoCategoria.produtoId, categoriaId: produtoCategoria.categoriaId }).from(produtoCategoria).where(inArray(produtoCategoria.produtoId, produtoIds)),
  ]);
  const porId = new Map(cards.map((c) => [c.id, c]));
  const fotos = await capasDe(produtoIds);
  return vs.flatMap((v) => {
    const c = porId.get(v.produtoId);
    if (!c) return [];
    const categorias = [...new Set(vinculos.filter((x) => x.produtoId === v.produtoId).flatMap((x) => caminho(cats, x.categoriaId).map((k) => k.id)))];
    const capa = fotos.get(v.produtoId) ?? null;
    return [
      {
        variacaoId: v.variacaoId,
        sku: v.sku,
        produtoId: v.produtoId,
        slug: c.slug,
        nome: c.nome,
        variacaoTexto: [v.tamanho && `Tamanho ${v.tamanho}`, v.cor, v.aro && `Aro ${v.aro}`].filter(Boolean).join(" · "),
        imagem: capa ? urlMidia(capa.midiaId, larguraPara(capa.larguras, 160)) : null,
        precoCentavos: c.preco,
        precoDeCentavos: c.precoDe,
        sobConsulta: c.sobConsulta,
        disponivel: v.disponivel,
        pesoGramas: v.pesoGramas,
        manuseioDias: v.manuseioDias,
        marcaId: marcaDe.get(v.produtoId) ?? null,
        categorias,
        ehBike: c.ehBike,
        parcelas: c.parcelas,
      },
    ];
  });
}

/** Variação pelo SKU (o botão "comprar" e o carrinho antigo do navegador mandam o SKU). */
export async function variacaoIdsPorSku(skus: string[]) {
  const lista = [...new Set(skus)].filter((s) => typeof s === "string" && s.length > 0 && s.length <= 80).slice(0, 50);
  if (!lista.length) return new Map<string, string>();
  const rs = await db().select({ id: variacao.id, sku: variacao.sku }).from(variacao).where(inArray(variacao.sku, lista));
  return new Map(rs.map((r) => [r.sku, r.id]));
}
