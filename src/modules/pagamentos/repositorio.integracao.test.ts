import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { schema } from "@/db";
import { adicionarItem, criarCarrinho, criarPedido, decidirPedido, expirarPedidos } from "@/modules/pedidos/repositorio";
import * as trocas from "@/modules/trocas/repositorio";
import { auditoriaDe, db } from "@/test/apoio";
import { admin, cpf, ctx, endereco, entrada, estoqueDe, formaTabela, ipUnico, novoProduto, unico } from "@/test/loja";
import { redeFalsa } from "@/test/rede-falsa";
import { esquecerToken } from "./rede";
import { cartaoEstornavel, estornarNoCartao, estornarPedidoNaRede, pagarComCartao, pagarComDoisCartoes, retornoDoBanco, rotinaCartoes, situacaoDoCartao } from "./repositorio";

/* Cartão pela Rede (Passo 17) contra a Rede falsa: autorização sem captura, 3DS, antifraude, captura e cancelamento. */
const PV = `pv${Date.now()}`;
const TOKEN = `segredo${Date.now()}Rede`;
const falsa = redeFalsa({ pv: PV, token: TOKEN });
const NUMERO = "5448280000000007";
const antes: Record<string, string | undefined> = {};

beforeAll(async () => {
  await falsa.iniciar();
  const env = { REDE_PV: PV, REDE_TOKEN: TOKEN, REDE_TOKEN_URL: `${falsa.url}/oauth2/token`, REDE_API_URL: `${falsa.url}/v2/transactions`, REDE_3DS: "", REDE_AMBIENTE: "" };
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
  Object.assign(falsa.estado, { modo: "aprovar", falharCaptura: 0, falharCancelamento: 0, falharConsulta: 0 });
});

function comprador(o: { revisao?: boolean } = {}) {
  const k = unico();
  const email = o.revisao ? `xk7q2pz9@${k}.mailinator.com` : `bruno.lima@${k}.com.br`;
  return { contato: { nome: "Bruno Lima", documento: cpf(), email, whatsapp: `489${String(Date.now()).slice(-8)}` }, endereco: { ...endereco, numero: k }, aparelho: `cc${k}`.padEnd(22, "z").slice(0, 22) };
}

async function pedidoCartao(o: { revisao?: boolean; parcelas?: number } = {}) {
  const u = await admin();
  const formaId = await formaTabela(u);
  const prod = await novoProduto(u, { preco: 100_000, estoque: 3 });
  const car = await criarCarrinho();
  await adicionarItem(car, prod.variacaoId, 1);
  const c = comprador(o);
  const r = await criarPedido(car, await entrada(car, formaId, { forma: "cartao", parcelas: o.parcelas ?? 3, contato: c.contato, endereco: c.endereco }), { ip: ipUnico(), aparelho: c.aparelho });
  if (!r.ok) throw new Error(r.erro);
  const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.token, r.token));
  return { p, variacaoId: prod.variacaoId, token: r.token };
}

const cartao = (o: Partial<{ numero: string; titular: string; cvv: string }> = {}) => ({ cartao: { numero: o.numero ?? NUMERO, cvv: o.cvv ?? "123", mes: "12", ano: "30", titular: o.titular ?? "BRUNO LIMA" }, aparelho: { screenWidth: 1440, screenHeight: 900 } });
const pagar = (token: string, o?: Parameters<typeof cartao>[0]) => pagarComCartao(token, cartao(o), { ip: ipUnico(), navegador: "Mozilla/5.0 (teste)" });
const pedidoAtual = async (id: string) => (await db().select().from(schema.pedido).where(eq(schema.pedido.id, id)))[0];
/** na ordem das tentativas (as 2 partes de uma cobrança têm o mesmo criadoEm) */
const pagamentos = async (id: string) => (await db().select().from(schema.pagamento).where(eq(schema.pagamento.pedidoId, id))).sort((a, b) => Number(a.referencia.split("-").pop()) - Number(b.referencia.split("-").pop()));
const ultimaAnalise = async (id: string) => (await db().select().from(schema.analiseRisco).where(eq(schema.analiseRisco.pedidoId, id)).orderBy(desc(schema.analiseRisco.criadoEm)).limit(1))[0];
const historico = async (id: string) => (await db().select().from(schema.pedidoHistorico).where(eq(schema.pedidoHistorico.pedidoId, id))).map((h) => h.motivo).join("\n");
const logs = async (id: string) => JSON.stringify(await db().select().from(schema.integracaoLog).where(and(eq(schema.integracaoLog.servico, "rede"), eq(schema.integracaoLog.pedidoId, id))));
const daqui = (min: number) => new Date(Date.now() + min * 60_000);

