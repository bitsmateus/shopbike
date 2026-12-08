import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { schema } from "@/db";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import { auditoriaDe, criarUsuario, db } from "@/test/apoio";
import { carregarCatalogoExemplo } from "./exemplo";
import type { ProdutoEntrada } from "./regras";
import {
  contagemSelosETags,
  duplicarProduto,
  entradaDoProduto,
  excluirCategoria,
  excluirMarca,
  historicoDoProduto,
  listarCategorias,
  listarMarcas,
  listarProdutos,
  moverCategoria,
  mudarStatusEmLote,
  obterProduto,
  resumoCatalogo,
  salvarCategoria,
  salvarMarca,
  salvarProduto,
} from "./repositorio";

const ctx = { ip: "10.0.0.3" };
let n = 0;
const unico = () => `${Date.now().toString(36)}${++n}`;

async function editor(): Promise<UsuarioSessao> {
  const u = await criarUsuario({ perfil: "Cadastro/catálogo" });
  return { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, permissoes: ["catalogo"], deveTrocarSenha: false, sessaoId: "00000000-0000-0000-0000-000000000000" };
}

async function novaCategoria(u: UsuarioSessao, paiId: string | null = null) {
  const nome = `Categoria ${unico()}`;
  const r = await salvarCategoria({ nome, slug: "", paiId, ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" }, u, ctx);
  if (!r.ok) throw new Error(r.erro);
  return r.id;
}

function entrada(extra: Partial<ProdutoEntrada> = {}): ProdutoEntrada {
  const k = unico();
  return {
    nome: `Bike Teste ${k}`,
    slug: "",
    codigo: `T${k}`.toUpperCase(),
    ean: "",
    marcaId: null,
    status: "rascunho",
    descricaoCurta: "MTB aro 29",
    descricao: "",
    ficha: [{ nome: "Aro", valor: "29" }, { nome: "Vazio", valor: "" }],
    garantia: "",
    disponibilidade: "Pronta entrega",
    tabelaTamanhos: null,
    precoCentavos: 449_990,
    precoDeCentavos: null,
    sobConsulta: false,
    limiteParcelas: null,
    pesoGramas: 15_000,
    alturaCm: null,
    larguraCm: null,
    comprimentoCm: null,
    manuseioDias: 1,
    seoTitulo: "",
    seoDescricao: "",
    videoUrl: "",
    selos: [],
    tags: ["Trilha Pesada"],
    seminova: null,
    categorias: [],
    variacoes: [{ sku: `sku-${k}-17`, ean: "", tamanho: "17", cor: "Preto", corHex: "#1A1917", aro: "29", estoque: 3, ativo: true }],
    ...extra,
  };
}

async function criar(u: UsuarioSessao, extra: Partial<ProdutoEntrada> = {}) {
  const r = await salvarProduto(entrada(extra), u, ctx);
  if (!r.ok) throw new Error(JSON.stringify(r.erros));
  return (await obterProduto(r.id))!;
}

// primeiro do arquivo: a carga de exemplo só roda com o catálogo vazio
describe("catálogo de exemplo", () => {
  it("carrega os 18 produtos do protótipo uma vez só, com códigos e SKUs únicos", async () => {
    // o exemplo só carrega com o catálogo vazio (outros arquivos de teste rodam antes e criam produtos)
    // pedido segura a variação (o vendido não some); cascade leva junto o que aponta para o pedido
    // (troca, link de pagamento…), que outros arquivos criam antes conforme a ordem de execução
    await db().execute(sql`truncate table ${schema.pedido} cascade`);
    await db().delete(schema.produto);
    const u = await editor();
    const r = await carregarCatalogoExemplo(u, ctx);
    expect(r).toMatchObject({ ok: true, produtos: 18 });
    const codigos = (await db().select({ c: schema.produto.codigo }).from(schema.produto)).map((x) => x.c);
    expect(new Set(codigos).size).toBe(18);
    expect((await listarProdutos({ status: "ativo" })).total).toBe(18);
    expect(await carregarCatalogoExemplo(u, ctx)).toMatchObject({ ok: false });
  });
});

describe("salvar produto", () => {
  it("cria com endereço gerado, SKU em maiúsculas, tags normalizadas, ficha limpa e auditoria", async () => {
    const u = await editor();
    const p = await criar(u);
    expect(p.slug).toBe(p.nome.toLowerCase().replace(/ /g, "-"));
    expect(p.variacoes[0].sku).toMatch(/^SKU-/);
    expect(p.variacoes[0].corHex).toBe("#1a1917");
    expect(p.tags).toEqual(["trilha-pesada"]);
    expect(p.ficha).toEqual([{ nome: "Aro", valor: "29" }]);
    expect(p.notaCadastro).toBeGreaterThanOrEqual(0);
    expect(await auditoriaDe(u.id)).toContain("produto.criado");
    expect((await historicoDoProduto(p.id))[0].descricao).toContain(p.nome);
  });

  it("devolve o erro no campo certo: dados inválidos, código e SKU repetidos", async () => {
    const u = await editor();
    const r1 = await salvarProduto({ ...entrada(), nome: "", precoDeCentavos: 1 }, u, ctx);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(Object.keys(r1.erros)).toEqual(expect.arrayContaining(["nome", "precoDeCentavos"]));

    const p = await criar(u);
    const r2 = await salvarProduto(entrada({ codigo: p.codigo }), u, ctx);
    expect(r2).toMatchObject({ ok: false, erros: { codigo: expect.any(String) } });
    const r3 = await salvarProduto(entrada({ variacoes: [{ ...entrada().variacoes[0], sku: p.variacoes[0].sku }] }), u, ctx);
    expect(r3).toMatchObject({ ok: false, erros: { variacoes: expect.any(String) } });
  });

  it("não ativa sem categoria; ativa quando tem preço, categoria, variação e descrição", async () => {
    const u = await editor();
    const p = await criar(u);
    const sem = await salvarProduto({ ...entradaDoProduto(p), status: "ativo" }, u, ctx);
    expect(sem).toMatchObject({ ok: false, erros: { status: expect.stringContaining("categoria") } });
    const cat = await novaCategoria(u);
    const com = await salvarProduto({ ...entradaDoProduto(p), status: "ativo", categorias: [{ id: cat, principal: false }] }, u, ctx);
    expect(com.ok).toBe(true);
    const depois = (await obterProduto(p.id))!;
    expect(depois.status).toBe("ativo");
    expect(depois.categorias).toEqual([{ id: cat, principal: true }]); // a única vira principal
  });

  it("mudar o endereço guarda o antigo para o 301, e outro produto não pode pegar o antigo", async () => {
    const u = await editor();
    const p = await criar(u);
    const antigo = p.slug;
    expect((await salvarProduto({ ...entradaDoProduto(p), slug: `${antigo}-novo` }, u, ctx)).ok).toBe(true);
    const [r] = await db().select().from(schema.slugAntigoProduto).where(eq(schema.slugAntigoProduto.slug, antigo));
    expect(r.produtoId).toBe(p.id);

    const outro = await salvarProduto(entrada({ slug: antigo }), u, ctx);
    expect(outro).toMatchObject({ ok: false, erros: { slug: expect.any(String) } });

    // voltar ao endereço antigo é permitido e tira o redirecionamento
    const atual = (await obterProduto(p.id))!;
    expect((await salvarProduto({ ...entradaDoProduto(atual), slug: antigo }, u, ctx)).ok).toBe(true);
    expect(await db().select().from(schema.slugAntigoProduto).where(eq(schema.slugAntigoProduto.slug, antigo))).toHaveLength(0);
  });

  it("não remove variação com estoque; remove a zerada", async () => {
    const u = await editor();
    const p = await criar(u, {
      variacoes: [
        { sku: `A-${unico()}`, ean: "", tamanho: "17", cor: "", corHex: "", aro: "", estoque: 2, ativo: true },
        { sku: `B-${unico()}`, ean: "", tamanho: "19", cor: "", corHex: "", aro: "", estoque: 0, ativo: true },
      ],
    });
    const e = entradaDoProduto(p);
    const semA = await salvarProduto({ ...e, variacoes: e.variacoes.filter((v) => v.tamanho !== "17") }, u, ctx);
    expect(semA.ok).toBe(false);
    const semB = await salvarProduto({ ...e, variacoes: e.variacoes.filter((v) => v.tamanho !== "19") }, u, ctx);
    expect(semB.ok).toBe(true);
    expect((await obterProduto(p.id))!.variacoes.map((v) => v.tamanho)).toEqual(["17"]);
  });

  it("produto ligado ao ERP mantém preço e estoque da Bruning e avisa", async () => {
    const u = await editor();
    const p = await criar(u);
    await db().update(schema.produto).set({ codigoErp: `ERP-${unico()}` }).where(eq(schema.produto.id, p.id));
    const e = entradaDoProduto((await obterProduto(p.id))!);
    const r = await salvarProduto({ ...e, precoCentavos: 1_00, variacoes: e.variacoes.map((v) => ({ ...v, estoque: 99 })) }, u, ctx);
    expect(r).toMatchObject({ ok: true, avisos: [expect.stringContaining("Bruning")] });
    const depois = (await obterProduto(p.id))!;
    expect(depois.precoCentavos).toBe(449_990);
    expect(depois.variacoes[0].estoque).toBe(3);
  });

  it("duplica como rascunho, com códigos novos e estoque zerado", async () => {
    const u = await editor();
    const p = await criar(u);
    const r = await duplicarProduto(p.id, u, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const c = (await obterProduto(r.id))!;
    expect(c).toMatchObject({ status: "rascunho", codigo: `${p.codigo}-C1`, slug: `${p.slug}-copia-1` });
    expect(c.variacoes[0]).toMatchObject({ sku: `${p.variacoes[0].sku}-C1`, estoque: 0 });
  });
});

describe("lista e lote", () => {
  it("busca por SKU, filtra por categoria e pela revisão do cadastro", async () => {
    const u = await editor();
    const cat = await novaCategoria(u);
    const p = await criar(u, { categorias: [{ id: cat, principal: true }] });
    const porSku = await listarProdutos({ busca: p.variacoes[0].sku.toLowerCase() });
    expect(porSku.itens.map((i) => i.id)).toEqual([p.id]);
    const porCat = await listarProdutos({ categoriaId: cat });
    expect(porCat).toMatchObject({ total: 1, itens: [{ id: p.id, estoque: 3, variacoes: 1 }] });
    // sem fotos e com descrição curta, o cadastro é fraco
    expect((await listarProdutos({ categoriaId: cat, revisao: true })).total).toBe(1);
  });

  it("ativa em lote só os que estão prontos", async () => {
    const u = await editor();
    const cat = await novaCategoria(u);
    const pronto = await criar(u, { categorias: [{ id: cat, principal: true }] });
    const semCategoria = await criar(u);
    const r = await mudarStatusEmLote([pronto.id, semCategoria.id], "ativo", u, ctx);
    expect(r.alterados).toBe(1);
    expect(r.recusados).toHaveLength(1);
    expect((await obterProduto(pronto.id))!.status).toBe("ativo");
    expect((await obterProduto(semCategoria.id))!.status).toBe("rascunho");
  });

  it("conta certo: ativos sem estoque, produtos por categoria e por marca", async () => {
    const u = await editor();
    const cat = await novaCategoria(u);
    const m = await salvarMarca({ nome: `Marca ${unico()}`, ativo: true }, u, ctx);
    if (!m.ok) throw new Error(m.erro);
    const antes = await resumoCatalogo();
    const ativo = (estoque: number) => ({ status: "ativo" as const, marcaId: m.id, categorias: [{ id: cat, principal: true }], variacoes: [{ ...entrada().variacoes[0], sku: `E-${unico()}`, estoque }] });
    await criar(u, ativo(5));
    await criar(u, ativo(0));
    const depois = await resumoCatalogo();
    expect(depois.ativos - antes.ativos).toBe(2);
    expect(depois.semEstoque - antes.semEstoque).toBe(1);
    expect((await listarCategorias()).find((x) => x.id === cat)?.produtos).toBe(2);
    expect((await listarMarcas()).find((x) => x.id === m.id)?.produtos).toBe(2);
  });

  it("conta selos e tags em uso", async () => {
    const u = await editor();
    const tag = `tag-${unico()}`;
    await criar(u, { tags: [tag], selos: ["Exclusivo"] });
    const { selos, tags } = await contagemSelosETags();
    expect(tags.find((t) => t.nome === tag)?.produtos).toBe(1);
    expect(selos.find((s) => s.nome === "Exclusivo")?.produtos).toBeGreaterThanOrEqual(1);
  });
});

describe("categorias e marcas", () => {
  it("não deixa a categoria entrar numa subcategoria dela", async () => {
    const u = await editor();
    const pai = await novaCategoria(u);
    const filha = await novaCategoria(u, pai);
    const [c] = await db().select().from(schema.categoria).where(eq(schema.categoria.id, pai));
    const r = await salvarCategoria({ id: pai, nome: c.nome, slug: c.slug, paiId: filha, ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" }, u, ctx);
    expect(r).toMatchObject({ ok: false });
  });

  it("mudar o endereço da categoria guarda o antigo para o 301", async () => {
    const u = await editor();
    const id = await novaCategoria(u);
    const [c] = await db().select().from(schema.categoria).where(eq(schema.categoria.id, id));
    expect((await salvarCategoria({ id, nome: c.nome, slug: `${c.slug}-nova`, paiId: null, ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" }, u, ctx)).ok).toBe(true);
    const [r] = await db().select().from(schema.slugAntigoCategoria).where(eq(schema.slugAntigoCategoria.slug, c.slug));
    expect(r.categoriaId).toBe(id);
  });

  it("só exclui categoria vazia e sem subcategorias; reordena entre irmãs", async () => {
    const u = await editor();
    const pai = await novaCategoria(u);
    const a = await novaCategoria(u, pai);
    const b = await novaCategoria(u, pai);
    expect(await excluirCategoria(pai, u, ctx)).toMatchObject({ ok: false });
    await criar(u, { categorias: [{ id: a, principal: true }] });
    expect(await excluirCategoria(a, u, ctx)).toMatchObject({ ok: false });

    await moverCategoria(b, -1, u, ctx);
    const ordem = await db().select().from(schema.categoria).where(eq(schema.categoria.paiId, pai)).orderBy(schema.categoria.ordem);
    expect(ordem.map((x) => x.id)).toEqual([b, a]);

    expect(await excluirCategoria(b, u, ctx)).toEqual({ ok: true });
  });

  it("marca: nome repetido recusado, exclusão só sem produtos", async () => {
    const u = await editor();
    const nome = `Marca ${unico()}`;
    const r = await salvarMarca({ nome, ativo: true }, u, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(await salvarMarca({ nome: nome.toUpperCase(), ativo: true }, u, ctx)).toMatchObject({ ok: false });
    await criar(u, { marcaId: r.id });
    expect(await excluirMarca(r.id, u, ctx)).toMatchObject({ ok: false });
  });
});
