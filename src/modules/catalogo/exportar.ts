/*
 * Exportações do catálogo (Importação e exportação) e os itens dos feeds do Google e da Meta.
 * Só dados de produto: nada pessoal.
 */
import "server-only";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { reaisCsv } from "@/lib/csv";
import { catalogoParaApi, urlDaLoja } from "@/modules/loja/repositorio";
import type { ItemFeed } from "@/modules/loja/feeds";
import { urlMidia } from "@/modules/midia/regras";

const { produto, variacao, marca, categoria, produtoCategoria, produtoFoto, midia } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

const maiorLargura = (larguras: unknown, padrao: number) => {
  const ls = Array.isArray(larguras) ? (larguras as number[]).filter((n) => Number.isFinite(n)) : [];
  return ls.length ? Math.max(...ls) : padrao;
};

/** Produtos ativos à venda (sem "sob consulta"), uma linha por variação ativa. */
export async function itensDoFeed(): Promise<ItemFeed[]> {
  const base = urlDaLoja();
  const cat = await catalogoParaApi();
  if (!cat.length) return [];
  const skus = cat.flatMap((x) => x.variacoes.map((v) => v.sku));
  const eans = new Map<string, string | null>();
  for (let i = 0; i < skus.length; i += 1000) {
    const rs = await db()
      .select({ sku: variacao.sku, ean: variacao.ean })
      .from(variacao)
      .where(inArray(variacao.sku, skus.slice(i, i + 1000)));
    for (const r of rs) eans.set(r.sku, r.ean?.replace(/\D/g, "") || null);
  }
  return cat.flatMap((x) => {
    const c = x.card;
    const imagem = c.capa ? `${base}${urlMidia(c.capa.midiaId, maiorLargura(c.capa.larguras, c.capa.largura))}` : null;
    return x.variacoes.map(
      (v): ItemFeed => ({
        sku: v.sku,
        ean: eans.get(v.sku) ?? null,
        grupo: c.slug,
        titulo: c.nome,
        descricao: x.descricao.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
        link: `${base}/p/${c.slug}`,
        imagem,
        marca: c.marca,
        precoCentavos: c.preco,
        precoDeCentavos: c.precoDe,
        disponivel: v.disponivel,
        cor: v.cor,
        tamanho: v.tamanho,
        seminova: x.seminova,
        categoria: x.trilha.map((t) => t.nome).join(" > "),
      }),
    );
  });
}

/** Catálogo completo (todos os status), uma linha por variação. */
export async function planilhaCatalogo() {
  const base = urlDaLoja();
  const rs = await db()
    .select({
      codigo: produto.codigo,
      codigoErpProduto: produto.codigoErp,
      nome: produto.nome,
      slug: produto.slug,
      status: produto.status,
      marca: marca.nome,
      categoria: sql<string | null>`(select c.nome from ${produtoCategoria} pc join ${categoria} c on c.id = pc.categoria_id where pc.produto_id = "produto"."id" and pc.principal limit 1)`,
      preco: produto.precoCentavos,
      precoDe: produto.precoDeCentavos,
      sobConsulta: produto.sobConsulta,
      sku: variacao.sku,
      ean: variacao.ean,
      codigoErp: variacao.codigoErp,
      cor: variacao.cor,
      tamanho: variacao.tamanho,
      aro: variacao.aro,
      estoque: variacao.estoque,
      reservado: variacao.reservado,
      ativa: variacao.ativo,
      fotos: sql<number>`(select count(*)::int from ${produtoFoto} f where f.produto_id = "produto"."id")`,
    })
    .from(variacao)
    .innerJoin(produto, eq(produto.id, variacao.produtoId))
    .leftJoin(marca, eq(marca.id, produto.marcaId))
    .orderBy(asc(produto.nome), asc(variacao.sku));
  return [
    ["Código", "Código Bruning (produto)", "Produto", "Status", "Marca", "Categoria principal", "SKU", "EAN", "Código Bruning (variação)", "Cor", "Tamanho", "Aro", "Preço (R$)", "Preço de (R$)", "Sob consulta", "Estoque", "Reservado", "Disponível", "Variação ativa", "Fotos", "Endereço"],
    ...rs.map((r) => [
      r.codigo,
      r.codigoErpProduto ?? "",
      r.nome,
      r.status,
      r.marca ?? "",
      r.categoria ?? "",
      r.sku,
      r.ean ?? "",
      r.codigoErp ?? "",
      r.cor,
      r.tamanho,
      r.aro ?? "",
      reaisCsv(r.preco),
      reaisCsv(r.precoDe),
      r.sobConsulta ? "Sim" : "Não",
      r.estoque,
      r.reservado,
      Math.max(r.estoque - r.reservado, 0),
      r.ativa ? "Sim" : "Não",
      r.fotos,
      `${base}/p/${r.slug}`,
    ]),
  ];
}

/** Todas as fotos com o link público (maior tamanho gerado). */
export async function planilhaFotos() {
  const base = urlDaLoja();
  const rs = await db()
    .select({ codigo: produto.codigo, nome: produto.nome, ordem: produtoFoto.ordem, cor: produtoFoto.cor, alt: produtoFoto.alt, midiaId: midia.id, larguras: midia.larguras, largura: midia.largura })
    .from(produtoFoto)
    .innerJoin(produto, eq(produto.id, produtoFoto.produtoId))
    .innerJoin(midia, eq(midia.id, produtoFoto.midiaId))
    .orderBy(asc(produto.nome), asc(produtoFoto.ordem));
  return [["Código", "Produto", "Ordem", "Cor", "Texto alternativo", "Link"], ...rs.map((r) => [r.codigo, r.nome, r.ordem + 1, r.cor ?? "", r.alt ?? "", `${base}${urlMidia(r.midiaId, maiorLargura(r.larguras, r.largura))}`])];
}

/** EANs repetidos entre variações (o SKU já é único no banco). */
export async function planilhaDuplicados() {
  const rs = (await db().execute(sql`
    select v."ean", p."codigo", p."nome", v."sku" from "variacao" v join "produto" p on p."id" = v."produto_id"
    where v."ean" is not null and v."ean" <> '' and v."ean" in (select "ean" from "variacao" where "ean" is not null and "ean" <> '' group by "ean" having count(*) > 1)
    order by v."ean", p."nome"`)) as unknown as { ean: string; codigo: string; nome: string; sku: string }[];
  return [["EAN repetido", "Código", "Produto", "SKU"], ...rs.map((r) => [r.ean, r.codigo, r.nome, r.sku])];
}

/** Números da tela. */
export async function resumoCatalogo() {
  const [r] = (await db().execute(sql`
    select (select count(*) from "produto")::int as "produtos",
      (select count(*) from "produto" where "status" = 'ativo')::int as "ativos",
      (select count(*) from "variacao" where "ativo" and "estoque" - "reservado" > 0)::int as "comEstoque",
      (select count(*) from "produto_foto")::int as "fotos",
      (select count(*) from "produto" p where p."status" = 'ativo' and not exists (select 1 from "produto_foto" f where f."produto_id" = p."id"))::int as "ativosSemFoto"`)) as unknown as { produtos: number; ativos: number; comEstoque: number; fotos: number; ativosSemFoto: number }[];
  return r;
}
