import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { schema } from "@/db";
import { adicionarItem, criarCarrinho, criarPedido, decidirPedido, expirarPedidos } from "@/modules/pedidos/repositorio";
import { auditoriaDe, db } from "@/test/apoio";
import { admin, cpf, ctx, endereco, entrada, estoqueDe, formaTabela, ipUnico, novoProduto, unico } from "@/test/loja";
import { redeFalsa } from "@/test/rede-falsa";
import { esquecerToken } from "./rede";
import { avisoDaRede, conferirPix, conferirPixDoPedido, gerarPix, rotinaPix } from "./pix";
import { horaDeBrasilia } from "./pix-regras";
import { estornarPedidoNaRede, pagarComCartao, pagarComPixECartao, pagarComPixEDoisCartoes, retornoDoBanco, situacaoDoCartao } from "./repositorio";

/* Pix + cartão no mesmo pedido (Passo 19) contra a Rede falsa: o cartão é autorizado primeiro e só é capturado com o Pix pago. */
const PV = `pv${Date.now()}`;
const TOKEN = `segredo${Date.now()}PixCartao`;
const falsa = redeFalsa({ pv: PV, token: TOKEN });
const NUMERO = "5448280000000007";
const antes: Record<string, string | undefined> = {};

beforeAll(async () => {
  await falsa.iniciar();
  const env = { REDE_PV: PV, REDE_TOKEN: TOKEN, REDE_TOKEN_URL: `${falsa.url}/oauth2/token`, REDE_API_URL: `${falsa.url}/v2/transactions`, REDE_3DS: "", REDE_AMBIENTE: "", REDE_PIX: "sim", REDE_PIX_CARTAO: "sim", REDE_PIX_AVISO_CHAVE: "" };
  for (const [k, v] of Object.entries(env)) {
    antes[k] = process.env[k];
    process.env[k] = v;
  }
  esquecerToken();
});
afterAll(async () => {
  for (const [k, v] of Object.entries(antes)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  esquecerToken();
  await falsa.parar();
});
beforeEach(() => {
  Object.assign(falsa.estado, { modo: "aprovar", modoPix: "gerar", falharCaptura: 0, falharCancelamento: 0, falharConsulta: 0 });
  process.env.REDE_PIX_CARTAO = "sim";
  process.env.REDE_DOIS_CARTOES = "sim";
  falsa.estado.modoPorFinal.clear();
});
afterAll(() => {
  delete process.env.REDE_DOIS_CARTOES;
});

async function pedidoCartao(o: { revisao?: boolean } = {}) {
  const u = await admin();
  const formaId = await formaTabela(u);
  const prod = await novoProduto(u, { preco: 100_000, estoque: 3 });
  const car = await criarCarrinho();
  await adicionarItem(car, prod.variacaoId, 1);
  const k = unico();
  const contato = { nome: "Bruno Lima", documento: cpf(), email: o.revisao ? `xk7q2pz9@${k}.mailinator.com` : `bruno.lima@${k}.com.br`, whatsapp: `489${String(Date.now()).slice(-8)}` };
  const r = await criarPedido(car, await entrada(car, formaId, { forma: "cartao", parcelas: 3, contato, endereco: { ...endereco, numero: k } }), { ip: ipUnico(), aparelho: `pc${k}`.padEnd(22, "z").slice(0, 22) });
  if (!r.ok) throw new Error(r.erro);
  const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.token, r.token));
  return { p, token: r.token, variacaoId: prod.variacaoId };
}

