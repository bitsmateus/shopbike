import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { desc, eq } from "drizzle-orm";
import { schema } from "@/db";
import { POST as avisoPost } from "@/app/api/rede/pix/route";
import { adicionarItem, criarCarrinho, criarPedido, expirarPedidos } from "@/modules/pedidos/repositorio";
import { db } from "@/test/apoio";
import { admin, cpf, endereco, entrada, estoqueDe, formaTabela, ipUnico, novoProduto, unico } from "@/test/loja";
import { redeFalsa } from "@/test/rede-falsa";
import { esquecerToken } from "./rede";
import { conferirPixDoPedido, gerarPix, rotinaPix } from "./pix";
import { horaDeBrasilia } from "./pix-regras";

/* Pix pela Rede (Passo 18) contra a Rede falsa: QR, consulta, aviso, rotina, vencimento e pagamento fora do prazo. */
const PV = `pv${Date.now()}`;
const TOKEN = `segredo${Date.now()}Pix`;
const falsa = redeFalsa({ pv: PV, token: TOKEN });
const antes: Record<string, string | undefined> = {};

beforeAll(async () => {
  await falsa.iniciar();
  const env = { REDE_PV: PV, REDE_TOKEN: TOKEN, REDE_TOKEN_URL: `${falsa.url}/oauth2/token`, REDE_API_URL: `${falsa.url}/v2/transactions`, REDE_AMBIENTE: "", REDE_PIX: "sim", REDE_PIX_AVISO_CHAVE: "" };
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
  falsa.estado.modoPix = "gerar";
  falsa.estado.falharConsulta = 0;
  process.env.REDE_PIX = "sim";
});

async function pedidoPix(o: { revisao?: boolean } = {}) {
  const u = await admin();
  const formaId = await formaTabela(u);
  const prod = await novoProduto(u, { preco: 50_000, estoque: 3 });
  const car = await criarCarrinho();
  await adicionarItem(car, prod.variacaoId, 1);
  const k = unico();
  const contato = { nome: "Carla Souza", documento: cpf(), email: o.revisao ? `xk7q2pz9@${k}.mailinator.com` : `carla.souza@${k}.com.br`, whatsapp: `489${String(Date.now()).slice(-8)}` };
  const r = await criarPedido(car, await entrada(car, formaId, { forma: "pix", contato, endereco: { ...endereco, numero: k } }), { ip: ipUnico(), aparelho: `px${k}`.padEnd(22, "z").slice(0, 22) });
  if (!r.ok) throw new Error(r.erro);
  const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.token, r.token));
  return { p, token: r.token, variacaoId: prod.variacaoId };
}

const pedidoAtual = async (id: string) => (await db().select().from(schema.pedido).where(eq(schema.pedido.id, id)))[0];
const cobrancas = async (id: string) => db().select().from(schema.pagamentoPix).where(eq(schema.pagamentoPix.pedidoId, id)).orderBy(desc(schema.pagamentoPix.criadoEm));
const historico = async (id: string) => (await db().select().from(schema.pedidoHistorico).where(eq(schema.pedidoHistorico.pedidoId, id))).map((h) => h.motivo).join("\n");
const aviso = (corpo: unknown, cabecalhos: Record<string, string> = {}) => avisoPost(new Request("http://loja/api/rede/pix", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ipUnico(), ...cabecalhos }, body: JSON.stringify(corpo) }));

