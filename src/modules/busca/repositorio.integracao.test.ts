import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import { salvarCategoria, salvarProduto } from "@/modules/catalogo/repositorio";
import { criarUsuario, db } from "@/test/apoio";
import { esperar } from "./meili";
import {
  buscar,
  excluirSinonimo,
  indexarProdutos,
  listarFixados,
  listarSinonimos,
  reconstruirIndice,
  resumoBusca,
  salvarFixado,
  salvarSinonimo,
  sincronizarSinonimos,
} from "./repositorio";

const ctx = { ip: "10.0.0.15" };
let n = 0;
const unico = () => `${Date.now().toString(36)}b${++n}`;
const comMeili = !!process.env.MEILISEARCH_URL;

async function editor(): Promise<UsuarioSessao> {
  const u = await criarUsuario({ perfil: "Cadastro/catálogo" });
  return { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, permissoes: ["catalogo"], deveTrocarSenha: false, sessaoId: "00000000-0000-0000-0000-000000000000" };
}

async function novoProduto(u: UsuarioSessao, nome: string, o: { categoriaId?: string; estoque?: number; status?: string } = {}) {
  const k = unico();
  const r = await salvarProduto(
    {
      nome, slug: "", codigo: `B${k}`.toUpperCase(), ean: "", marcaId: null, status: "rascunho", descricaoCurta: "", descricao: "", ficha: [{ nome: "Aro", valor: "29" }],
      garantia: "", disponibilidade: "Pronta entrega", tabelaTamanhos: null, precoCentavos: 150_000, precoDeCentavos: null, sobConsulta: false, limiteParcelas: null,
      pesoGramas: null, alturaCm: null, larguraCm: null, comprimentoCm: null, manuseioDias: 1, seoTitulo: "", seoDescricao: "", videoUrl: "", selos: [], tags: [], seminova: null,
      categorias: o.categoriaId ? [{ id: o.categoriaId, principal: true }] : [],
      variacoes: [{ sku: `sku-${k}`, ean: "", tamanho: "M", cor: "Preto", corHex: "", aro: "", estoque: o.estoque ?? 2, ativo: true }],
    },
    u,
    ctx,
  );
  if (!r.ok) throw new Error(JSON.stringify(r.erros));
  await db().update(schema.produto).set({ status: o.status ?? "ativo" }).where(eq(schema.produto.id, r.id));
  const [p] = await db().select().from(schema.produto).where(eq(schema.produto.id, r.id));
  return p;
}

/** Manda para o índice e espera o Meilisearch terminar. */
async function indexar(ids: string[]) {
  for (const t of (await indexarProdutos(ids)) ?? []) await esperar(t);
}

const ids = async (q: string) => (await buscar(q)).cards.map((c) => c.id);

