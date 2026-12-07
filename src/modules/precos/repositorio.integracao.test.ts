import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import { listarProdutos, obterProduto, salvarCategoria, salvarMarca, salvarProduto } from "@/modules/catalogo/repositorio";
import { criarUsuario, db } from "@/test/apoio";
import {
  aplicarPromocao,
  aplicarReajuste,
  calcularPrevia,
  cancelarPromocao,
  contarEmPromocao,
  excluirRegra,
  listarPromocoes,
  listarRegras,
  obterConfig,
  promocoesValendo,
  redeAcimaDe12x,
  regraParaProduto,
  salvarConfig,
  salvarRegra,
} from "./repositorio";

const ctx = { ip: "10.0.0.10" };
let n = 0;
const unico = () => `${Date.now().toString(36)}p${++n}`;
const hoje = (soma = 0) => new Date(Date.now() + soma * 864e5).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const descricoes = async (acao: string) => (await db().select().from(schema.auditoria).where(eq(schema.auditoria.acao, acao))).map((a) => a.descricao.replace(/ /g, " ")); // toLocaleString usa espaço fixo em "R$ 1,00"

async function editor(): Promise<UsuarioSessao> {
  const u = await criarUsuario({ perfil: "Cadastro/catálogo" });
  return { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, permissoes: ["catalogo"], deveTrocarSenha: false, sessaoId: "00000000-0000-0000-0000-000000000000" };
}

async function novaMarca(u: UsuarioSessao) {
  const r = await salvarMarca({ nome: `Marca ${unico()}`, ativo: true }, u, ctx);
  if (!r.ok) throw new Error(r.erro);
  return r.id;
}