describe("Pix pela Rede", () => {
  it("gera o QR (vence 2 min antes da reserva) e reaproveita o mesmo enquanto vale", async () => {
    const { p, token } = await pedidoPix();
    const r = await gerarPix(token, { ip: ipUnico() });
    expect(r.ok && "qr" in r).toBe(true);
    if (!r.ok || !("qr" in r)) return;
    expect(r.qr.valorCentavos).toBe(p.totalCentavos);
    expect(r.qr.copiaECola).toMatch(/^000201/);
    expect(falsa.estado.ultimoCorpo).toEqual({ kind: "pix", reference: `${p.numero}P1`, amount: p.totalCentavos, qrCode: { dateTimeExpiration: horaDeBrasilia(new Date(p.expiraEm!.getTime() - 2 * 60_000)) } });
    const [x] = await cobrancas(p.id);
    expect(x).toMatchObject({ status: "pendente", referencia: `${p.numero}P1`, valorCentavos: p.totalCentavos });
    expect(x.tid).toBeTruthy();
    // segunda vez (outra aba, recarregar): o mesmo QR, sem nova cobrança na Rede
    const deNovo = await gerarPix(token, { ip: ipUnico() });
    expect(deNovo.ok && "qr" in deNovo && deNovo.qr.copiaECola).toBe(r.qr.copiaECola);
    expect(await cobrancas(p.id)).toHaveLength(1);
    expect(await conferirPixDoPedido(token)).toBe("aguardando");
  });

  it("pago (visto pela página): consulta a Rede, passa pelo antifraude, vira Pago e baixa o estoque", async () => {
    const { p, token, variacaoId } = await pedidoPix();
    const r = await gerarPix(token, { ip: ipUnico() });
    if (!r.ok || !("qr" in r)) throw new Error("sem QR");
    falsa.pagarPix((await cobrancas(p.id))[0].tid!);
    expect(await conferirPixDoPedido(token)).toBe("pago");
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "pago", expiraEm: null, estorno: null });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 2, reservado: 0 });
    expect((await cobrancas(p.id))[0]).toMatchObject({ status: "pago" });
    expect(await historico(p.id)).toContain("Pix pago na Rede");
    // pedido pago: não gera outro QR
    expect(await gerarPix(token)).toEqual({ ok: false, erro: "Este pedido não está aguardando pagamento." });
  });

  it("antifraude em revisão: Pix pago deixa o pedido Em análise", async () => {
    const { p, token } = await pedidoPix({ revisao: true });
    await gerarPix(token, { ip: ipUnico() });
    falsa.pagarPix((await cobrancas(p.id))[0].tid!);
    await conferirPixDoPedido(token);
    expect((await pedidoAtual(p.id)).status).toBe("em_analise");
  });

  it("aviso da Rede: só marca pago depois de consultar; aviso falso ou desconhecido não faz nada", async () => {
    const { p, token } = await pedidoPix();
    await gerarPix(token, { ip: ipUnico() });
    const tid = (await cobrancas(p.id))[0].tid!;
    // aviso antes de pagar (ou falso): a consulta diz pendente
    expect((await aviso({ events: ["PV.UPDATE_TRANSACTION_PIX"], data: { id: tid } })).status).toBe(200);
    expect((await pedidoAtual(p.id)).status).toBe("aguardando_pagamento");
    expect((await aviso({ events: ["PV.UPDATE_TRANSACTION_PIX"], data: { id: "000000000000" } })).status).toBe(200);
    expect((await aviso("lixo")).status).toBe(400);
    falsa.pagarPix(tid);
    expect((await aviso({ events: ["PV.UPDATE_TRANSACTION_PIX"], data: { id: tid } })).status).toBe(200);
    expect((await pedidoAtual(p.id)).status).toBe("pago");
  });

  it("aviso com chave configurada: sem a chave certa, 401", async () => {
    process.env.REDE_PIX_AVISO_CHAVE = "chave-do-aviso-123";
    try {
      expect((await aviso({ data: { id: "123456789" } })).status).toBe(401);
      expect((await aviso({ data: { id: "123456789" } }, { authorization: "chave-do-aviso-123" })).status).toBe(200);
    } finally {
      process.env.REDE_PIX_AVISO_CHAVE = "";
    }
  });

  it("rotina de cada minuto acha o Pix pago sem aviso", async () => {
    const { p, token } = await pedidoPix();
    await gerarPix(token, { ip: ipUnico() });
    falsa.pagarPix((await cobrancas(p.id))[0].tid!);
    await rotinaPix();
    expect((await pedidoAtual(p.id)).status).toBe("pago");
  });

  it("QR vencido sem pagamento: marca vencido e gera outro (P2)", async () => {
    const { p, token } = await pedidoPix();
    await gerarPix(token, { ip: ipUnico() });
    const [x] = await cobrancas(p.id);
    // o QR venceu na Rede
    falsa.estado.transacoes.find((t) => t.tid === x.tid)!.pix!.vence = horaDeBrasilia(new Date(Date.now() - 60_000));
    await db().update(schema.pagamentoPix).set({ venceEm: new Date(Date.now() - 60_000) }).where(eq(schema.pagamentoPix.id, x.id));
    expect(await conferirPixDoPedido(token)).toBe("vencido");
    expect((await cobrancas(p.id))[0]).toMatchObject({ status: "expirado", codigoRetorno: "3036" });
    const r = await gerarPix(token, { ip: ipUnico() });
    expect(r.ok && "qr" in r).toBe(true);
    const lista = await cobrancas(p.id);
    expect(lista.map((c) => [c.referencia, c.status])).toEqual([
      [`${p.numero}P2`, "pendente"],
      [`${p.numero}P1`, "expirado"],
    ]);
  });

  it("Pix pago depois de o pedido expirar: pedido cancelado com estorno pendente", async () => {
    const { p, token, variacaoId } = await pedidoPix();
    await gerarPix(token, { ip: ipUnico() });
    const tid = (await cobrancas(p.id))[0].tid!;
    await db().update(schema.pedido).set({ expiraEm: new Date(Date.now() - 1000) }).where(eq(schema.pedido.id, p.id));
    await expirarPedidos();
    expect((await pedidoAtual(p.id)).status).toBe("cancelado");
    falsa.pagarPix(tid);
    await rotinaPix();
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "cancelado", estorno: "pendente" });
    expect((await cobrancas(p.id))[0].status).toBe("pago");
    expect(await historico(p.id)).toContain("Devolva o valor ao cliente");
    // o estoque continua devolvido (o pedido não volta a valer)
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 3, reservado: 0 });
  });

  it("Rede recusa ou o Pix não está habilitado no PV: mensagem ao cliente e cobrança com erro", async () => {
    const { p, token } = await pedidoPix();
    falsa.estado.modoPix = "recusar";
    expect(await gerarPix(token, { ip: ipUnico() })).toEqual({ ok: false, erro: "Não conseguimos gerar o Pix agora. Tente de novo em instantes." });
    falsa.estado.modoPix = "sem_permissao";
    expect(await gerarPix(token, { ip: ipUnico() })).toMatchObject({ ok: false, erro: expect.stringContaining("indisponível") });
    expect((await cobrancas(p.id)).map((c) => c.status)).toEqual(["erro", "erro"]);
    falsa.estado.modoPix = "gerar";
    const r = await gerarPix(token, { ip: ipUnico() });
    expect(r.ok && "qr" in r).toBe(true);
    expect((await cobrancas(p.id))[0].referencia).toBe(`${p.numero}P3`);
  });

  it("sem REDE_PIX=sim, o Pix fica indisponível; token desconhecido não acha pedido", async () => {
    const { token } = await pedidoPix();
    process.env.REDE_PIX = "";
    expect(await gerarPix(token)).toMatchObject({ ok: false, erro: expect.stringContaining("indisponível") });
    process.env.REDE_PIX = "sim";
    expect(await gerarPix("x".repeat(32))).toEqual({ ok: false, erro: "Pedido não encontrado." });
  });
});