const cartao = { numero: NUMERO, cvv: "123", mes: "12", ano: "30", titular: "BRUNO LIMA" };
const pagar = (token: string, cartaoCentavos = 30_000) => pagarComPixECartao(token, { cartao, cartaoCentavos, aparelho: { screenWidth: 1440 } }, { ip: ipUnico(), navegador: "Mozilla/5.0 (teste)" });
const pedidoAtual = async (id: string) => (await db().select().from(schema.pedido).where(eq(schema.pedido.id, id)))[0];
const cartoes = async (id: string) => db().select().from(schema.pagamento).where(eq(schema.pagamento.pedidoId, id));
const pixs = async (id: string) => db().select().from(schema.pagamentoPix).where(eq(schema.pagamentoPix.pedidoId, id)).orderBy(desc(schema.pagamentoPix.criadoEm));
const historico = async (id: string) => (await db().select().from(schema.pedidoHistorico).where(eq(schema.pedidoHistorico.pedidoId, id))).map((h) => h.motivo).join("\n");

describe("Pix + cartão (Passo 19)", () => {
  it("cartão autorizado, depois o Pix do resto: um antifraude, Pago e o cartão capturado", async () => {
    const { p, token, variacaoId } = await pedidoCartao();
    const resto = p.totalCentavos - 30_000;
    expect(await pagar(token)).toEqual({ ok: true, status: "pix" });
    // cartão só autorizado; o pedido espera o Pix e ganha tempo para pagar
    const [c] = await cartoes(p.id);
    expect(c).toMatchObject({ status: "autorizado", valorCentavos: 30_000, pixCentavos: resto, parcelas: 3, grupo: `${p.numero}-1` });
    expect(falsa.transacao(`${p.numero}-1`)).toMatchObject({ valor: 30_000, status: "approved", capture: false });
    const atual = await pedidoAtual(p.id);
    expect(atual.status).toBe("aguardando_pagamento");
    expect(atual.expiraEm!.getTime()).toBeGreaterThan(Date.now() + 19 * 60_000);
    expect(await situacaoDoCartao(token)).toMatchObject({ emCurso: false, faltaPix: { cartaoCentavos: 30_000, pixCentavos: resto, finais: ["0007"] } });
    // outro cartão não entra enquanto este está autorizado
    expect(await pagarComCartao(token, { cartao }, { ip: ipUnico() })).toMatchObject({ ok: false, erro: expect.stringContaining("em andamento") });

    // o QR é do resto, ligado à cobrança do cartão
    const r = await gerarPix(token, { ip: ipUnico() });
    expect(r.ok && "qr" in r && r.qr.valorCentavos).toBe(resto);
    expect(falsa.estado.ultimoCorpo).toMatchObject({ kind: "pix", reference: `${p.numero}P1`, amount: resto });
    const [x] = await pixs(p.id);
    expect(x).toMatchObject({ status: "pendente", grupo: `${p.numero}-1`, valorCentavos: resto });
    expect(await conferirPixDoPedido(token)).toBe("aguardando");

    falsa.pagarPix(x.tid!);
    // a página consultou agora há pouco: a próxima espera o intervalo mínimo; o aviso da Rede não espera
    expect(await conferirPixDoPedido(token)).toBe("aguardando");
    expect(await avisoDaRede(x.tid!)).toBe(true);
    expect(await conferirPixDoPedido(token)).toBe("pago");
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "pago", expiraEm: null, estorno: null });
    expect((await cartoes(p.id))[0].status).toBe("capturado");
    expect(falsa.transacao(`${p.numero}-1`)!.status).toBe("captured");
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 2, reservado: 0 });
    const analises = await db().select().from(schema.analiseRisco).where(and(eq(schema.analiseRisco.pedidoId, p.id), eq(schema.analiseRisco.momento, "pagamento")));
    expect(analises).toHaveLength(1);
    const h = await historico(p.id);
    expect(h).toMatch(/Pix \+ cartão: R\$\s300,00 autorizados no cartão \(3x, final 0007\)/);
    expect(h).toContain("Pagamento capturado na Rede");
    expect(JSON.stringify([await cartoes(p.id), await pixs(p.id), h])).not.toMatch(/5448280000000007|BRUNO LIMA/);
  });

  it("cartão recusado: nada é cobrado e não há QR", async () => {
    falsa.estado.modo = "recusar";
    const { p, token } = await pedidoCartao();
    expect(await pagar(token)).toMatchObject({ ok: false });
    expect(await situacaoDoCartao(token)).toMatchObject({ faltaPix: null, ultimaRecusa: expect.any(String) });
    expect(await gerarPix(token, { ip: ipUnico() })).toEqual({ ok: false, erro: "Este pedido não é pago com Pix." });
    expect(await pixs(p.id)).toHaveLength(0);
  });

  it("Pix não pago: o pedido expira e a autorização do cartão é cancelada; Pix pago depois vira estorno pendente", async () => {
    const { p, token, variacaoId } = await pedidoCartao();
    await pagar(token);
    await gerarPix(token, { ip: ipUnico() });
    const tid = (await pixs(p.id))[0].tid!;
    await db().update(schema.pedido).set({ expiraEm: new Date(Date.now() - 1000) }).where(eq(schema.pedido.id, p.id));
    await expirarPedidos();
    expect((await pedidoAtual(p.id)).status).toBe("cancelado");
    expect((await cartoes(p.id))[0].status).toBe("cancelado");
    expect(falsa.transacao(`${p.numero}-1`)!.status).toBe("canceled");
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 3, reservado: 0 });
    // o cliente pagou o QR depois do prazo: o Pix volta à mão (o cartão já foi desfeito)
    falsa.pagarPix(tid);
    await rotinaPix();
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "cancelado", estorno: "pendente" });
    expect(await historico(p.id)).toContain("Devolva o valor ao cliente");
    const u = await admin();
    expect(await estornarPedidoNaRede(p.id, u, ctx)).toMatchObject({ ok: false, erro: expect.stringContaining("no banco") });
  });

  it("antifraude em revisão: Em análise com o cartão autorizado; recusar cancela o cartão e deixa o Pix com estorno pendente", async () => {
    const u = await admin();
    const { p, token } = await pedidoCartao({ revisao: true });
    expect(await pagar(token)).toEqual({ ok: true, status: "pix" });
    await gerarPix(token, { ip: ipUnico() });
    falsa.pagarPix((await pixs(p.id))[0].tid!);
    expect(await conferirPixDoPedido(token)).toBe("pago");
    expect((await pedidoAtual(p.id)).status).toBe("em_analise");
    expect((await cartoes(p.id))[0].status).toBe("autorizado");
    expect(await decidirPedido(p.id, "recusar", "dados não conferem", u, ctx)).toMatchObject({ ok: true, status: "cancelado" });
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "cancelado", estorno: "pendente" });
    expect((await cartoes(p.id))[0].status).toBe("cancelado");
    expect(falsa.transacao(`${p.numero}-1`)!.status).toBe("canceled");
    expect(await historico(p.id)).toContain("estorno pendente do Pix");
  });

  it("recusa depois de capturado: o painel devolve o cartão pela Rede e o Pix continua pendente", async () => {
    const u = await admin();
    const { p, token } = await pedidoCartao();
    await pagar(token);
    await gerarPix(token, { ip: ipUnico() });
    falsa.pagarPix((await pixs(p.id))[0].tid!);
    await conferirPixDoPedido(token);
    expect((await cartoes(p.id))[0].status).toBe("capturado");
    await db().update(schema.pedido).set({ status: "cancelado", estorno: "pendente" }).where(eq(schema.pedido.id, p.id));
    const r = await estornarPedidoNaRede(p.id, u, ctx);
    expect(r).toMatchObject({ ok: true, aviso: expect.stringContaining("Falta devolver") });
    expect((await cartoes(p.id))[0].estornadoCentavos).toBe(30_000);
    expect(await pedidoAtual(p.id)).toMatchObject({ estorno: "pendente" });
    expect(await auditoriaDe(u.id)).toContain("pedido.estorno");
    expect(await historico(p.id)).toMatch(/Falta devolver R\$\s[\d.,]+ do Pix no banco/);
  });

  it("2º Pix pago com o pedido já pago: estorno pendente, e o painel não devolve o cartão que pagou", async () => {
    const u = await admin();
    const { p, token } = await pedidoCartao();
    await pagar(token);
    await gerarPix(token, { ip: ipUnico() });
    // o 1º QR vence; o cliente gera outro e paga
    const [x1] = await pixs(p.id);
    falsa.estado.transacoes.find((t) => t.tid === x1.tid)!.pix!.vence = horaDeBrasilia(new Date(Date.now() - 60_000));
    await db().update(schema.pagamentoPix).set({ venceEm: new Date(Date.now() - 60_000) }).where(eq(schema.pagamentoPix.id, x1.id));
    await conferirPix(x1.id, { forcar: true });
    await gerarPix(token, { ip: ipUnico() });
    const [x2] = await pixs(p.id);
    expect(x2).toMatchObject({ referencia: `${p.numero}P2`, grupo: `${p.numero}-1`, status: "pendente" });
    falsa.pagarPix(x2.tid!);
    await conferirPixDoPedido(token);
    expect((await pedidoAtual(p.id)).status).toBe("pago");
    // e depois o 1º também
    falsa.pagarPix(x1.tid!);
    await avisoDaRede(x1.tid!);
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "pago", estorno: "pendente" });
    expect(await historico(p.id)).toContain("Segundo Pix pago");
    expect(await estornarPedidoNaRede(p.id, u, ctx)).toMatchObject({ ok: false, erro: expect.stringContaining("no banco") });
    expect((await cartoes(p.id))[0]).toMatchObject({ status: "capturado", estornadoCentavos: 0 });
    expect(falsa.transacao(`${p.numero}-1`)!.status).toBe("captured");
  });

  it("validações: valor fora do mínimo e opção desligada", async () => {
    const { p, token } = await pedidoCartao();
    expect(await pagar(token, p.totalCentavos - 500)).toMatchObject({ ok: false, erro: expect.stringContaining("pelo menos") });
    process.env.REDE_PIX_CARTAO = "";
    expect(await pagar(token)).toMatchObject({ ok: false, erro: expect.stringContaining("não está disponível") });
    expect(await situacaoDoCartao(token)).toMatchObject({ pixECartao: false });
    expect(await cartoes(p.id)).toHaveLength(0);
  });
});