describe("cartão pela Rede", () => {
  it("aprovado sem 3DS: autoriza sem capturar, antifraude aprova, vira Pago e captura; nada do cartão fica guardado", async () => {
    const { p, variacaoId, token } = await pedidoCartao({ parcelas: 3 });
    expect(await pagar(token)).toEqual({ ok: true, status: "pago" });
    expect(falsa.estado.ultimoCorpo).toMatchObject({ capture: false, kind: "credit", amount: p.totalCentavos, installments: 3, reference: `${p.numero}-1` });
    const t = falsa.transacao(`${p.numero}-1`)!;
    expect(t.status).toBe("captured");
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "pago", expiraEm: null });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 2, reservado: 0 });
    const [pg] = await pagamentos(p.id);
    expect(pg).toMatchObject({ status: "capturado", bin: "544828", final: "0007", titularConfere: true, tresDS: false, tid: t.tid, nsu: "123456", autorizacao: "AUT001", parcelas: 3 });
    expect(pg.capturadoEm).not.toBeNull();
    // o cartão entra na rede de vínculos só como 6 primeiros + 4 últimos
    const vinc = await db().select().from(schema.vinculo).where(and(eq(schema.vinculo.pedidoId, p.id), eq(schema.vinculo.tipo, "cartao")));
    expect(vinc.map((v) => v.valor)).toEqual(["544828|0007"]);
    const h = await historico(p.id);
    expect(h).toContain("Cartão autorizado na Rede");
    expect(h).toContain("Pagamento capturado na Rede");
    // nenhum lugar guarda o número, o CVV ou o nome impresso
    const tudo = JSON.stringify([await pagamentos(p.id), h, await logs(p.id), await ultimaAnalise(p.id)]);
    expect(tudo).not.toContain(NUMERO);
    expect(tudo).not.toContain("BRUNO LIMA");
    expect(tudo).not.toContain(TOKEN);
    // pago não aceita outro cartão
    expect(await pagar(token)).toMatchObject({ ok: false, erro: "Este pedido não está aguardando pagamento." });
  });

  it("3DS: manda ao banco, confere na volta e a autenticação reduz a nota", async () => {
    falsa.estado.modo = "3ds";
    const { p, token } = await pedidoCartao();
    const r = await pagar(token);
    expect(r).toMatchObject({ ok: true, status: "autenticar", url: expect.stringContaining("/banco/") });
    expect(falsa.estado.ultimoCorpo).toMatchObject({ threeDSecure: { threeDIndicator: "2", device: { screenWidth: 1440 } } });
    expect((await situacaoDoCartao(token)).emCurso).toBe(true);
    // enquanto espera o banco, não começa outra cobrança
    expect(await pagar(token)).toMatchObject({ ok: false, erro: expect.stringContaining("em andamento") });
    const [pg] = await pagamentos(p.id);
    expect(pg.status).toBe("autenticando");
    falsa.autenticar(pg.tid!, true);
    await retornoDoBanco(token, "ok", [0]);
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "pago" });
    expect((await pagamentos(p.id))[0]).toMatchObject({ status: "capturado", tresDS: true });
    expect((await ultimaAnalise(p.id)).sinais).toContainEqual(expect.objectContaining({ codigo: "autenticado_3ds" }));
    expect(await historico(p.id)).toContain("com autenticação do banco (3DS)");
  });

  it("3DS que falha: nada cobrado, o cliente vê o motivo e pode tentar de novo", async () => {
    falsa.estado.modo = "3ds";
    const { p, token } = await pedidoCartao();
    await pagar(token);
    const [pg] = await pagamentos(p.id);
    falsa.autenticar(pg.tid!, false);
    await retornoDoBanco(token, "falha", [0]);
    expect((await pagamentos(p.id))[0]).toMatchObject({ status: "recusado", codigoRetorno: "1" });
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "aguardando_pagamento" });
    expect(await historico(p.id)).toContain("3DS 203");
    const s = await situacaoDoCartao(token);
    expect(s).toMatchObject({ emCurso: false, tentativasRestantes: 4, ultimaRecusa: expect.stringContaining("Nada foi cobrado") });
    falsa.estado.modo = "aprovar";
    expect(await pagar(token)).toEqual({ ok: true, status: "pago" });
    expect((await pagamentos(p.id)).map((x) => x.referencia)).toEqual([`${p.numero}-1`, `${p.numero}-2`]);
  });

  it("recusas: mensagem ao cliente, recusa por parcelas e limite de tentativas por pedido", async () => {
    const { p, token } = await pedidoCartao({ parcelas: 6 });
    falsa.estado.modo = "recusar";
    expect(await pagar(token)).toEqual({ ok: false, erro: expect.stringContaining("não foi autorizado") });
    falsa.estado.modo = "parcelas";
    expect(await pagar(token)).toEqual({ ok: false, erro: expect.stringContaining("6x") });
    expect((await pagamentos(p.id))[1]).toMatchObject({ status: "recusado", recusaParcelas: true });
    falsa.estado.modo = "recusar";
    // cartões diferentes a cada tentativa: o antifraude conta
    for (const n of ["4111111111111111", "4012001037141112", "5555555555554444"]) await pagar(token, { numero: n });
    expect(await pagar(token)).toEqual({ ok: false, erro: expect.stringContaining("Limite de tentativas") });
    expect(await pagamentos(p.id)).toHaveLength(5);
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "aguardando_pagamento" });
    expect(await historico(p.id)).toContain("Cartão recusado pelo número de parcelas (6x)");
  });

  it("cartão inválido não chega à Rede", async () => {
    const { p, token } = await pedidoCartao();
    const chamadas = falsa.estado.chamadas.length;
    expect(await pagar(token, { numero: "5448280000000008" })).toEqual({ ok: false, erro: "Número do cartão inválido." });
    expect(falsa.estado.chamadas.length).toBe(chamadas);
    expect(await pagamentos(p.id)).toHaveLength(0);
  });

  it("revisão: fica Em análise com a autorização segura; aprovar na fila captura", async () => {
    const u = await admin();
    const { p, variacaoId, token } = await pedidoCartao({ revisao: true });
    expect(await pagar(token)).toEqual({ ok: true, status: "em_analise" });
    const t = falsa.transacao(`${p.numero}-1`)!;
    expect(t.status).toBe("approved");
    expect((await pagamentos(p.id))[0].status).toBe("autorizado");
    // a rotina não mexe em pedido em análise
    await rotinaCartoes(daqui(5));
    expect(t.status).toBe("approved");
    expect(await decidirPedido(p.id, "aprovar", "", u, ctx)).toMatchObject({ ok: true, status: "pago" });
    expect(t.status).toBe("captured");
    expect((await pagamentos(p.id))[0].status).toBe("capturado");
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 2, reservado: 0 });
  });

  it("revisão: recusar na fila cancela a autorização, sem estorno pendente", async () => {
    const u = await admin();
    const { p, variacaoId, token } = await pedidoCartao({ revisao: true });
    await pagar(token);
    expect(await decidirPedido(p.id, "recusar", "dados não conferem", u, ctx)).toMatchObject({ ok: true, status: "cancelado" });
    expect(falsa.transacao(`${p.numero}-1`)!.status).toBe("canceled");
    expect((await pagamentos(p.id))[0]).toMatchObject({ status: "cancelado" });
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "cancelado", estorno: null });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 3, reservado: 0 });
    const h = await historico(p.id);
    expect(h).toContain("a autorização do cartão é cancelada na Rede");
    expect(h).toContain("nada foi cobrado");
  });

  it("titular diferente do comprador pesa na nota", async () => {
    const { p, token } = await pedidoCartao();
    await pagar(token, { titular: "CARLOS PEREIRA" });
    expect((await pagamentos(p.id))[0].titularConfere).toBe(false);
    expect((await ultimaAnalise(p.id)).sinais).toContainEqual(expect.objectContaining({ codigo: "titular_diferente" }));
  });

  it("captura que falha fica autorizada e a rotina tenta de novo", async () => {
    const { p, token } = await pedidoCartao();
    falsa.estado.falharCaptura = 1;
    expect(await pagar(token)).toEqual({ ok: true, status: "pago" });
    expect((await pagamentos(p.id))[0]).toMatchObject({ status: "autorizado", tentativasAcerto: 1 });
    expect(await logs(p.id)).toContain("Captura falhou");
    // antes da hora marcada não tenta
    await rotinaCartoes(daqui(1));
    expect((await pagamentos(p.id))[0].status).toBe("autorizado");
    await rotinaCartoes(daqui(3));
    expect((await pagamentos(p.id))[0].status).toBe("capturado");
    expect(falsa.transacao(`${p.numero}-1`)!.status).toBe("captured");
  });

  it("cancelamento que nunca sai vira estorno pendente para a equipe", async () => {
    const u = await admin();
    const { p, token } = await pedidoCartao({ revisao: true });
    await pagar(token);
    falsa.estado.falharCancelamento = 99;
    // a decisão tenta na hora (1ª) e a rotina refaz até a 6ª
    await decidirPedido(p.id, "recusar", "golpe", u, ctx);
    expect((await pagamentos(p.id))[0].tentativasAcerto).toBe(1);
    for (let i = 1; i <= 5; i++) await rotinaCartoes(daqui(70 * i));
    expect((await pagamentos(p.id))[0]).toMatchObject({ status: "autorizado", tentativasAcerto: 6 });
    expect(await pedidoAtual(p.id)).toMatchObject({ estorno: "pendente" });
    expect(await historico(p.id)).toContain("Cancele no portal da Rede");
    falsa.estado.falharCancelamento = 0;
    await rotinaCartoes(daqui(70 * 8));
    expect((await pagamentos(p.id))[0].status).toBe("cancelado");
  });

  it("autenticação aberta quando o pedido expira: a aprovação que chega depois é cancelada", async () => {
    falsa.estado.modo = "3ds";
    const { p, variacaoId, token } = await pedidoCartao();
    await pagar(token);
    // a reserva foi esticada para a autenticação no banco
    expect((await pedidoAtual(p.id)).expiraEm!.getTime()).toBeGreaterThan(daqui(19).getTime());
    await db().update(schema.pedido).set({ expiraEm: new Date(Date.now() - 1000) }).where(eq(schema.pedido.id, p.id));
    await expirarPedidos();
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 3, reservado: 0 });
    const [pg] = await pagamentos(p.id);
    falsa.autenticar(pg.tid!, true);
    await retornoDoBanco(token, "ok", [0]);
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "cancelado" });
    expect((await pagamentos(p.id))[0].status).toBe("cancelado");
    expect(falsa.transacao(`${p.numero}-1`)!.status).toBe("canceled");
  });

  it("3DS abandonado: depois de 20 minutos a rotina encerra (nada cobrado)", async () => {
    falsa.estado.modo = "3ds";
    const { p, token } = await pedidoCartao();
    await pagar(token);
    await rotinaCartoes(daqui(5));
    expect((await pagamentos(p.id))[0].status).toBe("autenticando");
    await rotinaCartoes(daqui(21));
    expect((await pagamentos(p.id))[0].status).toBe("abandonado");
    expect((await situacaoDoCartao(token)).ultimaRecusa).toContain("não foi concluída");
  });

  it("sem resposta da Rede: fica 'verificando' e a rotina acha a aprovação pela referência", async () => {
    falsa.estado.modo = "sem_resposta";
    const { p, token } = await pedidoCartao();
    expect(await pagar(token)).toEqual({ ok: true, status: "verificando" });
    expect((await pagamentos(p.id))[0].status).toBe("desconhecido");
    falsa.estado.modo = "aprovar";
    await rotinaCartoes(daqui(2));
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "pago" });
    expect((await pagamentos(p.id))[0].status).toBe("capturado");
  });

  it("token vencido renova sozinho; credencial errada deixa o cartão indisponível sem vazar o segredo", async () => {
    for (const t of falsa.estado.tokensEmitidos) falsa.estado.tokensVencidos.add(t);
    const a = await pedidoCartao();
    expect(await pagar(a.token)).toEqual({ ok: true, status: "pago" });

    process.env.REDE_TOKEN = "errado";
    esquecerToken();
    try {
      const { p, token } = await pedidoCartao();
      expect(await pagar(token)).toEqual({ ok: false, erro: expect.stringContaining("indisponível") });
      expect((await pagamentos(p.id))[0].status).toBe("erro");
      const l = await logs(p.id);
      expect(l).toContain("HTTP 401");
      expect(l).not.toContain("errado");
      expect(l).not.toContain(TOKEN);
    } finally {
      process.env.REDE_TOKEN = TOKEN;
      esquecerToken();
    }
  });

  it("sem PV e token o cartão fica indisponível", async () => {
    const { token } = await pedidoCartao();
    process.env.REDE_PV = "";
    try {
      expect((await situacaoDoCartao(token)).disponivel).toBe(false);
      expect(await pagar(token)).toMatchObject({ ok: false, erro: expect.stringContaining("indisponível") });
    } finally {
      process.env.REDE_PV = PV;
    }
  });
});

