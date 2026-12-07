import { describe, expect, it } from "vitest";
import { and, desc, eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { schema } from "@/db";
import { adicionarItem, confirmarPagamento, criarCarrinho, criarPedido, decidirPedido, marcarEstornoFeito, pedidoPorToken } from "@/modules/pedidos/repositorio";
import { auditoriaDe, db } from "@/test/apoio";
import { admin, cpf, ctx, endereco, entrada, estoqueDe, formaTabela, ipUnico, novoProduto, unico } from "@/test/loja";
import { lerFoto } from "./documentos";
import {
  apagarDocumentosVencidos,
  documentoAbertoDoPedido,
  documentoPorToken,
  documentosDoPedido,
  listarChargebacks,
  listarFila,
  mudarSituacaoChargeback,
  receberFoto,
  registrarChargeback,
  relatorioAntifraude,
} from "./repositorio";

/* Decisões da fila, documento com selfie, chargeback e relatório (Passo 21). Dados únicos por teste. */
let seq = 0;
function comprador(o: { revisao?: boolean } = {}) {
  const k = unico();
  const tel = `479${String(Date.now() * 10 + (++seq % 10)).slice(-8)}`;
  // e-mail descartável e "aleatório" levam o pedido à faixa de revisão
  const email = o.revisao ? `xk7q2pz9@${k}.mailinator.com` : `carla.dias@${k}.com.br`;
  return {
    contato: { nome: "Carla Dias", documento: cpf(), email, whatsapp: tel },
    endereco: { ...endereco, numero: k },
    aparelho: `dc${k}`.padEnd(22, "y").slice(0, 22),
  };
}

async function pedir(c: ReturnType<typeof comprador>, preco = 100_000) {
  const u = await admin();
  const formaId = await formaTabela(u);
  const prod = await novoProduto(u, { preco, estoque: 3 });
  const car = await criarCarrinho();
  await adicionarItem(car, prod.variacaoId, 1);
  const e = await entrada(car, formaId, { contato: c.contato, endereco: c.endereco });
  const r = await criarPedido(car, e, { ip: ipUnico(), aparelho: c.aparelho });
  if (!r.ok) throw new Error(r.erro);
  const [p] = await db()
    .select()
    .from(schema.pedido)
    .where(sql`${schema.pedido.contato}->>'documento' = ${c.contato.documento}`)
    .orderBy(desc(schema.pedido.numero))
    .limit(1);
  return { p, variacaoId: prod.variacaoId };
}

/** Pedido pago e retido para revisão (em análise, com a reserva de pé). */
async function retido() {
  const c = comprador({ revisao: true });
  const r = await pedir(c);
  expect(await confirmarPagamento(r.p.id, "Pix recebido", { tipo: "sistema" })).toEqual({ ok: true, status: "em_analise" });
  return { ...r, c };
}

const pedidoAtual = async (id: string) => (await db().select().from(schema.pedido).where(eq(schema.pedido.id, id)))[0];
const decisoes = (id: string) => db().select().from(schema.decisaoRisco).where(eq(schema.decisaoRisco.pedidoId, id));
const foto = (cor: string) => sharp({ create: { width: 400, height: 300, channels: 3, background: cor } }).png().toBuffer();

describe("decisão na fila", () => {
  it("aprovar um pedido retido baixa o estoque, vira Pago, grava a decisão e audita", async () => {
    const u = await admin();
    const { p, variacaoId } = await retido();
    expect(await decidirPedido(p.id, "aprovar", "", u, ctx)).toMatchObject({ ok: true, status: "pago" });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 2, reservado: 0 });
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "pago", estorno: null });
    const [d] = await decisoes(p.id);
    expect(d).toMatchObject({ acao: "aprovar", statusAntes: "em_analise", nota: p.notaRisco, usuarioId: u.id });
    expect(d.esperaMin).toBeGreaterThanOrEqual(0);
    expect(await auditoriaDe(u.id)).toContain("antifraude.aprovar");
    expect((await listarFila()).some((f) => f.id === p.id)).toBe(false);
    // decidir de novo não vale
    expect(await decidirPedido(p.id, "recusar", "tarde demais", u, ctx)).toMatchObject({ ok: false });
  });

  it("aprovar antes do pagamento libera: no pagamento vai direto para Pago", async () => {
    const u = await admin();
    const { p, variacaoId } = await pedir(comprador({ revisao: true }));
    expect(p).toMatchObject({ status: "aguardando_pagamento", faixaRisco: "revisao" });
    expect(await decidirPedido(p.id, "aprovar", "cliente conhecido da loja", u, ctx)).toMatchObject({ ok: true, status: "aguardando_pagamento" });
    expect((await pedidoAtual(p.id)).riscoLiberadoAte).toBe(p.notaRisco);
    expect(await confirmarPagamento(p.id, "Pix recebido", { tipo: "sistema" })).toEqual({ ok: true, status: "pago" });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 2, reservado: 0 });
  });

  it("recusar exige motivo; recusado pago devolve a reserva, cancela e deixa o estorno pendente", async () => {
    const u = await admin();
    const { p, variacaoId } = await retido();
    expect(await decidirPedido(p.id, "recusar", "  ", u, ctx)).toMatchObject({ ok: false });
    expect(await decidirPedido(p.id, "recusar", "endereço de entrega suspeito", u, ctx)).toMatchObject({ ok: true, status: "cancelado" });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 3, reservado: 0 });
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "cancelado", estorno: "pendente", expiraEm: null });
    const hist = await db().select().from(schema.pedidoHistorico).where(eq(schema.pedidoHistorico.pedidoId, p.id));
    expect(hist.some((h) => h.para === "cancelado" && h.motivo?.includes("endereço de entrega suspeito"))).toBe(true);

    // o cliente vê o cancelamento; o estorno é marcado à mão (até os Passos 17/18)
    expect((await pedidoPorToken(p.token))?.estorno).toBe("pendente");
    expect(await marcarEstornoFeito(p.id, u, ctx)).toEqual({ ok: true });
    expect(await marcarEstornoFeito(p.id, u, ctx)).toMatchObject({ ok: false });
    const depois = await pedidoAtual(p.id);
    expect(depois.estorno).toBe("feito");
    expect(depois.estornoEm).not.toBeNull();
    expect(await auditoriaDe(u.id)).toContain("pedido.estorno");
  });

  it("recusar antes do pagamento não gera estorno", async () => {
    const u = await admin();
    const { p, variacaoId } = await pedir(comprador({ revisao: true }));
    expect(await decidirPedido(p.id, "recusar", "dados não batem", u, ctx)).toMatchObject({ ok: true, status: "cancelado" });
    expect(await pedidoAtual(p.id)).toMatchObject({ status: "cancelado", estorno: null });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 3, reservado: 0 });
  });

  it("recusar e bloquear põe os dados na lista e barra o outro pedido em aberto da mesma pessoa", async () => {
    const u = await admin();
    const { p, c } = await retido();
    const outro = await pedir(c); // mesmo CPF, e-mail, telefone, endereço e aparelho
    expect(outro.p.status).toBe("aguardando_pagamento");
    const r = await decidirPedido(p.id, "recusar_bloquear", "golpe confirmado com o banco", u, ctx);
    expect(r).toMatchObject({ ok: true, status: "cancelado" });
    if (!r.ok) return;
    expect(r.efeito).toEqual({ incluidos: 5, reavaliados: 1, barrados: 1 });
    const lista = await db().select().from(schema.bloqueio).where(eq(schema.bloqueio.pedidoId, p.id));
    expect(lista.map((b) => b.tipo).sort()).toEqual(["aparelho", "documento", "email", "endereco", "telefone"]);
    expect(lista.every((b) => b.origem === "pedido")).toBe(true);
    expect(await pedidoAtual(outro.p.id)).toMatchObject({ status: "bloqueado" });
    expect(await estoqueDe(outro.variacaoId)).toEqual({ estoque: 3, reservado: 0 });
    expect(await auditoriaDe(u.id)).toEqual(expect.arrayContaining(["antifraude.recusar_bloquear", "antifraude.bloqueio_incluido"]));

    // no pedido já barrado só cabe "recusar e bloquear" (sem mudar o status)
    expect(await decidirPedido(outro.p.id, "aprovar", "", u, ctx)).toMatchObject({ ok: false });
    expect(await decidirPedido(outro.p.id, "recusar_bloquear", "mesma pessoa", u, ctx)).toMatchObject({ ok: true, status: "bloqueado", efeito: { incluidos: 0 } });
  });
});

