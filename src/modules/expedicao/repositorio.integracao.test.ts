import { describe, expect, it } from "vitest";
import { asc, eq } from "drizzle-orm";
import { schema } from "@/db";
import { adicionarBloqueio, pedidosComDado } from "@/modules/antifraude/repositorio";
import { salvarForma } from "@/modules/pedidos/frete";
import { adicionarItem, confirmarPagamento, criarCarrinho, criarPedido, pedidoPorToken, reavaliarPedidos } from "@/modules/pedidos/repositorio";
import { db } from "@/test/apoio";
import { admin, ctx, entrada, formaTabela, ipUnico, novoProduto, unico } from "@/test/loja";
import { avancarPedido, fichaExpedicao, liberarRetido, marcarEtiquetasImpressas, quadroExpedicao, resumoQuadro } from "./repositorio";

async function pedidoPago(o: { retirada?: boolean } = {}) {
  const u = await admin();
  const { variacaoId } = await novoProduto(u, { preco: 30_000, estoque: 5 });
  let formaId: string;
  if (o.retirada) {
    const r = await salvarForma({ nome: `Retirada ${unico()}`, tipo: "retirada", prazoTexto: "Pronto em 1 dia útil", ativo: true, ordem: 1, faixas: [] }, u, ctx);
    if (!r.ok) throw new Error(r.erro);
    formaId = r.id;
  } else formaId = await formaTabela(u);
  const car = await criarCarrinho();
  const a = await adicionarItem(car, variacaoId, 2);
  if (!a.ok) throw new Error(a.erro);
  const r = await criarPedido(car, await entrada(car, formaId), { ip: ipUnico(), navegador: "Mozilla/5.0 Teste" });
  if (!r.ok) throw new Error(r.erro);
  const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.numero, r.numero));
  expect(await confirmarPagamento(p.id, "Pix recebido", { tipo: "sistema" })).toEqual({ ok: true, status: "pago" });
  return { p, u, quem: { id: u.id, nome: u.nome } };
}
const card = async (id: string) => (await quadroExpedicao()).find((c) => c.id === id);
const status = async (id: string) => (await db().select({ s: schema.pedido.status }).from(schema.pedido).where(eq(schema.pedido.id, id)))[0].s;