describe("estorno no cartão já capturado", () => {
  it("parcial e depois o resto; não passa do valor; recusa da Rede não conta", async () => {
    const u = await admin();
    const { p, token } = await pedidoCartao();
    await pagar(token);
    const quem = { id: u.id, nome: u.nome };
    const t = falsa.transacao(`${p.numero}-1`)!;
    expect(await estornarNoCartao(p.id, 3_000, "peça devolvida", quem)).toEqual({ ok: true, final: "0007" });
    expect(t.estornado).toBe(3_000);
    expect((await pagamentos(p.id))[0].estornadoCentavos).toBe(3_000);
    expect(await cartaoEstornavel(p.id)).toMatchObject({ final: "0007", disponivelCentavos: p.totalCentavos - 3_000 });
    expect(await estornarNoCartao(p.id, p.totalCentavos, "demais", quem)).toMatchObject({ ok: false, erro: expect.stringContaining("até") });
    falsa.estado.falharCancelamento = 1;
    expect(await estornarNoCartao(p.id, 1_000, "rede fora", quem)).toMatchObject({ ok: false, erro: expect.stringContaining("Rede não fez o estorno") });
    expect((await pagamentos(p.id))[0].estornadoCentavos).toBe(3_000);
    expect(await estornarNoCartao(p.id, p.totalCentavos - 3_000, "resto", quem)).toMatchObject({ ok: true });
    expect(t.status).toBe("canceled");
    expect(await cartaoEstornavel(p.id)).toMatchObject({ disponivelCentavos: 0 });
    const h = await historico(p.id);
    // a moeda vem com espaço não separável (toLocaleString)
    expect(h).toMatch(/Estorno de R\$\s30,00 no cartão \(final 0007\) pela Rede: peça devolvida/);
    expect(await logs(p.id)).toMatch(/Estorno de R\$\s30,00/);
  });

  it("estorno pendente de pedido pago no cartão: a Rede devolve, marca feito e audita", async () => {
    const u = await admin();
    const { p, token } = await pedidoCartao();
    await pagar(token);
    // recusado depois de pago (ex.: chargeback avisado); o pedido fica com estorno pendente
    await db().update(schema.pedido).set({ status: "cancelado", estorno: "pendente" }).where(eq(schema.pedido.id, p.id));
    expect(await estornarPedidoNaRede(p.id, u, ctx)).toEqual({ ok: true });
    expect(await pedidoAtual(p.id)).toMatchObject({ estorno: "feito" });
    expect((await pagamentos(p.id))[0].estornadoCentavos).toBe(p.totalCentavos);
    expect(falsa.transacao(`${p.numero}-1`)!.status).toBe("canceled");
    expect(await auditoriaDe(u.id)).toContain("pedido.estorno");
    expect(await estornarPedidoNaRede(p.id, u, ctx)).toMatchObject({ ok: false, erro: expect.stringContaining("não tem estorno pendente") });
  });

  it("estorno pendente com a autorização ainda aberta (cancelamento que não saiu): cancela", async () => {
    const u = await admin();
    const { p, token } = await pedidoCartao({ revisao: true });
    await pagar(token);
    await db().update(schema.pedido).set({ status: "cancelado", estorno: "pendente" }).where(eq(schema.pedido.id, p.id));
    expect(await estornarPedidoNaRede(p.id, u, ctx)).toEqual({ ok: true });
    expect((await pagamentos(p.id))[0].status).toBe("cancelado");
    expect(falsa.transacao(`${p.numero}-1`)!.status).toBe("canceled");
  });

  it("Pix não estorna pela Rede", async () => {
    const u = await admin();
    const { p } = await pedidoCartao();
    await db().update(schema.pedido).set({ status: "cancelado", estorno: "pendente", formaPagamento: "pix" }).where(eq(schema.pedido.id, p.id));
    expect(await estornarPedidoNaRede(p.id, u, ctx)).toMatchObject({ ok: false, erro: expect.stringContaining("no banco") });
    expect(await pedidoAtual(p.id)).toMatchObject({ estorno: "pendente" });
  });

  it("devolução (troca) concluída com estorno no cartão pela Rede", async () => {
    const u = await admin();
    const quem = { id: u.id, nome: u.nome };
    const { p, token } = await pedidoCartao();
    await pagar(token);
    await db().update(schema.pedido).set({ status: "entregue" }).where(eq(schema.pedido.id, p.id));
    const [item] = await db().select().from(schema.pedidoItem).where(eq(schema.pedidoItem.pedidoId, p.id));
    const motivoId = (await trocas.listarMotivos(true))[0].id;
    const semAviso: trocas.Aviso = async () => {};
    const r = await trocas.abrirPeloPainel(p.numero, { tipo: "devolucao", motivoId, descricao: "", itens: [{ pedidoItemId: item.id, qtd: 1 }] }, quem, {}, semAviso);
    if (!r.ok) throw new Error(r.erro);
    // antes de receber a peça, não oferece nem estorna
    expect((await trocas.detalheTroca(r.id))?.cartao).toBeNull();
    expect(await trocas.concluir(r.id, { resolucao: "estorno", creditoCentavos: 1_000, estornoFeito: false, noCartao: true }, quem, {}, semAviso)).toMatchObject({ ok: false });
    expect(falsa.transacao(`${p.numero}-1`)!.estornado ?? 0).toBe(0);
    await trocas.aprovar(r.id, { reversa: "", observacao: "" }, quem, {}, semAviso);
    const det = await trocas.detalheTroca(r.id);
    await trocas.receber(r.id, [det!.itens[0].id], quem, {}, semAviso);
    const recebida = await trocas.detalheTroca(r.id);
    expect(recebida?.cartao).toMatchObject({ final: "0007", disponivelCentavos: p.totalCentavos });
    const valor = recebida!.valorCentavos;
    expect(await trocas.concluir(r.id, { resolucao: "estorno", creditoCentavos: valor, estornoFeito: false, noCartao: true }, quem, {}, semAviso)).toMatchObject({ ok: true });
    expect(falsa.transacao(`${p.numero}-1`)!.estornado).toBe(valor);
    const fim = await trocas.detalheTroca(r.id);
    expect(fim).toMatchObject({ status: "concluida", resolucao: "estorno", creditoCentavos: valor });
    expect(fim!.historico.at(-1)?.observacao).toContain("no cartão (final 0007) pela Rede");
    expect(await auditoriaDe(u.id)).toContain("troca.estorno");
  });
});