describe("documento com selfie", () => {
  it("pedir documento gera o link; o cliente manda as duas fotos; o painel vê e a decisão fecha o pedido", async () => {
    const u = await admin();
    const { p } = await retido();
    const r = await decidirPedido(p.id, "pedir_documento", "", u, ctx);
    expect(r).toMatchObject({ ok: true, status: "em_analise" });
    if (!r.ok || !r.documento) throw new Error("sem documento");
    expect(r.documento.link).toMatch(/^http:\/\/teste\.local\/documento\/[A-Za-z0-9_-]{32}$/);
    const token = r.documento.link.split("/").pop()!;

    // a tela do pedido do cliente mostra o caminho; a da fila marca "aguardando documento"
    expect(await documentoAbertoDoPedido(p.id)).toEqual({ enviado: false, caminho: `/documento/${token}` });
    expect((await listarFila()).find((f) => f.id === p.id)?.documento).toBe("pendente");
    const pelaTela = await documentoPorToken(token);
    expect(pelaTela).toMatchObject({ numero: p.numero, primeiroNome: "Carla", ativo: { ok: true } });
    expect(await documentoPorToken("x".repeat(32))).toBeNull();

    // arquivo que não é imagem é recusado; as fotos vão cifradas, sem metadados
    expect(await receberFoto(token, "documento", Buffer.from("não é imagem"))).toMatchObject({ ok: false });
    expect(await receberFoto(token, "documento", await foto("#336699"))).toEqual({ ok: true, completo: false });
    expect(await receberFoto(token, "selfie", await foto("#996633"))).toEqual({ ok: true, completo: true });
    const [doc] = await documentosDoPedido(p.id);
    expect(doc).toMatchObject({ status: "enviado", recebidos: ["documento", "selfie"], solicitadoPor: u.nome, apagado: false });
    expect(doc.apagarEm).not.toBeNull();
    const jpeg = await lerFoto(doc.id, "selfie");
    expect(jpeg?.subarray(0, 2).toString("hex")).toBe("ffd8");
    expect((await documentoAbertoDoPedido(p.id))?.enviado).toBe(true);
    // o arquivo gravado não é a imagem em claro
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const bruto = await fs.readFile(path.join(process.env.DOCUMENTOS_DIR!, doc.id, "selfie.bin"));
    expect(bruto.subarray(0, 2).toString("hex")).not.toBe("ffd8");

    // aprovar fecha o pedido de documento; o link deixa de valer
    expect(await decidirPedido(p.id, "aprovar", "", u, ctx)).toMatchObject({ ok: true, status: "pago" });
    expect((await documentosDoPedido(p.id))[0]).toMatchObject({ status: "aprovado", link: null });
    expect(await receberFoto(token, "selfie", await foto("#000000"))).toMatchObject({ ok: false });

    // passado o prazo de retenção, as fotos somem e fica só o registro
    const apagarEm = (await documentosDoPedido(p.id))[0].apagarEm!;
    await apagarDocumentosVencidos(new Date(apagarEm.getTime() + 1000));
    expect((await documentosDoPedido(p.id))[0].apagado).toBe(true);
    expect(await lerFoto(doc.id, "selfie")).toBeNull();
  });

  it("pedir de novo cancela o link anterior; link vencido não aceita foto", async () => {
    const u = await admin();
    const { p } = await retido();
    const r1 = await decidirPedido(p.id, "pedir_documento", "", u, ctx);
    const r2 = await decidirPedido(p.id, "pedir_documento", "", u, ctx);
    if (!r1.ok || !r2.ok) throw new Error("falhou");
    const t1 = r1.documento!.link.split("/").pop()!;
    const t2 = r2.documento!.link.split("/").pop()!;
    expect(await receberFoto(t1, "documento", await foto("#123456"))).toMatchObject({ ok: false });
    await db().update(schema.documentoRisco).set({ expiraEm: new Date(Date.now() - 1000) }).where(and(eq(schema.documentoRisco.pedidoId, p.id), eq(schema.documentoRisco.status, "pendente")));
    expect((await documentosDoPedido(p.id))[0]).toMatchObject({ vencido: true, link: null });
    expect(await receberFoto(t2, "documento", await foto("#123456"))).toMatchObject({ ok: false });
    expect(await documentoAbertoDoPedido(p.id)).toBeNull();
    expect((await documentosDoPedido(p.id)).map((x) => x.status)).toEqual(["pendente", "cancelado"]);
  });
});

