import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import { criarUsuario, db } from "@/test/apoio";
import { problemasParaPublicar, type ProdutoEntrada } from "./regras";
import { arrumarNomes, editarEmLote, entradaDoProduto, previaNomes, historicoDoProduto, idsDoFiltro, listarProdutos, mudarStatusEmLote, obterProduto, salvarCategoria, salvarMarca, salvarProduto } from "./repositorio";

const ctx = { ip: "10.0.0.4" };
let n = 0;
const unico = () => `${Date.now().toString(36)}l${++n}`;

async function editor(): Promise<UsuarioSessao> {
  const u = await criarUsuario({ perfil: "Cadastro/catálogo" });
  return { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, permissoes: ["catalogo"], deveTrocarSenha: false, sessaoId: "00000000-0000-0000-0000-000000000000" };
}
async function categoria(u: UsuarioSessao) {
  const r = await salvarCategoria({ nome: `Lote ${unico()}`, slug: "", paiId: null, ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" }, u, ctx);
  if (!r.ok) throw new Error(r.erro);
  return r.id;
}
async function criar(u: UsuarioSessao, extra: Partial<ProdutoEntrada>) {
  const k = unico();
  const r = await salvarProduto(
    {
      nome: `Produto lote ${k}`,
      slug: "",
      codigo: `L${k}`.toUpperCase(),
      ean: "",
      marcaId: null,
      status: "rascunho",
      descricaoCurta: "Pneu aro 29",
      descricao: "",
      ficha: [],
      garantia: "",
      disponibilidade: "Pronta entrega",
      tabelaTamanhos: null,
      precoCentavos: 19_990,
      precoDeCentavos: null,
      sobConsulta: false,
      limiteParcelas: null,
      pesoGramas: null,
      alturaCm: null,
      larguraCm: null,
      comprimentoCm: null,
      manuseioDias: 1,
      seoTitulo: "",
      seoDescricao: "",
      videoUrl: "",
      selos: [],
      tags: [],
      seminova: null,
      categorias: [],
      variacoes: [{ sku: `lote-${k}`, ean: "", tamanho: "", cor: "", corHex: "", aro: "", estoque: 2, ativo: true }],
      ...extra,
    },
    u,
    ctx,
  );
  if (!r.ok) throw new Error(JSON.stringify(r.erros));
  return r.id;
}

describe("prontos para ativar e ações em lote", () => {
  it("a fila de prontos usa a mesma regra da publicação, mais estoque; ativar em lote ativa os da fila", async () => {
    const u = await editor();
    const cat = await categoria(u);
    const c = [{ id: cat, principal: true }];
    const pronto = await criar(u, { categorias: c });
    const consulta = await criar(u, { categorias: c, precoCentavos: 0, sobConsulta: true });
    const semEstoque = await criar(u, { categorias: c, variacoes: [{ sku: `se-${unico()}`, ean: "", tamanho: "", cor: "", corHex: "", aro: "", estoque: 0, ativo: true }] });
    const semDescricao = await criar(u, { categorias: c, descricaoCurta: "   " });
    const semPreco = await criar(u, { categorias: c, precoCentavos: 0 });
    const lista = await listarProdutos({ categoriaId: cat, prontos: true });
    expect(lista.itens.map((i) => i.id).sort()).toEqual([pronto, consulta].sort());

    // SQL e TypeScript concordam em quem pode publicar
    for (const id of [pronto, consulta, semEstoque, semDescricao, semPreco]) {
      const p = await obterProduto(id);
      const pode = problemasParaPublicar(entradaDoProduto(p!)).length === 0;
      expect([id, pode]).toEqual([id, [pronto, consulta, semEstoque].includes(id)]);
    }

    const ids = await idsDoFiltro({ categoriaId: cat }, 100);
    expect(ids).toHaveLength(5);
    const r = await mudarStatusEmLote(ids, "ativo", u, ctx);
    expect(r).toMatchObject({ alterados: 3, totalRecusados: 2 });
    expect(r.recusados.sort()).toEqual([(await obterProduto(semDescricao))!.nome, (await obterProduto(semPreco))!.nome].sort());
    expect((await listarProdutos({ categoriaId: cat, prontos: true })).total).toBe(0);
    expect((await historicoDoProduto(pronto))[0].descricao).toMatch(/Rascunho → Ativo \(em lote\)/);

    const p = await mudarStatusEmLote(ids, "inativo", u, ctx);
    expect(p.alterados).toBe(5);
  });

  it("categoria (trocar e adicionar), marca e peso em lote, com histórico em cada produto", async () => {
    const u = await editor();
    const velha = await categoria(u);
    const nova = await categoria(u);
    const extra = await categoria(u);
    const a = await criar(u, { categorias: [{ id: velha, principal: true }] });
    const b = await criar(u, {});
    const fora = await criar(u, { categorias: [{ id: velha, principal: true }] });
    const cats = async (id: string) => (await db().select().from(schema.produtoCategoria).where(eq(schema.produtoCategoria.produtoId, id))).map((x) => [x.categoriaId, x.principal]);

    expect(await editarEmLote([a, b], { tipo: "categoria", categoriaId: nova, modo: "trocar" }, u, ctx)).toMatchObject({ ok: true, alterados: 2 });
    expect(await cats(a)).toEqual([[nova, true]]);
    expect(await cats(b)).toEqual([[nova, true]]);
    expect(await cats(fora)).toEqual([[velha, true]]);

    await editarEmLote([a, fora], { tipo: "categoria", categoriaId: extra, modo: "adicionar" }, u, ctx);
    expect((await cats(a)).sort()).toEqual(
      [
        [extra, false],
        [nova, true],
      ].sort(),
    );
    expect((await cats(fora)).sort()).toEqual(
      [
        [extra, false],
        [velha, true],
      ].sort(),
    );
    // repetir não duplica
    await editarEmLote([a], { tipo: "categoria", categoriaId: extra, modo: "adicionar" }, u, ctx);
    expect(await cats(a)).toHaveLength(2);

    const m = await salvarMarca({ nome: `Marca lote ${unico()}`, ativo: true }, u, ctx);
    if (!m.ok) throw new Error(m.erro);
    await editarEmLote([a, b], { tipo: "marca", marcaId: m.id }, u, ctx);
    expect((await obterProduto(a))!.marcaId).toBe(m.id);
    await editarEmLote([b], { tipo: "marca", marcaId: null }, u, ctx);
    expect((await obterProduto(b))!.marcaId).toBeNull();

    await db().update(schema.produto).set({ pesoGramas: 500, pesoEstimado: true, alturaCm: 9 }).where(eq(schema.produto.id, a));
    await editarEmLote([a], { tipo: "peso", peso: { pesoGramas: 820, alturaCm: null, larguraCm: 35, comprimentoCm: 35 } }, u, ctx);
    expect(await obterProduto(a)).toMatchObject({ pesoGramas: 820, pesoEstimado: false, alturaCm: 9, larguraCm: 35, comprimentoCm: 35 });

    const hist = (await historicoDoProduto(a)).map((h) => h.descricao);
    expect(hist[0]).toMatch(/peso → 820 g, largura 35 cm, comprimento 35 cm \(em lote\)/);
    expect(hist.some((h) => /categoria → Lote .* \(em lote\)/.test(h))).toBe(true);
    expect(hist.some((h) => /marca → Marca lote/.test(h))).toBe(true);

    expect(await editarEmLote([a], { tipo: "categoria", categoriaId: "00000000-0000-0000-0000-000000000000", modo: "trocar" }, u, ctx)).toEqual({ ok: false, erro: "Categoria não encontrada." });
  });
});

describe("nomes em caixa normal", () => {
  it("prévia não muda nada; aplicar muda só os nomes em maiúsculas, sem mexer no endereço, com histórico", async () => {
    const u = await editor();
    const a = await criar(u, {});
    const b = await criar(u, {});
    const k = unico().toUpperCase();
    await db().update(schema.produto).set({ nome: `PNEU 29X2.2 KENDA ${k} PRETO` }).where(eq(schema.produto.id, a));
    const [antes] = await db().select({ slug: schema.produto.slug, nome: schema.produto.nome }).from(schema.produto).where(eq(schema.produto.id, b));

    const p = await previaNomes([a, b]);
    expect(p).toMatchObject({ total: 2, mudam: 1 });
    expect(p.exemplos[0].depois).toMatch(/^Pneu 29x2\.2 Kenda .* Preto$/);
    expect((await db().select({ nome: schema.produto.nome }).from(schema.produto).where(eq(schema.produto.id, a)))[0].nome).toBe(`PNEU 29X2.2 KENDA ${k} PRETO`);

    const [slugA] = await db().select({ slug: schema.produto.slug }).from(schema.produto).where(eq(schema.produto.id, a));
    expect(await arrumarNomes([a, b], u, ctx)).toEqual({ alterados: 1 });
    const [depoisA] = await db().select({ slug: schema.produto.slug, nome: schema.produto.nome }).from(schema.produto).where(eq(schema.produto.id, a));
    expect(depoisA).toEqual({ slug: slugA.slug, nome: p.exemplos[0].depois });
    expect((await db().select({ nome: schema.produto.nome }).from(schema.produto).where(eq(schema.produto.id, b)))[0].nome).toBe(antes.nome);
    expect((await historicoDoProduto(a)).some((h) => h.descricao.includes(`nome "PNEU 29X2.2 KENDA ${k} PRETO"`))).toBe(true);
    // de novo: nada mais em maiúsculas
    expect(await arrumarNomes([a, b], u, ctx)).toEqual({ alterados: 0 });
  });
});
