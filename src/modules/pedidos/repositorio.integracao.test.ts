import { describe, expect, it } from "vitest";
import { eq, like } from "drizzle-orm";
import { schema } from "@/db";
import { entradaDoProduto, obterProduto, salvarCategoria, salvarProduto } from "@/modules/catalogo/repositorio";
import { vitrinesDaLoja } from "@/modules/loja/repositorio";
import { db } from "@/test/apoio";
import { admin, cpf, ctx, entrada, ipUnico, estoqueDe, formaTabela, novoProduto, unico } from "@/test/loja";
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
  simularAvanco,
  visaoDoCarrinho,
} from "./repositorio";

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
    const codigo = `ACESS${unico().toUpperCase()}`;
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
    expect(await confirmarPagamento(p2.id, "Pix recebido", { tipo: "sistema" })).toEqual({ ok: true, status: "pago" });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 1, reservado: 0 });
    expect(await cancelarPedido(p2.id, "tarde demais", { tipo: "sistema" })).toMatchObject({ ok: false });
    expect(await confirmarPagamento(p2.id, "de novo", { tipo: "sistema" })).toMatchObject({ ok: false });
    // homologação: envio e entrega simulados, só na ordem certa
    expect(await simularAvanco(p2.id, "entregue", { tipo: "sistema" })).toMatchObject({ ok: false });
    expect(await simularAvanco(p2.id, "enviado", { tipo: "sistema" })).toMatchObject({ ok: true });
    expect(await simularAvanco(p2.id, "enviado", { tipo: "sistema" })).toMatchObject({ ok: false });
    expect(await simularAvanco(p2.id, "entregue", { tipo: "sistema" })).toMatchObject({ ok: true });
    expect((await detalhePedido(p2.id))?.status).toBe("entregue");
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 1, reservado: 0 });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 1, reservado: 0 });
    // a lista do painel soma as unidades do pedido
    expect((await listarPedidos({ busca: String(p2.numero) })).find((x) => x.id === p2.id)?.itens).toBe(2);
    // a vitrine "Mais vendidos" passa a contar este pedido pago
    // (não precisa ser o 1º: outros arquivos de teste também vendem, e a ordem deles muda no CI)
    const semVenda = await novoProduto(u, { estoque: 5 }); // mais novo, sem venda: sem a contagem viria antes
    const ids = ((await vitrinesDaLoja(["mais-vendidos"]))["mais-vendidos"] ?? []).map((c) => c.id);
    expect(ids).toContain(produtoId);
    if (ids.includes(semVenda.produtoId)) expect(ids.indexOf(produtoId)).toBeLessThan(ids.indexOf(semVenda.produtoId));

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
    const codigo = `USO${unico().toUpperCase()}`;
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