describe("chargeback e relatório", () => {
  it("chargeback com bloqueio põe os dados na lista; a situação muda; o relatório conta", async () => {
    const u = await admin();
    const c = comprador();
    const { p } = await pedir(c, 80_000);
    await confirmarPagamento(p.id, "Pix recebido", { tipo: "sistema" });
    const base = { numero: p.numero, tipo: "chargeback" as const, motivo: "Cliente não reconhece a compra", recebidoEm: new Date(), situacao: null, bloquear: true };
    expect(await registrarChargeback({ ...base, numero: 999_999_999, valorCentavos: 100 }, u, ctx)).toMatchObject({ ok: false });
    expect(await registrarChargeback({ ...base, valorCentavos: p.totalCentavos + 1 }, u, ctx)).toMatchObject({ ok: false, erro: "O valor passa do total do pedido." });
    expect(await registrarChargeback({ ...base, valorCentavos: 0 }, u, ctx)).toMatchObject({ ok: false });
    const antes = await relatorioAntifraude(30);
    const r = await registrarChargeback({ ...base, valorCentavos: p.totalCentavos }, u, ctx);
    expect(r).toMatchObject({ ok: true, incluidos: 5 });
    const lista = await db().select().from(schema.bloqueio).where(eq(schema.bloqueio.pedidoId, p.id));
    expect(lista.every((b) => b.origem === "chargeback")).toBe(true);
    expect(await auditoriaDe(u.id)).toContain("antifraude.chargeback");

    const cb = (await listarChargebacks()).find((x) => x.pedidoId === p.id)!;
    expect(cb).toMatchObject({ tipo: "chargeback", situacao: "em_disputa", bloqueouDados: true, quem: u.nome, nome: "Carla Dias" });
    expect(await mudarSituacaoChargeback(cb.id, "perdido", u, ctx)).toEqual({ ok: true });
    expect((await listarChargebacks()).find((x) => x.id === cb.id)?.situacao).toBe("perdido");

    // fraude confirmada não tem situação de disputa
    const f = await registrarChargeback({ ...base, tipo: "fraude", valorCentavos: 1000, bloquear: false, situacao: "ganho" }, u, ctx);
    expect(f).toMatchObject({ ok: true, incluidos: 0 });
    const fr = (await listarChargebacks()).find((x) => x.pedidoId === p.id && x.tipo === "fraude")!;
    expect(fr.situacao).toBeNull();
    expect(await mudarSituacaoChargeback(fr.id, "ganho", u, ctx)).toMatchObject({ ok: false });

    const depois = await relatorioAntifraude(30);
    expect(depois.chargebacks).toBe(antes.chargebacks + 1);
    expect(depois.valorChargebacks).toBe(antes.valorChargebacks + p.totalCentavos);
    expect(depois.fraudesConfirmadas).toBe(antes.fraudesConfirmadas + 1);
  });

  it("o relatório soma decisões, recusas, valor evitado e estornos pendentes", async () => {
    const u = await admin();
    const antes = await relatorioAntifraude(30);
    const a = await retido();
    const b = await retido();
    const c = await retido();
    await decidirPedido(a.p.id, "pedir_documento", "", u, ctx);
    await decidirPedido(a.p.id, "aprovar", "", u, ctx);
    await decidirPedido(b.p.id, "recusar", "não reconhece", u, ctx);
    await decidirPedido(c.p.id, "recusar", "dados de outra pessoa", u, ctx);
    const r = await relatorioAntifraude(30);
    expect(r.analisados).toBeGreaterThanOrEqual(antes.analisados + 3);
    expect(r.aprovadosNaRevisao).toBe(antes.aprovadosNaRevisao + 1);
    expect(r.documentosPedidos).toBe(antes.documentosPedidos + 1);
    expect(r.recusados).toBe(antes.recusados + 2);
    expect(r.revisoes).toBe(antes.revisoes + 3);
    expect(r.valorEvitado).toBe(antes.valorEvitado + b.p.totalCentavos + c.p.totalCentavos);
    expect(r.estornosPendentes).toBe(antes.estornosPendentes + 2);
    expect(r.esperaMediaMin).not.toBeNull();
    expect(r.regrasBarrados.map((x) => x.codigo)).toContain("email_descartavel");
    expect(r.recentes.slice(0, 4).map((x) => x.numero)).toEqual(expect.arrayContaining([a.p.numero, b.p.numero, c.p.numero]));
  });
});
