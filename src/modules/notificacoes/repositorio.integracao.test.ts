import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema } from "@/db";
import { avancarPedido } from "@/modules/expedicao/repositorio";
import { MOTIVO_EXPIRADO } from "@/modules/pedidos";
import { salvarForma } from "@/modules/pedidos/frete";
import { adicionarItem, cancelarPedido, carrinhoParaVoltar, confirmarPagamento, criarCarrinho, criarPedido, vincularCarrinho } from "@/modules/pedidos/repositorio";
import { db } from "@/test/apoio";
import { admin, cpf, ctx, entrada, formaTabela, ipUnico, novoProduto, unico } from "@/test/loja";
import type { EmailAviso } from "./regras";
import { ligarAvisoEmail, obterConfigNotificacoes, recuperacoes, rotinaNotificacoes, salvarTextosAviso, type EnviarAviso } from "./repositorio";

type Enviado = { para: string; e: EmailAviso };
const enviados: Enviado[] = [];
const falso: EnviarAviso = async (para, e) => {
  enviados.push({ para, e });
  return { bloqueado: false };
};
// o banco de teste tem pedidos de outros arquivos: limite alto e filtro pelo número do pedido
const rodar = (enviar: EnviarAviso = falso) => rotinaNotificacoes({ enviar, limite: 1000 });
const doPedido = (n: number) => enviados.filter((x) => x.e.assunto.includes(`#${n} `));
const paraQuem = (email: string) => enviados.filter((x) => x.para === email);
const linhas = (pedidoId: string) => db().select().from(schema.notificacao).where(eq(schema.notificacao.pedidoId, pedidoId));
const minutos = (m: number) => new Date(Date.now() + m * 60_000);

async function novoPedido(o: { forma?: "pix" | "cartao" | "retirada"; retirada?: boolean; documento?: string } = {}) {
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
  const r = await criarPedido(car, await entrada(car, formaId, { forma: o.forma ?? "pix", ...(o.documento ? { documento: o.documento } : {}) }), { ip: ipUnico(), navegador: "Mozilla/5.0 Teste" });
  if (!r.ok) throw new Error(r.erro);
  const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.numero, r.numero));
  return { p, u, quem: { id: u.id, nome: u.nome } };
}
async function pedidoPago() {
  const x = await novoPedido();
  expect(await confirmarPagamento(x.p.id, "Pix recebido", { tipo: "sistema" })).toEqual({ ok: true, status: "pago" });
  return x;
}
async function pixPendente(pedidoId: string, numero: number, criadoHaMin: number, venceEmMin: number) {
  await db()
    .insert(schema.pagamentoPix)
    .values({ pedidoId, referencia: `${numero}P${unico()}`, valorCentavos: 10_000, status: "pendente", copiaECola: "000201teste", venceEm: minutos(venceEmMin), criadoEm: minutos(-criadoHaMin) });
}