describe("decisões de 10/12/2026", () => {
  it("pagar na retirada: só com retirada na loja, sem desconto à vista e reserva de 48 h", async () => {
    const u = await admin();
    const { variacaoId } = await novoProduto(u, { estoque: 2, preco: 50_000 });
    const tabela = await formaTabela(u);
    const r0 = await salvarForma({ nome: `Retirada ${unico()}`, tipo: "retirada", prazoTexto: "Pronto em 1 dia útil", ativo: true, ordem: 1, faixas: [] }, u, ctx);
    if (!r0.ok) throw new Error(r0.erro);
    const car = await criarCarrinho();
    await adicionarItem(car, variacaoId, 1);
    // com entrega por transportadora, a forma volta para Pix e o pedido não passa
    expect((await visaoDoCarrinho(car, { freteFormaId: tabela, forma: "retirada" }, "88701000")).forma).toBe("pix");
    expect(await criarPedido(car, await entrada(car, tabela, { forma: "retirada" }), { ip: ipUnico() })).toMatchObject({ ok: false, mudou: true });
    const v = await visaoDoCarrinho(car, { freteFormaId: r0.id, forma: "retirada" }, "88701000");
    expect(v).toMatchObject({ forma: "retirada", aceitaRetirada: true });
    const r = await criarPedido(car, await entrada(car, r0.id, { forma: "retirada" }), { ip: ipUnico() });
    if (!r.ok) throw new Error(r.erro);
    const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.token, r.token));
    expect(p).toMatchObject({ formaPagamento: "retirada", descontoPagamentoCentavos: 0, totalCentavos: 50_000, freteCentavos: 0 });
    expect(p.expiraEm!.getTime()).toBeGreaterThan(Date.now() + 47 * 3_600_000);
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 2, reservado: 1 });
    expect(await confirmarPagamento(p.id, "Pago na loja, na retirada", { tipo: "sistema" })).toEqual({ ok: true, status: "pago" });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 1, reservado: 0 });
  });

  it("vale-compra numa compra menor: o saldo vira um vale novo quando o pedido é pago", async () => {
    const u = await admin();
    const { variacaoId } = await novoProduto(u, { estoque: 5, preco: 10_000 });
    const formaId = await formaTabela(u);
    const codigo = `VALE-T${unico().toUpperCase()}`;
    const fim = new Date(Date.now() + 100 * 86_400_000);
    await db().insert(schema.cupom).values({ codigo, tipo: "valor", valor: 30_000, limiteUsos: 1, vale: true, fim });
    const car = await criarCarrinho();
    await adicionarItem(car, variacaoId, 1);
    await definirCupom(car, codigo);
    const r = await criarPedido(car, await entrada(car, formaId), { ip: ipUnico() });
    if (!r.ok) throw new Error(r.erro);
    const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.token, r.token));
    expect(p.descontoCupomCentavos).toBe(10_000);
    const saldos = () => db().select().from(schema.cupom).where(like(schema.cupom.descricao, `Saldo do vale ${codigo}%`));
    expect(await saldos()).toHaveLength(0); // só nasce no pagamento
    expect(await confirmarPagamento(p.id, "Pix recebido", { tipo: "sistema" })).toEqual({ ok: true, status: "pago" });
    const [novo] = await saldos();
    expect(novo).toMatchObject({ tipo: "valor", valor: 20_000, limiteUsos: 1, vale: true, ativo: true });
    expect(novo.codigo).toMatch(/^VALE-/);
    expect(novo.fim?.getTime()).toBe(fim.getTime());
    expect((await detalhePedido(p.id))?.historico.some((h) => h.motivo?.includes(novo.codigo))).toBe(true);

    // cupom comum (não vale) não gera saldo
    const comum = `COMUM${unico().toUpperCase()}`;
    await db().insert(schema.cupom).values({ codigo: comum, tipo: "valor", valor: 30_000, limiteUsos: 1 });
    const car2 = await criarCarrinho();
    await adicionarItem(car2, variacaoId, 1);
    await definirCupom(car2, comum);
    const r2 = await criarPedido(car2, await entrada(car2, formaId), { ip: ipUnico() });
    if (!r2.ok) throw new Error(r2.erro);
    const [p2] = await db().select().from(schema.pedido).where(eq(schema.pedido.token, r2.token));
    await confirmarPagamento(p2.id, "Pix recebido", { tipo: "sistema" });
    expect(await db().select().from(schema.cupom).where(like(schema.cupom.descricao, `Saldo do vale ${comum}%`))).toHaveLength(0);
  });

  it("vale que cobre o pedido inteiro: confirmado na hora, sem cobrança, com o saldo guardado", async () => {
    const u = await admin();
    const { variacaoId } = await novoProduto(u, { estoque: 2, preco: 10_000 });
    const r0 = await salvarForma({ nome: `Retirada ${unico()}`, tipo: "retirada", prazoTexto: "Pronto em 1 dia útil", ativo: true, ordem: 1, faixas: [] }, u, ctx);
    if (!r0.ok) throw new Error(r0.erro);
    const codigo = `VALE-Z${unico().toUpperCase()}`;
    await db().insert(schema.cupom).values({ codigo, tipo: "valor", valor: 15_000, limiteUsos: 1, vale: true, fim: new Date(Date.now() + 86_400_000) });
    const car = await criarCarrinho();
    await adicionarItem(car, variacaoId, 1);
    await definirCupom(car, codigo);
    const r = await criarPedido(car, await entrada(car, r0.id), { ip: ipUnico() });
    if (!r.ok) throw new Error(r.erro);
    const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.token, r.token));
    expect(p).toMatchObject({ totalCentavos: 0, status: "pago", expiraEm: null });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 1, reservado: 0 });
    const hist = (await detalhePedido(p.id))?.historico.map((h) => h.motivo) ?? [];
    expect(hist.some((m) => m?.startsWith("Nada a pagar"))).toBe(true);
    expect(await db().select().from(schema.cupom).where(like(schema.cupom.descricao, `Saldo do vale ${codigo}%`))).toMatchObject([{ valor: 5_000 }]);
  });

  it("vitrine Lançamentos: o último que entrou na loja vem primeiro", async () => {
    const u = await admin();
    const { produtoId } = await novoProduto(u, { estoque: 3 });
    await db().update(schema.produto).set({ ativadoEm: new Date(Date.now() + 86_400_000) }).where(eq(schema.produto.id, produtoId));
    const ids = ((await vitrinesDaLoja(["lancamentos"])).lancamentos ?? []).map((c) => c.id);
    expect(ids[0]).toBe(produtoId);
  });
});
