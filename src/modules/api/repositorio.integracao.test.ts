import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import { adicionarItem, criarCarrinho, criarPedido } from "@/modules/pedidos/repositorio";
import { auditoriaDe, db } from "@/test/apoio";
import { admin, cpf, ctx, entrada, formaTabela, novoProduto } from "@/test/loja";
import { FiltroProdutos } from "./regras";
import * as repo from "./repositorio";

let adm: UsuarioSessao;
beforeAll(async () => {
  adm = await admin();
});

describe("tokens de API", () => {
  it("cria (só o hash fica no banco), autentica por escopo, limita por minuto e revoga", async () => {
    const r = await repo.criarToken({ nome: "IA teste", escopos: ["catalogo"], limitePorMinuto: 2 }, adm, {});
    if (!r.ok) throw new Error(r.erro);
    expect(r.token).toMatch(/^sb_live_[A-Za-z0-9_-]{43}$/);
    const [t] = await db().select().from(schema.tokenApi).where(eq(schema.tokenApi.prefixo, r.token.slice(0, 12)));
    expect(t.tokenHash).not.toContain(r.token.slice(8));
    expect(JSON.stringify(t)).not.toContain(r.token);

    expect(await repo.autenticar(null, "catalogo")).toMatchObject({ ok: false, status: 401 });
    expect(await repo.autenticar("sb_live_" + "x".repeat(43), "catalogo")).toMatchObject({ ok: false, status: 401 });
    expect(await repo.autenticar(r.token, "pedidos")).toMatchObject({ ok: false, status: 403 });
    const a = await repo.autenticar(r.token, "catalogo");
    expect(a).toMatchObject({ ok: true, t: { id: t.id } });

    // limite: 2 chamadas no minuto
    await repo.registrarChamada({ tokenId: t.id, metodo: "GET", rota: "/api/ia/produtos", status: 200, ms: 5 });
    await repo.registrarChamada({ tokenId: t.id, metodo: "GET", rota: "/api/ia/produtos", status: 404, ms: 5 });
    expect(await repo.autenticar(r.token, "catalogo")).toMatchObject({ ok: false, status: 429 });
    const lista = await repo.listarTokens();
    expect(lista.find((x) => x.id === t.id)).toMatchObject({ chamadas24h: 2, erros24h: 1, ultimoUsoEm: expect.any(Date) });

    expect(await repo.revogarToken(t.id, adm, {})).toEqual({ ok: true });
    expect(await repo.revogarToken(t.id, adm, {})).toMatchObject({ ok: false });
    expect(await repo.autenticar(r.token, "catalogo")).toMatchObject({ ok: false, status: 401 });
    expect((await repo.listarTokens()).some((x) => x.id === t.id)).toBe(false);
    expect(await auditoriaDe(adm.id)).toEqual(expect.arrayContaining(["api.token_criado", "api.token_revogado"]));
  });

  it("entrada inválida não cria", async () => {
    expect(await repo.criarToken({ nome: "x", escopos: [] }, adm, {})).toMatchObject({ ok: false });
  });
});

describe("consultas da IA", () => {
  it("feed, detalhe e frete do produto", async () => {
    const { produtoId } = await novoProduto(adm, { preco: 120_000, estoque: 4 });
    const formaId = await formaTabela(adm, 2_500);
    const [p] = await db().select({ slug: schema.produto.slug, nome: schema.produto.nome }).from(schema.produto).where(eq(schema.produto.id, produtoId));

    const feed = await repo.feedCatalogo();
    const linha = feed.itens.find((i) => i.produtoId === p.slug);
    expect(linha).toMatchObject({ nome: p.nome, cor: "Preto", precoCentavos: 120_000, estoque: 4, variantes: [expect.objectContaining({ attr: "Tamanho: M, Cor: Preto", qtd: 4 })] });
    expect(linha!.permalink).toMatch(new RegExp(`/p/${p.slug}$`));

    const d = await repo.produtoParaIaPorId(p.slug);
    expect(d).toMatchObject({ encontrado: true, id: p.slug, cor: "Preto", emEstoque: true, estoqueTotal: 4, preco: { centavos: 120_000 }, outrasCores: [] });
    expect(await repo.produtoParaIaPorId("nao-existe-mesmo")).toBeNull();

    const f = await repo.freteParaIaPorProduto(linha!.permalink, "88701000");
    expect(f).toMatchObject({ ok: true, cep: "88701-000" });
    expect("opcoes" in f && f.opcoes.some((o) => o.valorCentavos === 2_500 || o.valor === "grátis")).toBe(true);
    expect(await repo.freteParaIaPorProduto("https://outro.site/x", "88701000")).toMatchObject({ ok: false });

    const busca = await repo.produtosParaIa(FiltroProdutos.parse({ q: p.nome, limite: 5 }));
    expect(busca.produtos.map((x) => x.slug)).toContain(p.slug);
    await db().delete(schema.freteForma).where(eq(schema.freteForma.id, formaId));
  });

  it("pedido só com número + CPF do comprador; sem dado pessoal além do primeiro nome", async () => {
    const { variacaoId } = await novoProduto(adm, { estoque: 3 });
    const formaId = await formaTabela(adm);
    const doc = cpf();
    const car = await criarCarrinho();
    await adicionarItem(car, variacaoId, 1);
    const r = await criarPedido(car, await entrada(car, formaId, { documento: doc }), ctx);
    if (!r.ok) throw new Error(r.erro);

    const p = await repo.pedidoParaIaPorNumero(r.numero, doc);
    expect(p).toMatchObject({ numero: r.numero, primeiroNome: "Ana", status: { codigo: "aguardando_pagamento" }, itens: [expect.objectContaining({ qtd: 1 })] });
    const json = JSON.stringify(p);
    for (const proibido of [doc, "ana@exemplo.com", "48999990000", "Lauro Müller", "Souza"]) expect(json).not.toContain(proibido);
    expect(await repo.pedidoParaIaPorNumero(r.numero, cpf())).toBeNull();
    expect(await repo.pedidoParaIaPorNumero(r.numero + 100_000, doc)).toBeNull();
  });
});