async function novaCategoria(u: UsuarioSessao, paiId: string | null = null) {
  const r = await salvarCategoria({ nome: `Cat ${unico()}`, slug: "", paiId, ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" }, u, ctx);
  if (!r.ok) throw new Error(r.erro);
  return r.id;
}

async function novoProduto(u: UsuarioSessao, o: { preco: number; marcaId?: string | null; categoriaId?: string; tags?: string[]; seminova?: boolean; precoDe?: number | null; limite?: number | null }) {
  const k = unico();
  const r = await salvarProduto(
    {
      nome: `Bike Preço ${k}`, slug: "", codigo: `P${k}`.toUpperCase(), ean: "", marcaId: o.marcaId ?? null, status: "rascunho", descricaoCurta: "x", descricao: "", ficha: [],
      garantia: "", disponibilidade: "Pronta entrega", tabelaTamanhos: null, precoCentavos: o.preco, precoDeCentavos: o.precoDe ?? null, sobConsulta: false, limiteParcelas: o.limite ?? null,
      pesoGramas: null, alturaCm: null, larguraCm: null, comprimentoCm: null, manuseioDias: 1, seoTitulo: "", seoDescricao: "", videoUrl: "", selos: [], tags: o.tags ?? [],
      seminova: o.seminova ? { estado: "Excelente", laudo: "", ano: "2024", revisadoPor: "", garantia: "" } : null,
      categorias: o.categoriaId ? [{ id: o.categoriaId, principal: true }] : [],
      variacoes: [{ sku: `sku-${k}`, ean: "", tamanho: "M", cor: "", corHex: "", aro: "", estoque: 1, ativo: true }],
    },
    u,
    ctx,
  );
  if (!r.ok) throw new Error(JSON.stringify(r.erros));
  return r.id;
}

const promo = (o: { nome?: string; filtro: unknown; valor: number; tipo?: "percentual" | "valor"; inicio?: string; fim?: string; excluidos?: string[]; seminovas?: boolean }) => ({
  nome: o.nome ?? `Promo ${unico()}`,
  filtro: o.filtro,
  filtroTexto: "teste",
  incluirSeminovas: o.seminovas ?? false,
  desconto: { tipo: o.tipo ?? "percentual", valor: o.valor },
  inicio: o.inicio ?? hoje(),
  fim: o.fim ?? hoje(5),
  excluidos: o.excluidos ?? [],
});

describe("configuração da loja", () => {
  it("começa no padrão, valida, grava e audita só o que mudou", async () => {
    const u = await editor();
    expect(await obterConfig()).toEqual({ limiteParcelas: 21, parcelaMinimaCentavos: 5_000, descontoPix: 10, descontoCartao1x: 10 });
    expect((await salvarConfig({ limiteParcelas: 24, parcelaMinimaCentavos: 5_000, descontoPix: 10, descontoCartao1x: 10 }, u, ctx)).ok).toBe(false);
    expect((await salvarConfig({ limiteParcelas: 12, parcelaMinimaCentavos: 5_000, descontoPix: 50, descontoCartao1x: 10 }, u, ctx)).ok).toBe(false);
    expect((await salvarConfig({ limiteParcelas: 12, parcelaMinimaCentavos: 5_000, descontoPix: 7.5, descontoCartao1x: 10 }, u, ctx)).ok).toBe(false);
    expect((await salvarConfig({ limiteParcelas: 18, parcelaMinimaCentavos: 7_000, descontoPix: 8, descontoCartao1x: 10 }, u, ctx)).ok).toBe(true);
    expect(await obterConfig()).toMatchObject({ limiteParcelas: 18, parcelaMinimaCentavos: 7_000, descontoPix: 8 });
    expect((await descricoes("precos.configuracao")).at(-1)).toBe("Alterou as regras de preço da loja: parcelas 21x → 18x; parcela mínima R$ 50,00 → R$ 70,00; desconto no Pix 10% → 8%");
    // volta ao padrão para os outros testes
    await salvarConfig({ limiteParcelas: 21, parcelaMinimaCentavos: 5_000, descontoPix: 10, descontoCartao1x: 10 }, u, ctx);
  });

  it("13x a 21x só com a Rede liberada no ambiente", () => {
    delete process.env.REDE_PARCELAS_ACIMA_12X;
    expect(redeAcimaDe12x()).toBe(false);
  });
});

describe("regras de parcelamento", () => {
  it("marca ganha da categoria; categoria vale para as subcategorias; o produto ganha de todas; nada passa de 12x sem a Rede", async () => {
    const u = await editor();
    const marcaId = await novaMarca(u);
    const pai = await novaCategoria(u);
    const filha = await novaCategoria(u, pai);
    const rCat = await salvarRegra({ tipo: "categoria", alvoId: pai, maxParcelas: 6, parcelaMinimaCentavos: null, ativo: true }, u, ctx);
    expect(rCat.ok).toBe(true);
    expect((await salvarRegra({ tipo: "categoria", alvoId: pai, maxParcelas: 3, parcelaMinimaCentavos: null, ativo: true }, u, ctx)).ok).toBe(false); // uma regra por categoria
    expect((await salvarRegra({ tipo: "marca", alvoId: marcaId, maxParcelas: 30, parcelaMinimaCentavos: null, ativo: true }, u, ctx)).ok).toBe(false);

    const semMarca = await novoProduto(u, { preco: 300_000, categoriaId: filha });
    expect(await regraParaProduto(semMarca, null, null)).toMatchObject({ maxParcelas: 6, origem: { tipo: "categoria", alvoId: pai } });

    const rMarca = await salvarRegra({ tipo: "marca", alvoId: marcaId, maxParcelas: 18, parcelaMinimaCentavos: 20_000, ativo: true }, u, ctx);
    expect(rMarca.ok).toBe(true);
    const comMarca = await novoProduto(u, { preco: 300_000, categoriaId: filha, marcaId });
    // 18x na regra, mas a Rede ainda não liberou: vale 12x
    expect(await regraParaProduto(comMarca, null, marcaId)).toMatchObject({ maxParcelas: 12, parcelaMinimaCentavos: 20_000, origem: { tipo: "marca" } });
    expect((await regraParaProduto(comMarca, 4, marcaId)).origemNome).toBe("Limite deste produto");

    const regras = await listarRegras();
    expect(regras.filter((r) => [pai, marcaId].includes(r.alvoId))).toHaveLength(2);
    if (rMarca.ok) expect((await excluirRegra(rMarca.id, u, ctx)).ok).toBe(true);
    expect((await descricoes("precos.regra")).some((d) => d.startsWith("Excluiu a regra de parcelamento da marca"))).toBe(true);
  });
});

describe("promoção em massa", () => {
  it("aplica pela marca (sem seminovas), mostra na lista e no histórico, e cancela", async () => {
    const u = await editor();
    const marcaId = await novaMarca(u);
    const a = await novoProduto(u, { preco: 100_000, marcaId });
    const b = await novoProduto(u, { preco: 200_000, marcaId, precoDe: 250_000 });
    const sn = await novoProduto(u, { preco: 150_000, marcaId, seminova: true });
    const antesKpi = await contarEmPromocao();

    const previa = await calcularPrevia({ acao: "promocao", filtro: { modo: "marca", id: marcaId }, incluirSeminovas: false, desconto: { tipo: "percentual", valor: 10 } });
    expect(previa.itens.map((i) => i.id).sort()).toEqual([a, b].sort());
    expect(previa.seminovasFora).toBe(1);

    const r = await aplicarPromocao(promo({ nome: "Black Friday", filtro: { modo: "marca", id: marcaId }, valor: 10 }), u, ctx);
    expect(r).toMatchObject({ ok: true, produtos: 2 });
    if (!r.ok) return;
    const valendo = await promocoesValendo([a, b, sn]);
    expect(valendo.get(a)?.precoPromocionalCentavos).toBe(90_000);
    expect(valendo.get(b)?.precoPromocionalCentavos).toBe(180_000);
    expect(valendo.has(sn)).toBe(false);
    expect(await contarEmPromocao()).toBe(antesKpi + 2);

    const lista = await listarProdutos({ busca: (await obterProduto(b))!.codigo });
    expect(lista.itens[0]).toMatchObject({ precoCentavos: 180_000, precoDeCentavos: 200_000, emPromocao: true });
    expect((await descricoes("produto.preco")).some((d) => d.startsWith("Entrou na promoção Black Friday: R$ 2.000,00 → R$ 1.800,00"))).toBe(true);
    expect((await listarPromocoes()).find((p) => p.id === r.id)).toMatchObject({ status: "ativa", produtos: 2 });

    expect((await cancelarPromocao(r.id, u, ctx)).ok).toBe(true);
    expect((await promocoesValendo([a])).size).toBe(0);
    const depois = await listarProdutos({ busca: (await obterProduto(b))!.codigo });
    expect(depois.itens[0]).toMatchObject({ precoCentavos: 200_000, precoDeCentavos: 250_000, emPromocao: false });
    expect((await cancelarPromocao(r.id, u, ctx)).ok).toBe(false);
  });

  it("promoção nova no mesmo período substitui a antiga; nunca troca por uma pior; agendada não vale ainda", async () => {
    const u = await editor();
    const marcaId = await novaMarca(u);
    const a = await novoProduto(u, { preco: 100_000, marcaId });
    const filtro = { modo: "marca", id: marcaId };
    await aplicarPromocao(promo({ filtro, valor: 10 }), u, ctx);

    // −5% é pior que os −10% de hoje: o produto fica de fora
    const pior = await calcularPrevia({ acao: "promocao", filtro: { modo: "marca", id: marcaId }, incluirSeminovas: false, desconto: { tipo: "percentual", valor: 5 } });
    expect(pior.itens[0].situacao).toBe("promo_mais_forte");
    expect((await aplicarPromocao(promo({ filtro, valor: 5 }), u, ctx)).ok).toBe(false);

    const melhor = await aplicarPromocao(promo({ filtro, valor: 20 }), u, ctx);
    expect(melhor.ok).toBe(true);
    expect((await promocoesValendo([a])).get(a)?.precoPromocionalCentavos).toBe(80_000);
    const itens = await db().select().from(schema.promocaoItem).where(eq(schema.promocaoItem.produtoId, a));
    expect(itens.filter((i) => i.removidoEm === null)).toHaveLength(1);

    // agendada para depois (sem cruzar o período): não mexe na atual
    const futura = await aplicarPromocao(promo({ filtro, valor: 30, inicio: hoje(10), fim: hoje(12) }), u, ctx);
    expect(futura.ok).toBe(true);
    expect((await promocoesValendo([a])).get(a)?.precoPromocionalCentavos).toBe(80_000);
    if (futura.ok) expect((await listarPromocoes()).find((p) => p.id === futura.id)?.status).toBe("agendada");
  });

  it("recusa datas erradas, desconto inválido e respeita os desmarcados", async () => {
    const u = await editor();
    const marcaId = await novaMarca(u);
    const a = await novoProduto(u, { preco: 100_000, marcaId });
    const b = await novoProduto(u, { preco: 100_000, marcaId });
    const filtro = { modo: "marca", id: marcaId };
    expect(await aplicarPromocao(promo({ filtro, valor: 10, inicio: hoje(3), fim: hoje(1) }), u, ctx)).toMatchObject({ ok: false });
    expect(await aplicarPromocao(promo({ filtro, valor: 10, inicio: hoje(-5), fim: hoje(-2) }), u, ctx)).toMatchObject({ ok: false });
    expect(await aplicarPromocao(promo({ filtro, valor: 95 }), u, ctx)).toMatchObject({ ok: false });
    expect(await aplicarPromocao(promo({ filtro, valor: 200_000, tipo: "valor" }), u, ctx)).toMatchObject({ ok: false, erro: "Nenhum produto entra nesta promoção." });
    const r = await aplicarPromocao(promo({ filtro, valor: 10_000, tipo: "valor", excluidos: [b] }), u, ctx);
    expect(r).toMatchObject({ ok: true, produtos: 1 });
    const v = await promocoesValendo([a, b]);
    expect([v.get(a)?.precoPromocionalCentavos, v.has(b)]).toEqual([90_000, false]);
  });

  it("filtro por categoria pega as subcategorias; por tag; um a um inclui seminova", async () => {
    const u = await editor();
    const pai = await novaCategoria(u);
    const filha = await novaCategoria(u, pai);
    const naFilha = await novoProduto(u, { preco: 100_000, categoriaId: filha });
    const tag = `tag-${unico()}`;
    const comTag = await novoProduto(u, { preco: 100_000, tags: [tag] });
    const sn = await novoProduto(u, { preco: 100_000, seminova: true });
    const d = { tipo: "percentual" as const, valor: 10 };
    expect((await calcularPrevia({ acao: "promocao", filtro: { modo: "categoria", id: pai }, incluirSeminovas: false, desconto: d })).itens.map((i) => i.id)).toEqual([naFilha]);
    expect((await calcularPrevia({ acao: "promocao", filtro: { modo: "tag", tag }, incluirSeminovas: false, desconto: d })).itens.map((i) => i.id)).toEqual([comTag]);
    expect((await calcularPrevia({ acao: "promocao", filtro: { modo: "produtos", ids: [sn] }, incluirSeminovas: false, desconto: d })).itens.map((i) => i.id)).toEqual([sn]);
  });
});

describe("reajuste em massa", () => {
  it("muda o preço normal, pula produto da Bruning, limpa o 'de' que ficaria menor e audita", async () => {
    const u = await editor();
    const marcaId = await novaMarca(u);
    const a = await novoProduto(u, { preco: 100_000, marcaId, precoDe: 105_000 });
    const erp = await novoProduto(u, { preco: 100_000, marcaId });
    await db().update(schema.produto).set({ codigoErp: `ERP-${unico()}` }).where(eq(schema.produto.id, erp));

    const r = await aplicarReajuste({ filtro: { modo: "marca", id: marcaId }, filtroTexto: "marca X", incluirSeminovas: false, reajuste: { tipo: "percentual", valor: 10, direcao: "aumentar" }, excluidos: [] }, u, ctx);
    expect(r).toMatchObject({ ok: true, produtos: 1 });
    const pa = await obterProduto(a);
    expect([pa!.precoCentavos, pa!.precoDeCentavos]).toEqual([110_000, null]);
    expect((await obterProduto(erp))!.precoCentavos).toBe(100_000);
    expect((await descricoes("produto.preco")).some((d) => d === "Reajuste em massa (+10%): preço R$ 1.000,00 → R$ 1.100,00")).toBe(true);
    expect((await descricoes("precos.reajuste")).some((d) => d.startsWith("Reajustou o preço de 1 produto(s) em +10%"))).toBe(true);

    expect(
      (await aplicarReajuste({ filtro: { modo: "marca", id: marcaId }, filtroTexto: "x", incluirSeminovas: false, reajuste: { tipo: "percentual", valor: 100, direcao: "reduzir" }, excluidos: [] }, u, ctx)).ok,
    ).toBe(false);
  });
});
