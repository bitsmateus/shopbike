import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import { entradaDoProduto, obterProduto, salvarCategoria, salvarProduto } from "@/modules/catalogo/repositorio";
import { vitrinesDaLoja } from "@/modules/loja/repositorio";
import { criarUsuario, db } from "@/test/apoio";
import { salvarCupom } from "./cupons";
import { salvarForma, salvarGratis } from "./frete";
import {
  adicionarItem,
  alterarItem,
  cancelarPedido,
  confirmarPagamento,
  criarCarrinho,
  criarPedido,
  definirCupom,
  definirCep,
  detalhePedido,
  expirarPedidos,
  listarPedidos,
  pedidoPorToken,
  visaoDoCarrinho,
  type EntradaPedido,
  type Escolha,
} from "./repositorio";

const ctx = { ip: "10.0.0.16" };
let n = 0;
const unico = () => `${Date.now().toString(36)}p${++n}`;

async function admin(): Promise<UsuarioSessao> {
  const u = await criarUsuario();
  return { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, permissoes: ["catalogo", "marketing", "usuarios", "pedidos.ver", "pedidos.alterar"], deveTrocarSenha: false, sessaoId: "00000000-0000-0000-0000-000000000000" };
}

/** CPF válido diferente a cada chamada. */
let semente = 100_000_000 + (Date.now() % 800_000_000);
function cpf() {
  const b = String(++semente).padStart(9, "0").slice(-9).split("").map(Number);
  const dv = (d: number[]) => {
    const r = (d.reduce((s, x, i) => s + x * (d.length + 1 - i), 0) * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = dv(b);
  return [...b, d1, dv([...b, d1])].join("");
}

async function novoProduto(u: UsuarioSessao, o: { preco?: number; estoque?: number; categoriaId?: string; peso?: number | null } = {}) {
  const k = unico();
  const r = await salvarProduto(
    {
      nome: `Produto Pedido ${k}`, slug: "", codigo: `P${k}`.toUpperCase(), ean: "", marcaId: null, status: "rascunho", descricaoCurta: "Resumo", descricao: "Descrição", ficha: [],
      garantia: "", disponibilidade: "Pronta entrega", tabelaTamanhos: null, precoCentavos: o.preco ?? 100_000, precoDeCentavos: null, sobConsulta: false, limiteParcelas: null,
      pesoGramas: o.peso ?? 2_000, alturaCm: null, larguraCm: null, comprimentoCm: null, manuseioDias: 1, seoTitulo: "", seoDescricao: "", videoUrl: "", selos: [], tags: [], seminova: null,
      categorias: o.categoriaId ? [{ id: o.categoriaId, principal: true }] : [],
      variacoes: [{ sku: `sku-${k}`, ean: "", tamanho: "M", cor: "Preto", corHex: "", aro: "", estoque: o.estoque ?? 3, ativo: true }],
    },
    u,
    ctx,
  );
  if (!r.ok) throw new Error(JSON.stringify(r.erros));
  await db().update(schema.produto).set({ status: "ativo" }).where(eq(schema.produto.id, r.id));
  const [v] = await db().select().from(schema.variacao).where(eq(schema.variacao.produtoId, r.id));
  return { produtoId: r.id, variacaoId: v.id };
}

const estoqueDe = async (variacaoId: string) => {
  const [v] = await db().select({ estoque: schema.variacao.estoque, reservado: schema.variacao.reservado }).from(schema.variacao).where(eq(schema.variacao.id, variacaoId));
  return v;
};

/** Forma de entrega própria do teste (as formas são da loja toda). */
async function formaTabela(u: UsuarioSessao, valor = 2_000) {
  const r = await salvarForma({ nome: `Transportadora ${unico()}`, tipo: "tabela", prazoTexto: "", ativo: true, ordem: 5, faixas: [{ nome: "SC", cepInicio: "88000-000", cepFim: "89999-999", valorCentavos: valor, pesoIncluidoGramas: 5_000, adicionalPorKgCentavos: 300, prazoDias: 2 }] }, u, ctx);
  if (!r.ok) throw new Error(r.erro);
  return r.id;
}

const endereco = { destinatario: "Ana Souza", cep: "88701000", logradouro: "Rua Lauro Müller", numero: "100", complemento: "", bairro: "Centro", cidade: "Tubarão", uf: "SC" };

/** Monta a entrada como o checkout: o total esperado é o que a tela mostrou. */
async function entrada(carrinhoId: string, formaId: string, o: Partial<EntradaPedido> & { documento?: string } = {}): Promise<EntradaPedido> {
  const escolha: Escolha = { freteFormaId: formaId, forma: o.forma ?? "pix", parcelas: o.parcelas ?? 1 };
  const v = await visaoDoCarrinho(carrinhoId, escolha, endereco.cep);
  return {
    contato: { nome: "Ana Souza", documento: o.documento ?? cpf(), email: "ana@exemplo.com", whatsapp: "48999990000" },
    aceitaWhatsapp: true,
    endereco,
    entrega: null,
    freteFormaId: formaId,
    forma: escolha.forma!,
    parcelas: escolha.parcelas!,
    totalEsperado: v.totais.total,
    ...o,
  };
}

describe("carrinho", () => {
  it("soma itens sem passar do disponível e recalcula preço e frete no servidor", async () => {
    const u = await admin();
    const { variacaoId } = await novoProduto(u, { preco: 50_000, estoque: 2, peso: 9_000 });
    const formaId = await formaTabela(u);
    const car = await criarCarrinho();
    expect(await adicionarItem(car, variacaoId, 1)).toEqual({ ok: true, aviso: null });
    expect(await adicionarItem(car, variacaoId, 5)).toMatchObject({ ok: true, aviso: expect.stringContaining("2 unidades") });
    expect(await adicionarItem(car, variacaoId, 1)).toMatchObject({ ok: false });
    await definirCep(car, "88701-000");
    const v = await visaoDoCarrinho(car, { freteFormaId: formaId, forma: "cartao", parcelas: 3 });
    expect(v.subtotalCentavos).toBe(100_000);
    // 18 kg: 5 kg na faixa + 13 kg a R$ 3,00
    expect(v.freteEscolhido).toMatchObject({ valorCentavos: 2_000 + 13 * 300, prazoDias: 3 });
    expect(v.totais.total).toBe(100_000 + 5_900);
    expect(v.parcelas).toBe(3);
    expect(v.bloqueio).toBeNull();
    // preço mudou depois de pôr no carrinho: vale o novo
    await db().update(schema.produto).set({ precoCentavos: 40_000 }).where(eq(schema.produto.id, (await db().select().from(schema.variacao).where(eq(schema.variacao.id, variacaoId)))[0].produtoId));
    expect((await visaoDoCarrinho(car)).subtotalCentavos).toBe(80_000);
  });

  it("produto que saiu da loja sai do carrinho; esgotado bloqueia o checkout", async () => {
    const u = await admin();
    const a = await novoProduto(u);
    const b = await novoProduto(u, { estoque: 1 });
    const car = await criarCarrinho();
    await adicionarItem(car, a.variacaoId, 1);
    await adicionarItem(car, b.variacaoId, 1);
    await db().update(schema.produto).set({ status: "inativo" }).where(eq(schema.produto.id, a.produtoId));
    await db().update(schema.variacao).set({ reservado: 1 }).where(eq(schema.variacao.id, b.variacaoId));
    const v = await visaoDoCarrinho(car);
    expect(v.removidos).toBe(1);
    expect(v.itens).toHaveLength(1);
    expect(v.itens[0].aviso).toBe("Esgotou.");
    expect(v.bloqueio).toContain("Ajuste");
    expect((await visaoDoCarrinho(car)).removidos).toBe(0); // já saiu
  });

  it("cupom por categoria, mínimo e frete grátis por regra", async () => {
    const u = await admin();
    const k = unico();
    const cat = await salvarCategoria({ nome: `Acessórios ${k}`, slug: "", paiId: null, ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" }, u, ctx);
    if (!cat.ok) throw new Error(cat.erro);
    const capacete = await novoProduto(u, { preco: 20_000, categoriaId: cat.id });
    const outro = await novoProduto(u, { preco: 30_000 });
    const formaId = await formaTabela(u);
    const codigo = `ACESS${n}${Date.now() % 1000}`;
    expect(await salvarCupom({ codigo, descricao: "", tipo: "percentual", valor: 10, abrangencia: "categoria", alvoIds: [cat.id], minimoCentavos: 30_000, limiteUsos: null, usosPorDocumento: null, primeiraCompra: false, acumulaPix: true, inicio: null, fim: null, ativo: true }, u, ctx)).toMatchObject({ ok: true });
    expect(await salvarGratis({ nome: "SC acima de 450", formaId, cepInicio: "88000-000", cepFim: "89999-999", minimoCentavos: 45_000, somenteBicicletas: false, ativo: true }, u, ctx)).toMatchObject({ ok: true });
    const car = await criarCarrinho();
    await adicionarItem(car, capacete.variacaoId, 1);
    await definirCep(car, "88701000");
    expect(await definirCupom(car, "NAOEXISTE")).toEqual({ ok: false, erro: "Cupom não encontrado." });
    await definirCupom(car, codigo.toLowerCase());
    let v = await visaoDoCarrinho(car, { freteFormaId: formaId });
    expect(v.cupom).toMatchObject({ ok: false, mensagem: expect.stringContaining("a partir de") });
    expect(v.bloqueio).toContain("cupom");
    expect(v.freteGratis).toEqual({ faltaCentavos: 25_000, alvoCentavos: 45_000 });
    await adicionarItem(car, outro.variacaoId, 1);
    v = await visaoDoCarrinho(car, { freteFormaId: formaId });
    expect(v.cupom).toMatchObject({ ok: true, descontoCentavos: 2_000 }); // 10% só do capacete
    // R$ 500 − R$ 20 do cupom = R$ 480: passou dos R$ 450 da regra
    expect(v.freteEscolhido).toMatchObject({ valorCentavos: 0, valorCheioCentavos: 2_000, gratisPor: "regra" });
    expect(v.freteGratis).toEqual({ atingido: true });
    expect(v.bloqueio).toBeNull();
  });
});

describe("pedido e estoque", () => {
  it("reserva ao criar, devolve ao cancelar e baixa ao pagar; nunca negativo", async () => {
    const u = await admin();
    const { produtoId, variacaoId } = await novoProduto(u, { estoque: 3 });
    const formaId = await formaTabela(u);
    const car = await criarCarrinho();
    await adicionarItem(car, variacaoId, 2);
    const r = await criarPedido(car, await entrada(car, formaId), ctx);
    if (!r.ok) throw new Error(r.erro);
    expect(r.token).toHaveLength(32);
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 3, reservado: 2 });
    expect((await visaoDoCarrinho(car)).itens).toHaveLength(0); // carrinho esvaziou

    const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.token, r.token));
    expect(p).toMatchObject({ status: "aguardando_pagamento", formaPagamento: "pix", subtotalCentavos: 200_000, freteCentavos: 2_000 });
    expect(p.totalCentavos).toBe(p.subtotalCentavos - p.descontoPagamentoCentavos + p.freteCentavos);
    expect(p.expiraEm!.getTime()).toBeGreaterThan(Date.now() + 29 * 60_000);

    // só sobrou 1: o próximo pedido de 2 não passa
    const car2 = await criarCarrinho();
    await adicionarItem(car2, variacaoId, 1);
    await db().insert(schema.carrinhoItem).values({ carrinhoId: car2, variacaoId, qtd: 2 }).onConflictDoUpdate({ target: [schema.carrinhoItem.carrinhoId, schema.carrinhoItem.variacaoId], set: { qtd: 2 } });
    const falha = await criarPedido(car2, await entrada(car2, formaId), ctx);
    expect(falha).toMatchObject({ ok: false });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 3, reservado: 2 });

    expect(await cancelarPedido(p.id, "Cliente desistiu", { tipo: "usuario", u, ctx })).toEqual({ ok: true });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 3, reservado: 0 });
    expect(await cancelarPedido(p.id, "de novo", { tipo: "sistema" })).toMatchObject({ ok: false });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 3, reservado: 0 });

    // outro pedido, agora pago: baixa o estoque e solta a reserva
    await alterarItem(car2, variacaoId, 2);
    const r2 = await criarPedido(car2, await entrada(car2, formaId), ctx);
    if (!r2.ok) throw new Error(r2.erro);
    const [p2] = await db().select().from(schema.pedido).where(eq(schema.pedido.token, r2.token));
    expect(await confirmarPagamento(p2.id, "Pix recebido", { tipo: "sistema" })).toEqual({ ok: true });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 1, reservado: 0 });
    expect(await cancelarPedido(p2.id, "tarde demais", { tipo: "sistema" })).toMatchObject({ ok: false });
    expect(await confirmarPagamento(p2.id, "de novo", { tipo: "sistema" })).toMatchObject({ ok: false });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 1, reservado: 0 });
    // a lista do painel soma as unidades do pedido
    expect((await listarPedidos({ busca: String(p2.numero) })).find((x) => x.id === p2.id)?.itens).toBe(2);
    // a vitrine "Mais vendidos" passa a contar este pedido pago
    expect((await vitrinesDaLoja(["mais-vendidos"]))["mais-vendidos"]?.[0]?.id).toBe(produtoId);

    const d = await detalhePedido(p.id);
    expect(d?.historico.map((h) => [h.para, h.quem])).toEqual([
      ["aguardando_pagamento", "cliente"],
      ["cancelado", u.nome],
    ]);
  });

  it("variação que já está em pedido não pode ser apagada no catálogo, só desativada", async () => {
    const u = await admin();
    const { produtoId, variacaoId } = await novoProduto(u, { estoque: 1 });
    const formaId = await formaTabela(u);
    const car = await criarCarrinho();
    await adicionarItem(car, variacaoId, 1);
    const r = await criarPedido(car, await entrada(car, formaId), ctx);
    if (!r.ok) throw new Error(r.erro);
    await cancelarPedido((await db().select().from(schema.pedido).where(eq(schema.pedido.token, r.token)))[0].id, "teste", { tipo: "sistema" });
    await db().update(schema.variacao).set({ estoque: 0 }).where(eq(schema.variacao.id, variacaoId));
    const e = entradaDoProduto((await obterProduto(produtoId))!);
    const semAVariacao = await salvarProduto({ ...e, status: "rascunho", variacoes: [{ sku: `outra-${unico()}`, ean: "", tamanho: "G", cor: "", corHex: "", aro: "", estoque: 1, ativo: true }] }, u, ctx);
    expect(semAVariacao).toMatchObject({ ok: false, erros: { variacoes: expect.stringContaining("já está em pedido") } });
  });

  it("dois clientes pela última unidade ao mesmo tempo: só um leva", async () => {
    const u = await admin();
    const { variacaoId } = await novoProduto(u, { estoque: 1 });
    const formaId = await formaTabela(u);
    const carros = await Promise.all([criarCarrinho(), criarCarrinho(), criarCarrinho()]);
    for (const c of carros) await adicionarItem(c, variacaoId, 1);
    const entradas = await Promise.all(carros.map((c) => entrada(c, formaId)));
    const rs = await Promise.all(carros.map((c, i) => criarPedido(c, entradas[i], ctx)));
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 1, reservado: 1 });
  });

  it("pedido vencido expira e devolve a reserva", async () => {
    const u = await admin();
    const { variacaoId } = await novoProduto(u, { estoque: 2 });
    const formaId = await formaTabela(u);
    const car = await criarCarrinho();
    await adicionarItem(car, variacaoId, 2);
    const r = await criarPedido(car, await entrada(car, formaId), ctx);
    if (!r.ok) throw new Error(r.erro);
    await db().update(schema.pedido).set({ expiraEm: new Date(Date.now() - 1_000) }).where(eq(schema.pedido.token, r.token));
    expect(await expirarPedidos()).toBeGreaterThanOrEqual(1);
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 2, reservado: 0 });
    expect((await pedidoPorToken(r.token))?.status).toBe("cancelado");
  });

  it("recalcula tudo: total diferente do que a tela mostrou não vira pedido", async () => {
    const u = await admin();
    const { produtoId, variacaoId } = await novoProduto(u, { preco: 10_000 });
    const formaId = await formaTabela(u);
    const car = await criarCarrinho();
    await adicionarItem(car, variacaoId, 1);
    const e = await entrada(car, formaId, { forma: "cartao", parcelas: 1 });
    await db().update(schema.produto).set({ precoCentavos: 12_000 }).where(eq(schema.produto.id, produtoId));
    expect(await criarPedido(car, e, ctx)).toMatchObject({ ok: false, mudou: true, erro: expect.stringContaining("mudaram") });
    expect(await estoqueDe(variacaoId)).toMatchObject({ reservado: 0 });
    expect(await criarPedido(car, { ...e, contato: { ...e.contato, documento: "123.456.789-00" } }, ctx)).toEqual({ ok: false, erro: "CPF ou CNPJ inválido." });
  });

  it("cupom: limite de usos, uso por CPF e primeira compra; cancelado libera o uso", async () => {
    const u = await admin();
    const { variacaoId } = await novoProduto(u, { estoque: 10, preco: 10_000 });
    const formaId = await formaTabela(u);
    const codigo = `USO${n}${Date.now() % 1000}`;
    expect(await salvarCupom({ codigo, descricao: "", tipo: "valor", valor: 1_000, abrangencia: "todos", alvoIds: [], minimoCentavos: 0, limiteUsos: 2, usosPorDocumento: 1, primeiraCompra: true, acumulaPix: true, inicio: null, fim: null, ativo: true }, u, ctx)).toMatchObject({ ok: true });
    const comprar = async (documento: string) => {
      const car = await criarCarrinho();
      await adicionarItem(car, variacaoId, 1);
      await definirCupom(car, codigo);
      return criarPedido(car, await entrada(car, formaId, { documento }), ctx);
    };
    const ana = cpf();
    const r1 = await comprar(ana);
    if (!r1.ok) throw new Error(r1.erro);
    const [p1] = await db().select().from(schema.pedido).where(eq(schema.pedido.token, r1.token));
    expect(p1).toMatchObject({ cupomCodigo: codigo, descontoCupomCentavos: 1_000 });
    expect(await comprar(ana)).toMatchObject({ ok: false, erro: expect.stringMatching(/já usou|primeira compra/) });
    expect((await comprar(cpf())).ok).toBe(true);
    expect(await comprar(cpf())).toMatchObject({ ok: false, erro: "Este cupom esgotou." });
    await cancelarPedido(p1.id, "teste", { tipo: "sistema" });
    expect((await comprar(cpf())).ok).toBe(true);
  });

  it("anti-abuso: no máximo 3 pedidos em aberto por CPF", async () => {
    const u = await admin();
    const { variacaoId } = await novoProduto(u, { estoque: 10 });
    const formaId = await formaTabela(u);
    const doc = cpf();
    for (let i = 0; i < 3; i++) {
      const car = await criarCarrinho();
      await adicionarItem(car, variacaoId, 1);
      expect((await criarPedido(car, await entrada(car, formaId, { documento: doc }), { ip: `10.1.0.${i}` })).ok).toBe(true);
    }
    const car = await criarCarrinho();
    await adicionarItem(car, variacaoId, 1);
    expect(await criarPedido(car, await entrada(car, formaId, { documento: doc }), ctx)).toMatchObject({ ok: false, erro: expect.stringContaining("aguardando pagamento") });
  });

  it("tela pública do pedido não mostra CPF e mascara o e-mail", async () => {
    const u = await admin();
    const { variacaoId } = await novoProduto(u);
    const formaId = await formaTabela(u);
    const car = await criarCarrinho();
    await adicionarItem(car, variacaoId, 1);
    const r = await criarPedido(car, await entrada(car, formaId), ctx);
    if (!r.ok) throw new Error(r.erro);
    const p = await pedidoPorToken(r.token);
    expect(p).toMatchObject({ nome: "Ana", email: "a••@exemplo.com", entrega: { cidade: "Tubarão", uf: "SC" } });
    expect(JSON.stringify(p)).not.toMatch(/\d{11}/);
    expect(await pedidoPorToken("x".repeat(32))).toBeNull();
  });
});