describe("2 cartões no mesmo pedido (Passo 19)", () => {
  const OUTRO = "4111111111111111";
  const dois = (token: string, primeira = 30_000, o: { outro?: string } = {}) =>
    pagarComDoisCartoes(token, { cartoes: [cartao().cartao, cartao({ numero: o.outro ?? OUTRO }).cartao], primeiraCentavos: primeira, aparelho: { screenWidth: 1440 } }, { ip: ipUnico(), navegador: "Mozilla/5.0 (teste)" });
  beforeAll(() => {
    process.env.REDE_DOIS_CARTOES = "sim";
  });
  afterAll(() => {
    delete process.env.REDE_DOIS_CARTOES;
  });
  beforeEach(() => falsa.estado.modoPorFinal.clear());

  it("os dois aprovados: um só antifraude, Pago e as duas partes capturadas", async () => {
    const { p, token } = await pedidoCartao({ parcelas: 3 });
    expect(await dois(token)).toEqual({ ok: true, status: "pago" });
    const pgs = await pagamentos(p.id);
    expect(pgs.map((x) => [x.referencia, x.grupo, x.valorCentavos, x.parcelas, x.final, x.status])).toEqual([
      [`${p.numero}-1`, `${p.numero}-1`, 30_000, 3, "0007", "capturado"],
      [`${p.numero}-2`, `${p.numero}-1`, p.totalCentavos - 30_000, 3, "1111", "capturado"],
    ]);
    expect(falsa.transacao(`${p.numero}-1`)).toMatchObject({ valor: 30_000, status: "captured", capture: false });
    expect(falsa.transacao(`${p.numero}-2`)).toMatchObject({ valor: p.totalCentavos - 30_000, status: "captured", capture: false });
    const h = await historico(p.id);
    expect(h).toContain("2 cartões autorizados na Rede");
    expect(h.match(/Pagamento capturado na Rede/g)).toHaveLength(2);
    // os dois cartões entram na rede de vínculos; a análise do pagamento é uma só
    const vinc = await db().select().from(schema.vinculo).where(and(eq(schema.vinculo.pedidoId, p.id), eq(schema.vinculo.tipo, "cartao")));
    expect(vinc.map((v) => v.valor).sort()).toEqual(["411111|1111", "544828|0007"]);
    const analises = await db().select().from(schema.analiseRisco).where(and(eq(schema.analiseRisco.pedidoId, p.id), eq(schema.analiseRisco.momento, "pagamento")));
    expect(analises).toHaveLength(1);
    expect(JSON.stringify([pgs, h, await logs(p.id)])).not.toMatch(/5448280000000007|4111111111111111|BRUNO LIMA/);
  });

  it("2º recusado: a autorização do 1º é cancelada, nada é cobrado e dá para tentar de novo", async () => {
    falsa.estado.modoPorFinal.set("1111", "recusar");
    const { p, token } = await pedidoCartao();
    const r = await dois(token);
    expect(r).toMatchObject({ ok: false, erro: expect.stringContaining("2º cartão (final 1111)") });
    expect(r).toMatchObject({ erro: expect.stringContaining("desfeita") });
    expect(falsa.transacao(`${p.numero}-1`)!.status).toBe("canceled");
    expect((await pagamentos(p.id)).map((x) => x.status)).toEqual(["cancelado", "recusado"]);
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "aguardando_pagamento", estorno: null });
    expect(await situacaoDoCartao(token)).toMatchObject({ emCurso: false, tentativasRestantes: 4, ultimaRecusa: expect.stringContaining("2º cartão (final 1111)") });
    expect(await historico(p.id)).toContain("Autorização do cartão cancelada na Rede (final 0007)");
    // nova tentativa, com um cartão só
    expect(await pagar(token)).toEqual({ ok: true, status: "pago" });
  });

  it("1º recusado: o 2º nem vai para a Rede", async () => {
    falsa.estado.modoPorFinal.set("0007", "recusar");
    const { p, token } = await pedidoCartao();
    expect(await dois(token)).toMatchObject({ ok: false, erro: expect.stringContaining("1º cartão (final 0007)") });
    expect(falsa.transacao(`${p.numero}-2`)).toBeUndefined();
    expect((await pagamentos(p.id)).map((x) => x.status)).toEqual(["recusado", "cancelado"]);
  });

  it("cancelamento que falha é refeito pela rotina, mesmo com o pedido ainda aguardando", async () => {
    falsa.estado.modoPorFinal.set("1111", "recusar");
    falsa.estado.falharCancelamento = 1;
    const { p, token } = await pedidoCartao();
    expect(await dois(token)).toMatchObject({ ok: false });
    expect((await pagamentos(p.id))[0]).toMatchObject({ status: "autorizado", tentativasAcerto: 1 });
    // o cartão que ficou aberto não impede uma nova tentativa
    expect((await situacaoDoCartao(token)).emCurso).toBe(false);
    await rotinaCartoes(daqui(5));
    expect((await pagamentos(p.id))[0]).toMatchObject({ status: "cancelado" });
    expect(falsa.transacao(`${p.numero}-1`)!.status).toBe("canceled");
  });

  it("3DS nos dois: volta do 1º banco oferece o 2º; os dois confirmados viram Pago", async () => {
    falsa.estado.modo = "3ds";
    const { p, token } = await pedidoCartao();
    const r = await dois(token);
    expect(r).toMatchObject({ ok: true, status: "autenticar" });
    const [pg1, pg2] = await pagamentos(p.id);
    expect(r).toMatchObject({ url: expect.stringContaining(pg1.tid!) });
    expect([pg1.urlAutenticacao, pg2.urlAutenticacao?.includes(pg2.tid!)]).toEqual([null, true]);
    falsa.autenticar(pg1.tid!, true);
    await retornoDoBanco(token, "ok", [0], pg1.id);
    expect((await pagamentos(p.id)).map((x) => x.status)).toEqual(["autorizado", "autenticando"]);
    const s = await situacaoDoCartao(token);
    expect(s).toMatchObject({ emCurso: false, autenticar: { ordem: "2º", final: "1111", url: expect.stringContaining(pg2.tid!) }, pendentes: [] });
    falsa.autenticar(pg2.tid!, true);
    await retornoDoBanco(token, "ok", [0], pg2.id);
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "pago" });
    expect((await pagamentos(p.id)).map((x) => [x.status, x.tresDS, x.urlAutenticacao])).toEqual([
      ["capturado", true, null],
      ["capturado", true, null],
    ]);
    expect((await ultimaAnalise(p.id)).sinais).toContainEqual(expect.objectContaining({ codigo: "autenticado_3ds" }));
  });

  it("3DS: o 2º não é confirmado em 20 minutos e o 1º é cancelado", async () => {
    falsa.estado.modo = "3ds";
    const { p, token } = await pedidoCartao();
    await dois(token);
    const [pg1] = await pagamentos(p.id);
    falsa.autenticar(pg1.tid!, true);
    await retornoDoBanco(token, "ok", [0], pg1.id);
    await rotinaCartoes(daqui(25));
    expect((await pagamentos(p.id)).map((x) => x.status)).toEqual(["cancelado", "abandonado"]);
    expect(falsa.transacao(`${p.numero}-1`)!.status).toBe("canceled");
    expect((await situacaoDoCartao(token)).ultimaRecusa).toContain("2º cartão (final 1111): A autenticação no banco não foi concluída");
  });

  it("estorno passa de um cartão para o outro", async () => {
    const u = await admin();
    const quem = { id: u.id, nome: u.nome };
    const { p, token } = await pedidoCartao();
    await dois(token);
    const segundo = p.totalCentavos - 30_000;
    expect(await cartaoEstornavel(p.id)).toEqual({ final: "1111 e 0007", disponivelCentavos: p.totalCentavos });
    expect(await estornarNoCartao(p.id, segundo + 10_000, "devolução", quem)).toEqual({ ok: true, final: "1111 e 0007" });
    expect(falsa.transacao(`${p.numero}-2`)).toMatchObject({ estornado: segundo, status: "canceled" });
    expect(falsa.transacao(`${p.numero}-1`)).toMatchObject({ estornado: 10_000, status: "captured" });
    expect((await pagamentos(p.id)).map((x) => x.estornadoCentavos)).toEqual([10_000, segundo]);
    expect(await cartaoEstornavel(p.id)).toMatchObject({ disponivelCentavos: 20_000 });
  });

  it("valida antes de ir à Rede: mesmo cartão, valor fora do limite e recurso desligado", async () => {
    const { p, token } = await pedidoCartao();
    const n = falsa.estado.transacoes.length;
    expect(await dois(token, 30_000, { outro: NUMERO })).toMatchObject({ ok: false, erro: "Use dois cartões diferentes." });
    expect(await dois(token, 500)).toMatchObject({ ok: false, erro: expect.stringContaining("pelo menos") });
    expect(await dois(token, p.totalCentavos)).toMatchObject({ ok: false });
    delete process.env.REDE_DOIS_CARTOES;
    expect(await dois(token)).toMatchObject({ ok: false, erro: expect.stringContaining("não está disponível") });
    process.env.REDE_DOIS_CARTOES = "sim";
    expect(falsa.estado.transacoes).toHaveLength(n);
  });
});