describe("Pix + 2 cartões (Passo 19)", () => {
  const OUTRO = "4111111111111111";
  const pagarDois = (token: string, valores: [number, number] = [30_000, 20_000]) =>
    pagarComPixEDoisCartoes(token, { cartoes: [cartao, { ...cartao, numero: OUTRO }], cartoesCentavos: valores, aparelho: { screenWidth: 1440 } }, { ip: ipUnico(), navegador: "Mozilla/5.0 (teste)" });

  it("os dois cartões autorizados, depois o Pix do resto: Pago e os dois capturados", async () => {
    const { p, token } = await pedidoCartao();
    const resto = p.totalCentavos - 50_000;
    expect(await pagarDois(token)).toEqual({ ok: true, status: "pix" });
    expect((await cartoes(p.id)).map((c) => [c.valorCentavos, c.parcelas, c.final, c.status, c.pixCentavos]).sort()).toEqual([
      [20_000, 3, "1111", "autorizado", resto],
      [30_000, 3, "0007", "autorizado", resto],
    ]);
    expect(await situacaoDoCartao(token)).toMatchObject({ faltaPix: { cartaoCentavos: 50_000, pixCentavos: resto, finais: ["0007", "1111"] } });
    const r = await gerarPix(token, { ip: ipUnico() });
    expect(r.ok && "qr" in r && r.qr.valorCentavos).toBe(resto);
    const [x] = await pixs(p.id);
    expect(x.grupo).toBe(`${p.numero}-1`);
    falsa.pagarPix(x.tid!);
    await avisoDaRede(x.tid!);
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "pago", estorno: null });
    expect((await cartoes(p.id)).map((c) => c.status)).toEqual(["capturado", "capturado"]);
    expect([falsa.transacao(`${p.numero}-1`)!.status, falsa.transacao(`${p.numero}-2`)!.status]).toEqual(["captured", "captured"]);
    const h = await historico(p.id);
    expect(h).toMatch(/Pix \+ 2 cartões: R\$\s300,00 no cartão \(3x, final 0007\) e R\$\s200,00 no cartão \(3x, final 1111\) autorizados/);
    expect(JSON.stringify([await cartoes(p.id), h])).not.toMatch(/5448280000000007|4111111111111111|BRUNO LIMA/);
  });

  it("2º cartão recusado: o 1º é cancelado, nada é cobrado e não há QR", async () => {
    falsa.estado.modoPorFinal.set("1111", "recusar");
    const { p, token } = await pedidoCartao();
    expect(await pagarDois(token)).toMatchObject({ ok: false, erro: expect.stringContaining("2º cartão (final 1111)") });
    expect(falsa.transacao(`${p.numero}-1`)!.status).toBe("canceled");
    expect(await situacaoDoCartao(token)).toMatchObject({ faltaPix: null });
    expect(await gerarPix(token, { ip: ipUnico() })).toEqual({ ok: false, erro: "Este pedido não é pago com Pix." });
  });

  it("3DS nos dois: o QR só aparece depois do 2º banco", async () => {
    falsa.estado.modo = "3ds";
    const { p, token } = await pedidoCartao();
    expect(await pagarDois(token)).toMatchObject({ ok: true, status: "autenticar" });
    const [pg1, pg2] = (await cartoes(p.id)).sort((a, b) => a.referencia.localeCompare(b.referencia));
    falsa.autenticar(pg1.tid!, true);
    await retornoDoBanco(token, "ok", [0], pg1.id);
    expect(await situacaoDoCartao(token)).toMatchObject({ faltaPix: null, autenticar: { final: "1111" } });
    expect(await gerarPix(token, { ip: ipUnico() })).toEqual({ ok: false, erro: "Este pedido não é pago com Pix." });
    falsa.autenticar(pg2.tid!, true);
    await retornoDoBanco(token, "ok", [0], pg2.id);
    expect(await situacaoDoCartao(token)).toMatchObject({ faltaPix: { finais: ["0007", "1111"] } });
    expect(await gerarPix(token, { ip: ipUnico() })).toMatchObject({ ok: true, qr: expect.anything() });
  });

  it("Pix não pago: o pedido expira e as duas autorizações são canceladas", async () => {
    const { p, token } = await pedidoCartao();
    await pagarDois(token);
    await gerarPix(token, { ip: ipUnico() });
    await db().update(schema.pedido).set({ expiraEm: new Date(Date.now() - 1000) }).where(eq(schema.pedido.id, p.id));
    await expirarPedidos();
    expect((await cartoes(p.id)).map((c) => c.status)).toEqual(["cancelado", "cancelado"]);
    expect([falsa.transacao(`${p.numero}-1`)!.status, falsa.transacao(`${p.numero}-2`)!.status]).toEqual(["canceled", "canceled"]);
  });

  it("validações: três partes com o mínimo e as duas chaves ligadas", async () => {
    const { p, token } = await pedidoCartao();
    expect(await pagarDois(token, [30_000, p.totalCentavos - 30_500])).toMatchObject({ ok: false, erro: expect.stringContaining("pelo menos") });
    process.env.REDE_DOIS_CARTOES = "";
    expect(await pagarDois(token)).toMatchObject({ ok: false, erro: expect.stringContaining("não está disponível") });
    process.env.REDE_DOIS_CARTOES = "sim";
    process.env.REDE_PIX_CARTAO = "";
    expect(await pagarDois(token)).toMatchObject({ ok: false, erro: expect.stringContaining("não está disponível") });
    expect(await cartoes(p.id)).toHaveLength(0);
  });
});