describe("expedição (Passo 22)", () => {
  it("entrega: separar, nota, etiqueta, despachar com rastreio e entregar; o cliente vê o código", async () => {
    const { p, quem } = await pedidoPago();
    expect(await card(p.id)).toMatchObject({ etapa: "Separar", itens: 2, acoes: ["separar", "nf"], retido: false, nf: null });

    expect(await avancarPedido(p.id, "despachar", { transportadora: "Correios PAC", codigo: "AB123456789BR" }, quem)).toEqual({ ok: false, erro: "Falta a nota fiscal." });
    expect(await avancarPedido(p.id, "separar", {}, quem)).toMatchObject({ ok: true, status: "em_separacao" });
    expect(await card(p.id)).toMatchObject({ etapa: "Aguardando NF", acoes: ["nf"] });
    expect(await avancarPedido(p.id, "nf", {}, quem)).toEqual({ ok: false, erro: "Informe o número da nota fiscal." });
    expect(await avancarPedido(p.id, "nf", { nf: "12345" }, quem)).toMatchObject({ ok: true, status: "faturado" });
    expect(await card(p.id)).toMatchObject({ etapa: "Etiqueta", nf: "12345" });

    // imprimir a etiqueta passa para Pronto (só quem estava em Etiqueta)
    expect(await marcarEtiquetasImpressas([p.id], quem)).toBe(1);
    expect(await marcarEtiquetasImpressas([p.id], quem)).toBe(0);
    expect(await card(p.id)).toMatchObject({ etapa: "Pronto", acoes: ["despachar"] });

    // antes de despachar, o cliente não vê código
    expect((await pedidoPorToken(p.token))!.envio).toMatchObject({ pronto: true, codigo: null });
    expect(await avancarPedido(p.id, "despachar", { transportadora: "Correios PAC", codigo: "AB123456789BR" }, quem)).toMatchObject({ ok: true, status: "enviado" });
    expect(await card(p.id)).toMatchObject({ etapa: "Enviado", codigo: "AB123456789BR", transportadora: "Correios PAC", acoes: ["entregar"] });
    expect((await pedidoPorToken(p.token))!.envio).toEqual({ pronto: true, transportadora: "Correios PAC", codigo: "AB123456789BR", link: "https://rastreamento.correios.com.br/app/index.php" });

    const enviados = (await resumoQuadro([])).enviadosHoje;
    expect(enviados).toBeGreaterThanOrEqual(1);
    expect(await avancarPedido(p.id, "entregar", {}, quem)).toMatchObject({ ok: true, status: "entregue" });
    expect(await card(p.id)).toBeUndefined();
    // entregue no mesmo dia continua contando como enviado hoje
    expect((await resumoQuadro([])).enviadosHoje).toBe(enviados);
    expect(await avancarPedido(p.id, "entregar", {}, quem)).toMatchObject({ ok: false });

    const hist = await db().select().from(schema.pedidoHistorico).where(eq(schema.pedidoHistorico.pedidoId, p.id)).orderBy(asc(schema.pedidoHistorico.quando));
    expect(hist.slice(-5).map((h) => [h.de, h.para, h.motivo, h.quem])).toEqual([
      ["pago", "em_separacao", "Separado na expedição", quem.nome],
      ["em_separacao", "faturado", "Nota fiscal 12345 informada no painel", quem.nome],
      ["faturado", "faturado", "Etiqueta impressa, pronto para despachar", quem.nome],
      ["faturado", "enviado", "Despachado por Correios PAC (rastreio AB123456789BR)", quem.nome],
      ["enviado", "entregue", "Entrega confirmada no painel", quem.nome],
    ]);
    const [ev] = await db().select().from(schema.envio).where(eq(schema.envio.pedidoId, p.id));
    expect(ev.separadoEm && ev.prontoEm && ev.enviadoEm && ev.entregueEm).toBeTruthy();

    const f = await fichaExpedicao(p.id);
    expect(f).toMatchObject({ numero: p.numero, nf: "12345", status: "entregue", etapa: null, itensLista: [{ qtd: 2, precoCentavos: 30_000 }] });
    expect(f!.historico[0].motivo).toBe("Entrega confirmada no painel");
  });

  it("nota direto do Separar; retirada na loja: sem despacho, pronto e entregue ao titular", async () => {
    const { p, quem } = await pedidoPago({ retirada: true });
    expect(await card(p.id)).toMatchObject({ etapa: "Separar", retirada: true });
    expect(await avancarPedido(p.id, "nf", { nf: "777" }, quem)).toMatchObject({ ok: true, status: "faturado" });
    expect((await db().select().from(schema.envio).where(eq(schema.envio.pedidoId, p.id)))[0].separadoEm).toBeTruthy();
    expect(await avancarPedido(p.id, "despachar", { transportadora: "Correios PAC", codigo: "AB123456789BR" }, quem)).toMatchObject({ ok: false, erro: expect.stringContaining("não é despachada") });
    // imprimir etiqueta não vale para retirada
    expect(await marcarEtiquetasImpressas([p.id], quem)).toBe(0);
    expect(await avancarPedido(p.id, "pronto", {}, quem)).toMatchObject({ ok: true, status: "faturado" });
    expect(await card(p.id)).toMatchObject({ etapa: "Pronto", acoes: ["entregar"] });
    expect((await pedidoPorToken(p.token))!.envio).toEqual({ pronto: true, transportadora: null, codigo: null, link: null });
    expect(await avancarPedido(p.id, "entregar", {}, quem)).toMatchObject({ ok: true, status: "entregue" });
    expect(await status(p.id)).toBe("entregue");
  });

  it("dado na lista de bloqueio depois de pago: retido até o antifraude liberar", async () => {
    const { p, u, quem } = await pedidoPago();
    const b = await adicionarBloqueio({ tipo: "documento", valor: p.contato.documento, motivo: "chargeback de teste" }, u, ctx);
    if (!b.ok) throw new Error(b.erro);
    await reavaliarPedidos(await pedidosComDado([b.dado]), u.nome);

    expect(await card(p.id)).toMatchObject({ etapa: "Separar", retido: true, acoes: [] });
    expect(await avancarPedido(p.id, "separar", {}, quem)).toMatchObject({ ok: false, erro: expect.stringContaining("lista de bloqueio") });
    expect(await status(p.id)).toBe("pago");

    expect(await liberarRetido(p.id, "cliente conhecido da loja", quem)).toMatchObject({ ok: true, numero: p.numero });
    expect(await card(p.id)).toMatchObject({ retido: false, acoes: ["separar", "nf"] });
    expect(await liberarRetido(p.id, "de novo", quem)).toEqual({ ok: false, erro: "Este pedido não está retido." });
    const [d] = await db().select().from(schema.decisaoRisco).where(eq(schema.decisaoRisco.pedidoId, p.id));
    expect(d).toMatchObject({ acao: "aprovar", statusAntes: "pago", motivo: "cliente conhecido da loja", usuarioNome: quem.nome });
    expect(await avancarPedido(p.id, "separar", {}, quem)).toMatchObject({ ok: true });

    // um bloqueio novo depois da liberação retém de novo
    await reavaliarPedidos([p.id], u.nome);
    expect(await card(p.id)).toMatchObject({ retido: true });
  });

  it("pedido sem pagar ou em análise não entra no quadro nem anda", async () => {
    const u = await admin();
    const { variacaoId } = await novoProduto(u, { preco: 10_000, estoque: 3 });
    const car = await criarCarrinho();
    await adicionarItem(car, variacaoId, 1);
    const r = await criarPedido(car, await entrada(car, await formaTabela(u)), { ip: ipUnico() });
    if (!r.ok) throw new Error(r.erro);
    const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.numero, r.numero));
    expect(await card(p.id)).toBeUndefined();
    expect(await avancarPedido(p.id, "separar", {}, { id: u.id, nome: u.nome })).toMatchObject({ ok: false });
    expect(await avancarPedido(p.id, "nf", { nf: "1" }, { id: u.id, nome: u.nome })).toMatchObject({ ok: false });
    expect(await status(p.id)).toBe("aguardando_pagamento");
  });
});