describe.skipIf(!comMeili)("busca com o Meilisearch", () => {
  let u: UsuarioSessao;
  beforeAll(async () => {
    u = await editor();
    const r = await reconstruirIndice();
    expect(r.ok).toBe(true);
  });

  it("acha com erro de digitação, sem acento e pela categoria; código só exato", async () => {
    const k = unico();
    const cat = await salvarCategoria({ nome: `Gravelzona ${k}`, slug: "", paiId: null, ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" }, u, ctx);
    if (!cat.ok) throw new Error(cat.erro);
    const p = await novoProduto(u, `Bicicleta Quasimodo Elétrica ${k}`, { categoriaId: cat.id });
    await indexar([p.id]);
    const r = await buscar(`quasimdo ${k}`);
    expect(r.motor).toBe("meilisearch");
    expect(r.cards.map((c) => c.id)).toEqual([p.id]);
    // o Meilisearch tira palavras do fim quando faltam resultados: outros produtos podem vir, mas abaixo
    expect((await ids(`eletrica quasimodo ${k}`))[0]).toBe(p.id);
    expect(await ids(`gravelzona ${k}`)).toContain(p.id);
    expect(await ids(p.codigo)).toEqual([p.id]);
    expect((await ids(`aro 29 quasimodo ${k}`))[0]).toBe(p.id);
  });

  it("produto inativado sai do índice; com estoque vem antes de esgotado", async () => {
    const k = unico();
    const esgotado = await novoProduto(u, `Selim Pirilampo A ${k}`, { estoque: 0 });
    const comEstoque = await novoProduto(u, `Selim Pirilampo B ${k}`);
    await indexar([esgotado.id, comEstoque.id]);
    expect(await ids(`pirilampo ${k}`)).toEqual([comEstoque.id, esgotado.id]);
    await db().update(schema.produto).set({ status: "inativo" }).where(eq(schema.produto.id, comEstoque.id));
    await indexar([comEstoque.id]);
    expect(await ids(`pirilampo ${k}`)).toEqual([esgotado.id]);
  });

  it("sinônimos valem nos dois sentidos e saem quando removidos", async () => {
    const k = unico();
    const p = await novoProduto(u, `Garrafa Caramanchao ${k}`);
    await indexar([p.id]);
    expect(await ids(`squeezeira${k}`)).toEqual([]);
    const s = await salvarSinonimo({ termo: `squeezeira${k}`, equivalentes: `caramanchao ${k}` }, u, ctx);
    expect(s).toMatchObject({ ok: true });
    await esperar((await sincronizarSinonimos())!);
    expect(await ids(`squeezeira${k}`)).toEqual([p.id]);
    expect((await listarSinonimos()).find((x) => x.termo === `squeezeira${k}`)).toMatchObject({ equivalentes: [`caramanchao ${k}`], produtos: 1 });
    // repetido e vazio não passam
    expect(await salvarSinonimo({ termo: `Squeezeira${k}`, equivalentes: "x1" }, u, ctx)).toMatchObject({ ok: false });
    expect(await salvarSinonimo({ termo: `outro${k}`, equivalentes: " , " }, u, ctx)).toMatchObject({ ok: false });
    if (!s.ok) return;
    await excluirSinonimo(s.id, u, ctx);
    await esperar((await sincronizarSinonimos())!);
    expect(await ids(`squeezeira${k}`)).toEqual([]);
  });

  it("produtos fixados vêm primeiro, na ordem escolhida, mesmo sem a palavra no nome", async () => {
    const k = unico();
    const a = await novoProduto(u, `Capacete Tucunare ${k}`);
    const b = await novoProduto(u, `Luva Tucunare ${k}`);
    const c = await novoProduto(u, `Lanterna Outra ${k}`);
    await indexar([a.id, b.id, c.id]);
    const r = await salvarFixado({ termo: `Tucunare ${k}`, produtoIds: [c.id, b.id] }, u, ctx);
    expect(r.ok).toBe(true);
    expect(await ids(`tucunaré ${k}`)).toEqual([c.id, b.id, a.id]);
    expect((await listarFixados()).find((f) => f.termo === `tucunare ${k}`)?.produtos.map((p) => p.nome)).toEqual([c.nome, b.nome]);
    expect(await salvarFixado({ termo: `tucunare ${k}`, produtoIds: [] }, u, ctx)).toMatchObject({ ok: false }); // termo repetido
    const auditoria = await db().select().from(schema.auditoria).where(eq(schema.auditoria.acao, "busca.fixado"));
    expect(auditoria.some((x) => x.descricao.includes(`tucunare ${k}`))).toBe(true);
  });
});

describe("busca reserva e log", () => {
  it("sem o Meilisearch, busca no banco (com os fixados) e a loja não para", async () => {
    const u = await editor();
    const k = unico();
    const p = await novoProduto(u, `Pedal Jacaranda ${k}`);
    const antes = process.env.MEILISEARCH_URL;
    process.env.MEILISEARCH_URL = "http://127.0.0.1:9"; // ninguém atende
    try {
      const r = await buscar(`jacaranda ${k}`);
      expect(r.motor).toBe("postgres");
      expect(r.cards.map((c) => c.id)).toEqual([p.id]);
    } finally {
      if (antes) process.env.MEILISEARCH_URL = antes;
      else delete process.env.MEILISEARCH_URL;
    }
  });

  it("registra só o termo e o total; o resumo conta as buscas sem resultado", async () => {
    const k = unico();
    const antes = await resumoBusca();
    await buscar(`  Nadaexiste ${k} `, { registrarLog: true });
    await buscar(`Nadaexiste ${k}`, { registrarLog: true });
    await buscar("x", { registrarLog: true }); // curto demais: nem busca nem registra
    const depois = await resumoBusca();
    expect(depois.buscas30d - antes.buscas30d).toBe(2);
    expect(depois.semResultado30d - antes.semResultado30d).toBe(2);
    expect(depois.semResultado.find((t) => t.termo === `nadaexiste ${k}`)?.vezes).toBe(2);
    const [linha] = await db().select().from(schema.buscaLog).where(eq(schema.buscaLog.termo, `nadaexiste ${k}`)).limit(1);
    expect(Object.keys(linha).sort()).toEqual(["id", "quando", "resultados", "termo"]);
  });
});
