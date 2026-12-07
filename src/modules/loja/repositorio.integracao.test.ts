import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import { entradaDoProduto, obterProduto, salvarCategoria, salvarMarca, salvarProduto } from "@/modules/catalogo/repositorio";
import { aplicarPromocao, salvarRegra } from "@/modules/precos/repositorio";
import { criarUsuario, db } from "@/test/apoio";
import { buscarNaLoja, categoriaDaLoja, enderecosDoMapa, produtoDaLoja, relacionados, vitrinesDaLoja } from "./repositorio";

const ctx = { ip: "10.0.0.14" };
let n = 0;
const unico = () => `${Date.now().toString(36)}l${++n}`;
const hoje = (soma = 0) => new Date(Date.now() + soma * 864e5).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

async function editor(): Promise<UsuarioSessao> {
  const u = await criarUsuario({ perfil: "Cadastro/catálogo" });
  return { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, permissoes: ["catalogo"], deveTrocarSenha: false, sessaoId: "00000000-0000-0000-0000-000000000000" };
}

async function novaCategoria(u: UsuarioSessao, nome: string, paiId: string | null = null, ativo = true) {
  const r = await salvarCategoria({ nome, slug: "", paiId, ativo, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" }, u, ctx);
  if (!r.ok) throw new Error(r.erro);
  const [c] = await db().select().from(schema.categoria).where(eq(schema.categoria.id, r.id));
  return c;
}

type Var = { tamanho?: string; cor?: string; corHex?: string; aro?: string; estoque?: number; ativo?: boolean };
async function novoProduto(
  u: UsuarioSessao,
  o: { nome?: string; preco?: number; precoDe?: number | null; categoriaId?: string; marcaId?: string | null; limite?: number | null; sobConsulta?: boolean; status?: string; tags?: string[]; variacoes?: Var[]; ficha?: { nome: string; valor: string }[] },
) {
  const k = unico();
  const r = await salvarProduto(
    {
      nome: o.nome ?? `Bike Loja ${k}`, slug: "", codigo: `L${k}`.toUpperCase(), ean: "", marcaId: o.marcaId ?? null, status: "rascunho", descricaoCurta: "Resumo", descricao: "Descrição longa", ficha: o.ficha ?? [],
      garantia: "1 ano", disponibilidade: "Pronta entrega", tabelaTamanhos: null, precoCentavos: o.preco ?? 100_000, precoDeCentavos: o.precoDe ?? null, sobConsulta: o.sobConsulta ?? false, limiteParcelas: o.limite ?? null,
      pesoGramas: null, alturaCm: null, larguraCm: null, comprimentoCm: null, manuseioDias: 1, seoTitulo: "", seoDescricao: "", videoUrl: "", selos: [], tags: o.tags ?? [], seminova: null,
      categorias: o.categoriaId ? [{ id: o.categoriaId, principal: true }] : [],
      variacoes: (o.variacoes ?? [{ tamanho: "M", estoque: 2 }]).map((v, i) => ({ sku: `sku-${k}-${i}`, ean: "", tamanho: v.tamanho ?? "", cor: v.cor ?? "", corHex: v.corHex ?? "", aro: v.aro ?? "", estoque: v.estoque ?? 1, ativo: v.ativo ?? true })),
    },
    u,
    ctx,
  );
  if (!r.ok) throw new Error(JSON.stringify(r.erros));
  // publica direto (as regras de publicação têm teste próprio no catálogo)
  await db().update(schema.produto).set({ status: o.status ?? "ativo" }).where(eq(schema.produto.id, r.id));
  const [p] = await db().select().from(schema.produto).where(eq(schema.produto.id, r.id));
  return p;
}

const produtoOk = async (slug: string) => {
  const r = await produtoDaLoja(slug);
  if (r?.tipo !== "produto") throw new Error(`esperava produto em ${slug}, veio ${JSON.stringify(r)}`);
  return r.p;
};

describe("produto na loja", () => {
  it("mostra só produto ativo; rascunho e inativo dão 404", async () => {
    const u = await editor();
    const ativo = await novoProduto(u, {});
    const rascunho = await novoProduto(u, { status: "rascunho" });
    const inativo = await novoProduto(u, { status: "inativo" });
    expect((await produtoOk(ativo.slug)).nome).toBe(ativo.nome);
    expect(await produtoDaLoja(rascunho.slug)).toBeNull();
    expect(await produtoDaLoja(inativo.slug)).toBeNull();
    expect(await produtoDaLoja("nao-existe-" + unico())).toBeNull();
  });

  it("endereço antigo aponta para o novo (a página responde 308); produto inativo, não", async () => {
    const u = await editor();
    const p = await novoProduto(u, {});
    const antigo = p.slug;
    const novoSlug = `${antigo}-novo`;
    const r = await salvarProduto({ ...entradaDoProduto((await obterProduto(p.id))!), slug: novoSlug, status: "rascunho" }, u, ctx);
    expect(r.ok).toBe(true);
    await db().update(schema.produto).set({ status: "ativo" }).where(eq(schema.produto.id, p.id));
    expect(await produtoDaLoja(antigo)).toEqual({ tipo: "mudou", slug: novoSlug });
    await db().update(schema.produto).set({ status: "inativo" }).where(eq(schema.produto.id, p.id));
    expect(await produtoDaLoja(antigo)).toBeNull();
  });

  it("estoque disponível desconta o reservado; variação inativa não aparece; cores e aros saem das variações", async () => {
    const u = await editor();
    const p = await novoProduto(u, {
      variacoes: [
        { tamanho: "17", cor: "Preto", estoque: 3, aro: "29" },
        { tamanho: "19", cor: "Preto", estoque: 1, aro: "29" },
        { tamanho: "17", cor: "Vermelho", estoque: 0, aro: "29" },
        { tamanho: "21", cor: "Azul", estoque: 5, ativo: false },
      ],
    });
    const [v19] = await db().select().from(schema.variacao).where(eq(schema.variacao.sku, `SKU-${p.codigo.slice(1).toLowerCase()}-1`.toUpperCase()));
    expect(v19).toBeDefined();
    await db().update(schema.variacao).set({ reservado: 1 }).where(eq(schema.variacao.id, v19.id));
    const l = await produtoOk(p.slug);
    expect(l.variacoes.map((v) => [v.tamanho, v.cor, v.disponivel])).toEqual([
      ["17", "Preto", 3],
      ["19", "Preto", 0],
      ["17", "Vermelho", 0],
    ]);
    expect(l.disponivel).toBe(3);
    expect(l.cores.map((c) => c.nome)).toEqual(["Preto", "Vermelho"]);
    expect(l.tamanhos).toEqual(["17", "19"]);
    expect(l.aros).toEqual(["29"]);
  });

  it("preço vigente com promoção, parcelas pela regra da categoria e trilha da raiz até a principal", async () => {
    const u = await editor();
    const raiz = await novaCategoria(u, `Bicicletas ${unico()}`);
    const sub = await novaCategoria(u, `MTB ${unico()}`, raiz.id);
    const regra = await salvarRegra({ tipo: "categoria", alvoId: raiz.id, maxParcelas: 6, parcelaMinimaCentavos: 10_000, ativo: true }, u, ctx);
    expect(regra.ok).toBe(true);
    const p = await novoProduto(u, { preco: 200_000, precoDe: 250_000, categoriaId: sub.id });
    const antes = await produtoOk(p.slug);
    expect(antes).toMatchObject({ preco: 200_000, precoDe: 250_000, emPromocao: false, parcelas: { maxParcelas: 6, parcelaMinimaCentavos: 10_000 }, tipo: sub.nome, categoriaSlug: sub.slug });
    expect(antes.trilha.map((c) => c.slug)).toEqual([raiz.slug, sub.slug]);
    expect(antes.selos).not.toContain("Promoção");

    const promo = await aplicarPromocao(
      { nome: `Promo ${unico()}`, filtro: { modo: "produtos", ids: [p.id] }, filtroTexto: "teste", incluirSeminovas: false, desconto: { tipo: "percentual", valor: 10 }, inicio: hoje(), fim: hoje(3), excluidos: [] },
      u,
      ctx,
    );
    expect(promo.ok).toBe(true);
    const depois = await produtoOk(p.slug);
    expect(depois).toMatchObject({ preco: 180_000, precoDe: 200_000, emPromocao: true });
    expect(depois.selos[0]).toBe("Promoção");
    expect(depois.promocaoFim).not.toBeNull();
  });

  it("produto sob consulta e limite do próprio produto", async () => {
    const u = await editor();
    const p = await novoProduto(u, { sobConsulta: true, preco: 0, limite: 3 });
    expect(await produtoOk(p.slug)).toMatchObject({ sobConsulta: true, parcelas: { maxParcelas: 3 } });
  });

  it("relacionados: mesma categoria, sem o próprio, com estoque primeiro", async () => {
    const u = await editor();
    const c = await novaCategoria(u, `Rel ${unico()}`);
    const base = await novoProduto(u, { categoriaId: c.id });
    const semEstoque = await novoProduto(u, { categoriaId: c.id, variacoes: [{ tamanho: "M", estoque: 0 }] });
    const comEstoque = await novoProduto(u, { categoriaId: c.id });
    await novoProduto(u, {}); // outra categoria
    const r = await relacionados(await produtoOk(base.slug));
    expect(r.map((x) => x.id)).toEqual([comEstoque.id, semEstoque.id]);
  });
});

describe("categoria na loja", () => {
  it("lista os produtos da categoria e das de baixo; atalhos são as filhas (ou as irmãs)", async () => {
    const u = await editor();
    const raiz = await novaCategoria(u, `Raiz ${unico()}`);
    const a = await novaCategoria(u, `Filha A ${unico()}`, raiz.id);
    const b = await novaCategoria(u, `Filha B ${unico()}`, raiz.id);
    const pa = await novoProduto(u, { categoriaId: a.id });
    const pb = await novoProduto(u, { categoriaId: b.id });
    await novoProduto(u, { categoriaId: b.id, status: "rascunho" });

    const r = await categoriaDaLoja(raiz.slug);
    if (r?.tipo !== "categoria") throw new Error("esperava categoria");
    expect(r.produtos.map((p) => p.id).sort()).toEqual([pa.id, pb.id].sort());
    expect(r.atalhos.map((c) => c.id)).toEqual([a.id, b.id]);

    const so = await categoriaDaLoja(a.slug);
    if (so?.tipo !== "categoria") throw new Error("esperava categoria");
    expect(so.produtos.map((p) => p.id)).toEqual([pa.id]);
    expect(so.trilha.map((c) => c.id)).toEqual([raiz.id, a.id]);
    expect(so.atalhos.map((c) => c.id)).toEqual([a.id, b.id]); // sem filhas: as irmãs
  });

  it("categoria inativa (ou dentro de uma inativa) dá 404; endereço antigo aponta para o novo", async () => {
    const u = await editor();
    const pai = await novaCategoria(u, `Pai ${unico()}`, null, false);
    const filha = await novaCategoria(u, `Filha ${unico()}`, pai.id);
    expect(await categoriaDaLoja(pai.slug)).toBeNull();
    expect(await categoriaDaLoja(filha.slug)).toBeNull();

    const c = await novaCategoria(u, `Muda ${unico()}`);
    const novo = `${c.slug}-nova`;
    const r = await salvarCategoria({ id: c.id, nome: c.nome, slug: novo, paiId: null, ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" }, u, ctx);
    expect(r.ok).toBe(true);
    expect(await categoriaDaLoja(c.slug)).toEqual({ tipo: "mudou", slug: novo });
  });
});

describe("busca, vitrines e mapa do site", () => {
  it("busca sem acento, por marca, código e etiqueta; todos os termos precisam bater", async () => {
    const u = await editor();
    const k = unico();
    const m = await salvarMarca({ nome: `Marçà ${k}`, ativo: true }, u, ctx);
    if (!m.ok) throw new Error(m.erro);
    const p = await novoProduto(u, { nome: `Bicicleta Elétrica Urbana ${k}`, marcaId: m.id, tags: [`etq${k}`] });
    await novoProduto(u, { nome: `Bicicleta Elétrica ${k} rascunho`, status: "rascunho" });
    expect((await buscarNaLoja(`eletrica ${k}`)).map((x) => x.id)).toEqual([p.id]);
    expect((await buscarNaLoja(`ELÉTRICA urbana ${k}`)).map((x) => x.id)).toEqual([p.id]);
    expect((await buscarNaLoja(`marca ${k}`)).map((x) => x.id)).toEqual([p.id]);
    expect((await buscarNaLoja(p.codigo.toLowerCase())).map((x) => x.id)).toEqual([p.id]);
    expect((await buscarNaLoja(`etq${k}`)).map((x) => x.id)).toEqual([p.id]);
    expect(await buscarNaLoja(`eletrica ${k} speed`)).toEqual([]);
    expect(await buscarNaLoja("%")).toEqual([]);
  });

  it("busca reserva acha pela categoria de cima (\"bicicleta\" acha a MTB)", async () => {
    const u = await editor();
    const k = unico();
    const pai = await novaCategoria(u, `Ciclomotorzinhos ${k}`);
    const filha = await novaCategoria(u, `Trilheiras ${k}`, pai.id);
    const p = await novoProduto(u, { categoriaId: filha.id });
    expect((await buscarNaLoja(`ciclomotorzinhos ${k}`)).map((x) => x.id)).toEqual([p.id]);
  });

  it("vitrine de promoção traz o produto com preço de/por e estoque", async () => {
    const u = await editor();
    const p = await novoProduto(u, { preco: 90_000, precoDe: 120_000 });
    const v = await vitrinesDaLoja(["promocao"]);
    expect(v.promocao?.map((x) => x.id)).toContain(p.id);
    expect(v.promocao?.every((x) => x.precoDe && x.precoDe > x.preco && x.disponivel > 0)).toBe(true);
    expect(v.promocao!.length).toBeLessThanOrEqual(8);
  });

  it("mapa do site: produtos ativos e categorias visíveis", async () => {
    const u = await editor();
    const c = await novaCategoria(u, `Mapa ${unico()}`);
    const off = await novaCategoria(u, `Mapa off ${unico()}`, null, false);
    const p = await novoProduto(u, { categoriaId: c.id });
    const r = await novoProduto(u, { status: "rascunho" });
    const mapa = await enderecosDoMapa();
    expect(mapa.categorias).toContain(c.slug);
    expect(mapa.categorias).not.toContain(off.slug);
    expect(mapa.produtos.map((x) => x.slug)).toContain(p.slug);
    expect(mapa.produtos.map((x) => x.slug)).not.toContain(r.slug);
  });
});