describe("avisos ao cliente por e-mail (Passo 24)", () => {
  it("pagamento aprovado e pedido enviado saem uma vez cada, com o link do pedido e o rastreio", async () => {
    const { p, quem } = await pedidoPago();
    await rodar();
    const [aprovado] = doPedido(p.numero);
    expect(doPedido(p.numero)).toHaveLength(1);
    expect(aprovado.para).toBe("ana@exemplo.com");
    expect(aprovado.e.titulo).toBe("Pagamento aprovado");
    expect(aprovado.e.paragrafos.join("\n")).toMatch(/2 × .+ · R\$\s?600,00/);
    expect(aprovado.e.botao?.url).toMatch(new RegExp(`/pedido/${p.token}$`));
    await rodar();
    expect(doPedido(p.numero)).toHaveLength(1);

    expect(await avancarPedido(p.id, "nf", { nf: "12345" }, quem)).toMatchObject({ ok: true });
    expect(await avancarPedido(p.id, "despachar", { transportadora: "Correios PAC", codigo: "AB123456789BR" }, quem)).toMatchObject({ ok: true, status: "enviado" });
    await rodar();
    await rodar();
    const [, saiu] = doPedido(p.numero);
    expect(doPedido(p.numero)).toHaveLength(2);
    expect(saiu.e.titulo).toBe("Seu pedido saiu");
    expect(saiu.e.paragrafos).toEqual(expect.arrayContaining(["Código de rastreio: AB123456789BR", "Nota fiscal: 12345"]));
    const ls = await linhas(p.id);
    expect(ls.map((l) => [l.evento, l.status, l.tentativas, l.canal]).sort()).toEqual([
      ["pagamento_aprovado", "enviado", 1, "email"],
      ["pedido_enviado", "enviado", 1, "email"],
    ]);
    expect(ls.every((l) => l.enviadoEm && l.clienteId === p.clienteId)).toBe(true);
  });

  it("lembrete do Pix: só depois de 10 min, só se ainda vale; Pix pago depois conta como recuperado", async () => {
    const a = await novoPedido();
    await pixPendente(a.p.id, a.p.numero, 12, 15);
    const cedo = await novoPedido();
    await pixPendente(cedo.p.id, cedo.p.numero, 3, 25);
    const vencendo = await novoPedido();
    await pixPendente(vencendo.p.id, vencendo.p.numero, 12, 2);
    await rodar();
    expect(doPedido(cedo.p.numero)).toHaveLength(0);
    expect(doPedido(vencendo.p.numero)).toHaveLength(0);
    const [lembrete] = doPedido(a.p.numero);
    expect(doPedido(a.p.numero)).toHaveLength(1);
    expect(lembrete.e.titulo).toBe("Falta só o Pix");
    expect(lembrete.e.paragrafos.join("\n")).toMatch(/o Pix de R\$\s?100,00 ainda não foi pago/);
    await rodar();
    expect(doPedido(a.p.numero)).toHaveLength(1);

    expect(await confirmarPagamento(a.p.id, "Pix recebido", { tipo: "sistema" })).toMatchObject({ ok: true });
    const r = await recuperacoes();
    const linha = r.linhas.find((l) => l.numero === a.p.numero);
    expect(linha).toMatchObject({ tipo: "pix", status: "enviado", recuperado: true, valorCentavos: a.p.totalCentavos, cliente: "Ana" });
    expect(r.resumo.recuperados).toBeGreaterThanOrEqual(1);
  });

  it("cancelado por falta de pagamento avisa; cancelado pela equipe não", async () => {
    const vencido = await novoPedido();
    expect(await cancelarPedido(vencido.p.id, MOTIVO_EXPIRADO, { tipo: "sistema" })).toEqual({ ok: true });
    const equipe = await novoPedido();
    expect(await cancelarPedido(equipe.p.id, "Cliente pediu para cancelar", { tipo: "usuario", u: equipe.quem, ctx })).toEqual({ ok: true });
    await rodar();
    expect(doPedido(vencido.p.numero).map((x) => x.e.titulo)).toEqual(["Seu pedido foi cancelado"]);
    expect(doPedido(equipe.p.numero)).toHaveLength(0);
  });

  it("recuperação do pedido cancelado: conta só pedido feito depois do aviso, não um que já existia", async () => {
    const doc = cpf();
    const antigo = await novoPedido({ documento: doc });
    const vencido = await novoPedido({ documento: doc });
    expect(await cancelarPedido(vencido.p.id, MOTIVO_EXPIRADO, { tipo: "sistema" })).toEqual({ ok: true });
    await rodar();
    expect(doPedido(vencido.p.numero)).toHaveLength(1);
    const linha = async () => (await recuperacoes()).linhas.find((l) => l.numero === vencido.p.numero);
    expect(await confirmarPagamento(antigo.p.id, "Pix recebido", { tipo: "sistema" })).toMatchObject({ ok: true });
    expect(await linha()).toMatchObject({ tipo: "expirado", recuperado: false, valorCentavos: null });
    const novo = await novoPedido({ documento: doc });
    expect(await confirmarPagamento(novo.p.id, "Pix recebido", { tipo: "sistema" })).toMatchObject({ ok: true });
    expect(await linha()).toMatchObject({ tipo: "expirado", recuperado: true, valorCentavos: novo.p.totalCentavos });
  });

  it("pagar na retirada: reserva logo depois do pedido, sem 'pagamento aprovado', e pronto para retirar", async () => {
    const { p, quem } = await novoPedido({ forma: "retirada", retirada: true });
    await rodar();
    expect(doPedido(p.numero).map((x) => x.e.titulo)).toEqual(["Seu pedido está reservado"]);
    expect(doPedido(p.numero)[0].e.paragrafos.join("\n")).toMatch(/Venha à loja até \d{2}\/\d{2} às \d{2}:\d{2}/);
    expect(await confirmarPagamento(p.id, "Pago no balcão", { tipo: "sistema" })).toMatchObject({ ok: true, status: "pago" });
    expect(await avancarPedido(p.id, "nf", { nf: "777" }, quem)).toMatchObject({ ok: true });
    expect(await avancarPedido(p.id, "pronto", {}, quem)).toMatchObject({ ok: true });
    await rodar();
    expect(doPedido(p.numero).map((x) => x.e.titulo)).toEqual(["Seu pedido está reservado", "Pode vir buscar"]);
  });

  it("falha no envio: grava o erro sem o e-mail, tenta de novo depois de 5 min e conta a tentativa", async () => {
    const { p } = await pedidoPago();
    const quebrado: EnviarAviso = async (para, e) => {
      if (e.assunto.includes(`#${p.numero} `)) throw new Error(`550 5.1.1 <${para}>: Recipient address rejected`);
      return falso(para, e);
    };
    // a rotina para no primeiro erro; roda até chegar no pedido deste teste
    for (let i = 0; i < 5 && !(await linhas(p.id)).length; i++) await rodar(quebrado);
    let [l] = await linhas(p.id);
    expect(l).toMatchObject({ status: "erro", tentativas: 1, erro: "550 5.1.1 <[e-mail]>: Recipient address rejected", enviadoEm: null });
    await rodar();
    expect(doPedido(p.numero)).toHaveLength(0);
    await db().update(schema.notificacao).set({ atualizadoEm: minutos(-6) }).where(eq(schema.notificacao.id, l.id));
    await rodar();
    [l] = await linhas(p.id);
    expect(l).toMatchObject({ status: "enviado", tentativas: 2, erro: null });
    expect(doPedido(p.numero)).toHaveLength(1);
  });

  it("aviso desligado no painel não sai (e fica na auditoria); religado, sai o que aconteceu nas últimas 24 h", async () => {
    const u = await admin();
    await ligarAvisoEmail("pagamento_aprovado", false, u, ctx);
    try {
      const { p } = await pedidoPago();
      await rodar();
      expect(doPedido(p.numero)).toHaveLength(0);
      const [aud] = await db()
        .select()
        .from(schema.auditoria)
        .where(and(eq(schema.auditoria.acao, "notificacoes.email"), eq(schema.auditoria.usuarioId, u.id)));
      expect(aud.descricao).toBe('Desligou o e-mail "Pagamento aprovado"');
      await ligarAvisoEmail("pagamento_aprovado", true, u, ctx);
      await rodar();
      expect(doPedido(p.numero)).toHaveLength(1);
    } finally {
      await ligarAvisoEmail("pagamento_aprovado", true, u, ctx);
    }
  });

  it("texto personalizado vai no e-mail, não apaga o automático, fica na auditoria e não mexe no liga/desliga", async () => {
    const u = await admin();
    await salvarTextosAviso("pagamento_aprovado", { assunto: "Pedido #{numero} confirmado, {nome}! ", titulo: "", botao: "Ver meu pedido", extra: "Dúvidas? Chame no WhatsApp.\n\n\n\nBoa pedalada!" }, u, ctx);
    try {
      expect((await obterConfigNotificacoes()).email.pagamento_aprovado).toBe(true);
      const { p } = await pedidoPago();
      await rodar();
      const [e] = doPedido(p.numero);
      expect(e.e.assunto).toBe(`Pedido #${p.numero} confirmado, Ana!`);
      expect(e.e.titulo).toBe("Pagamento aprovado");
      expect(e.e.botao?.texto).toBe("Ver meu pedido");
      expect(e.e.paragrafos.join("\n")).toMatch(/2 × .+ · R\$\s?600,00/);
      expect(e.e.paragrafos.slice(-2)).toEqual(["Dúvidas? Chame no WhatsApp.", "Boa pedalada!"]);
      const [aud] = await db()
        .select()
        .from(schema.auditoria)
        .where(and(eq(schema.auditoria.acao, "notificacoes.texto"), eq(schema.auditoria.usuarioId, u.id)));
      expect(aud.descricao).toBe('Mudou o texto do e-mail "Pagamento aprovado": assunto, texto do botão, mensagem da loja');
      // desligar e religar não perde o texto
      await ligarAvisoEmail("pagamento_aprovado", false, u, ctx);
      await ligarAvisoEmail("pagamento_aprovado", true, u, ctx);
      expect((await obterConfigNotificacoes()).textos.pagamento_aprovado?.botao).toBe("Ver meu pedido");
    } finally {
      await salvarTextosAviso("pagamento_aprovado", {}, u, ctx);
      await ligarAvisoEmail("pagamento_aprovado", true, u, ctx);
    }
    expect((await obterConfigNotificacoes()).textos.pagamento_aprovado).toBeUndefined();
  });

  it("carrinho: só cliente que aceitou ofertas, depois de 1 h, uma vez a cada 7 dias; o link abre o carrinho", async () => {
    const u = await admin();
    const { variacaoId } = await novoProduto(u, { preco: 5_000, estoque: 3 });
    const novoCliente = async (marketingEmail: boolean) => {
      const email = `carrinho-${unico()}@exemplo.com`;
      const [c] = await db().insert(schema.cliente).values({ tipo: "pf", documento: cpf(), nome: "Bruno Lima", email, whatsapp: "48999990001", marketingEmail }).returning({ id: schema.cliente.id });
      return { id: c.id, email };
    };
    const carrinhoDe = async (clienteId: string | null, paradoHaMin: number) => {
      const car = await criarCarrinho();
      expect((await adicionarItem(car, variacaoId, 1)).ok).toBe(true);
      if (clienteId) await vincularCarrinho(car, clienteId);
      await db().update(schema.carrinho).set({ atualizadoEm: minutos(-paradoHaMin) }).where(eq(schema.carrinho.id, car));
      return car;
    };
    const aceitou = await novoCliente(true);
    const recusou = await novoCliente(false);
    const recente = await novoCliente(true);
    const car = await carrinhoDe(aceitou.id, 90);
    await carrinhoDe(recusou.id, 90);
    await carrinhoDe(recente.id, 20);
    const visitante = await carrinhoDe(null, 90);

    await rodar();
    expect(paraQuem(recusou.email)).toHaveLength(0);
    expect(paraQuem(recente.email)).toHaveLength(0);
    const [m] = paraQuem(aceitou.email);
    expect(paraQuem(aceitou.email)).toHaveLength(1);
    expect(m.e.titulo).toBe("Esqueceu alguma coisa?");
    expect(m.e.paragrafos.join("\n")).toContain("1 × ");
    expect(m.e.botao?.url).toMatch(new RegExp(`/carrinho/voltar/${car}$`));

    // mexeu no carrinho de novo e abandonou: dentro de 7 dias não recebe outro
    await db().update(schema.carrinho).set({ atualizadoEm: minutos(-70) }).where(eq(schema.carrinho.id, car));
    await rodar();
    expect(paraQuem(aceitou.email)).toHaveLength(1);

    expect(await carrinhoParaVoltar(car)).toBe(true);
    expect(await carrinhoParaVoltar(visitante)).toBe(false);
    expect(await carrinhoParaVoltar("nao-e-uuid")).toBe(false);

    const r = await recuperacoes();
    expect(r.linhas.find((l) => l.tipo === "carrinho" && l.cliente === "Bruno" && !l.recuperado)).toBeTruthy();
  });
});
