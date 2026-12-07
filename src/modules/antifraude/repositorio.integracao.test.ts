import { describe, expect, it } from "vitest";
import { and, desc, eq, sql } from "drizzle-orm";
import { schema } from "@/db";
import { confirmarPagamento, criarCarrinho, adicionarItem, criarPedido, MENSAGEM_BLOQUEIO, reavaliarPedidos, visaoDoCarrinho } from "@/modules/pedidos/repositorio";
import { auditoriaDe, db } from "@/test/apoio";
import { admin, cpf, ctx, endereco, entrada, estoqueDe, formaTabela, ipUnico, novoProduto, unico } from "@/test/loja";
import { CONFIG_RISCO_PADRAO, REGRAS_PADRAO } from "./nota";
import { adicionarBloqueio, carregarRegras, listarFila, pedidosComDado, removerBloqueio, riscoDoPedido, salvarRegras } from "./repositorio";

/*
 * O banco de teste guarda tudo entre execuções e entre arquivos: cada comprador aqui tem telefone,
 * e-mail (domínio próprio), endereço e aparelho únicos, para a lista de bloqueio não pegar outro teste.
 */
let seq = 0;
function comprador(nome = "Bruno Lima") {
  const k = unico();
  const tel = `489${String(Date.now() * 10 + (++seq % 10)).slice(-8)}`;
  return {
    contato: { nome, documento: cpf(), email: `bruno.lima@${k}.com.br`, whatsapp: tel },
    endereco: { ...endereco, numero: k },
    aparelho: `ap${k}`.padEnd(22, "x").slice(0, 22),
  };
}
type Comprador = ReturnType<typeof comprador>;

async function pedir(c: Comprador, o: { preco?: number; formaId: string; produto?: { variacaoId: string } }) {
  const u = await admin();
  const prod = o.produto ?? (await novoProduto(u, { preco: o.preco ?? 100_000, estoque: 3 }));
  const car = await criarCarrinho();
  await adicionarItem(car, prod.variacaoId, 1);
  const e = await entrada(car, o.formaId, { contato: c.contato, endereco: c.endereco });
  const r = await criarPedido(car, e, { ip: ipUnico(), aparelho: c.aparelho });
  const [p] = await db()
    .select()
    .from(schema.pedido)
    .where(sql`${schema.pedido.contato}->>'documento' = ${c.contato.documento}`)
    .orderBy(desc(schema.pedido.numero))
    .limit(1);
  return { r, p, car, variacaoId: prod.variacaoId };
}

const ultimaAnalise = async (pedidoId: string) => (await db().select().from(schema.analiseRisco).where(eq(schema.analiseRisco.pedidoId, pedidoId)).orderBy(desc(schema.analiseRisco.criadoEm)).limit(1))[0];

describe("nota no checkout", () => {
  it("pedido comum aprova, grava a análise com o tempo e os vínculos", async () => {
    const u = await admin();
    const formaId = await formaTabela(u);
    const c = comprador();
    const { r, p } = await pedir(c, { formaId });
    expect(r.ok).toBe(true);
    expect(p).toMatchObject({ status: "aguardando_pagamento", notaRisco: 8, faixaRisco: "aprova" });
    const a = await ultimaAnalise(p.id);
    expect(a).toMatchObject({ momento: "checkout", nota: 8, faixa: "aprova", motivos: [] });
    expect(a.ms).toBeGreaterThanOrEqual(0);
    const v = await db().select({ tipo: schema.vinculo.tipo }).from(schema.vinculo).where(eq(schema.vinculo.pedidoId, p.id));
    expect(v.map((x) => x.tipo).sort()).toEqual(["aparelho", "documento", "email", "endereco", "telefone"]);
  });

  it("dado na lista de bloqueio barra o pedido sem reservar estoque e sem esvaziar o carrinho", async () => {
    const u = await admin();
    const formaId = await formaTabela(u);
    const c = comprador();
    expect(await adicionarBloqueio({ tipo: "telefone", valor: c.contato.whatsapp, motivo: "golpe de teste" }, u, ctx)).toMatchObject({ ok: true });
    expect(await adicionarBloqueio({ tipo: "telefone", valor: `+55 ${c.contato.whatsapp}`, motivo: "de novo" }, u, ctx)).toEqual({ ok: false, erro: "Este dado já está na lista." });
    expect(await adicionarBloqueio({ tipo: "documento", valor: "123", motivo: "inválido" }, u, ctx)).toMatchObject({ ok: false });
    expect(await auditoriaDe(u.id)).toContain("antifraude.bloqueio_incluido");

    const { r, p, car, variacaoId } = await pedir(c, { formaId });
    expect(r).toEqual({ ok: false, erro: MENSAGEM_BLOQUEIO });
    expect(p).toMatchObject({ status: "bloqueado", faixaRisco: "bloqueia", expiraEm: null });
    expect(p.notaRisco).toBeGreaterThanOrEqual(60);
    expect((await ultimaAnalise(p.id)).motivos[0]).toMatchObject({ codigo: "lista_bloqueio", detalhe: expect.stringContaining("golpe de teste") });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 3, reservado: 0 });
    expect((await visaoDoCarrinho(car)).quantidade).toBe(1);
    const [h] = await db().select().from(schema.pedidoHistorico).where(eq(schema.pedidoHistorico.pedidoId, p.id));
    expect(h).toMatchObject({ para: "bloqueado", quem: "antifraude" });
    expect((await listarFila()).some((f) => f.id === p.id)).toBe(true);
  });
});

describe("lista de bloqueio e vínculos", () => {
  it("bloquear depois barra quem ainda não pagou; quem já pagou só ganha a nota nova", async () => {
    const u = await admin();
    const formaId = await formaTabela(u);
    const c = comprador();
    const pago = await pedir(c, { formaId });
    expect(await confirmarPagamento(pago.p.id, "Pix recebido", { tipo: "sistema" })).toEqual({ ok: true, status: "pago" });
    const aberto = await pedir(c, { formaId });
    expect(aberto.p.status).toBe("aguardando_pagamento");
    expect(await estoqueDe(aberto.variacaoId)).toEqual({ estoque: 3, reservado: 1 });

    const b = await adicionarBloqueio({ tipo: "email", valor: c.contato.email.toUpperCase(), motivo: "chargeback de teste" }, u, ctx);
    if (!b.ok) throw new Error(b.erro);
    const ids = await pedidosComDado([b.dado]);
    expect(ids.sort()).toEqual([pago.p.id, aberto.p.id].sort());
    expect(await reavaliarPedidos(ids, u.nome)).toEqual({ reavaliados: 2, barrados: 1 });

    const [a1] = await db().select().from(schema.pedido).where(eq(schema.pedido.id, aberto.p.id));
    expect(a1).toMatchObject({ status: "bloqueado", faixaRisco: "bloqueia" });
    expect(await estoqueDe(aberto.variacaoId)).toEqual({ estoque: 3, reservado: 0 });
    const [p1] = await db().select().from(schema.pedido).where(eq(schema.pedido.id, pago.p.id));
    expect(p1).toMatchObject({ status: "pago", faixaRisco: "bloqueia" });
    expect((await ultimaAnalise(pago.p.id)).momento).toBe("bloqueio");

    // o detalhe mostra o dado bloqueado e o outro pedido ligado a ele
    const risco = await riscoDoPedido(aberto.p.id);
    const email = risco!.dados.find((d) => d.tipo === "email")!;
    expect(email.bloqueio).toMatchObject({ motivo: "chargeback de teste" });
    expect(email.pedidos.map((x) => x.id)).toContain(pago.p.id);
    expect(email.outrosDocumentos).toBe(0);
    expect(risco!.analises.map((x) => x.momento)).toEqual(["bloqueio", "checkout"]);

    // tirar da lista é auditado; o pedido barrado continua barrado (decisão humana)
    const [linha] = await db().select().from(schema.bloqueio).where(and(eq(schema.bloqueio.tipo, "email"), eq(schema.bloqueio.valor, b.dado.valor)));
    expect(await removerBloqueio(linha.id, u, ctx)).toMatchObject({ ok: true });
    expect(await auditoriaDe(u.id)).toContain("antifraude.bloqueio_removido");
    await reavaliarPedidos(ids, u.nome);
    expect((await db().select().from(schema.pedido).where(eq(schema.pedido.id, aberto.p.id)))[0]).toMatchObject({ status: "bloqueado", faixaRisco: "aprova" });
  });

  it("endereço de outro CPF e primeira compra alta somam; cliente antigo reduz", async () => {
    const u = await admin();
    const formaId = await formaTabela(u);
    const a = comprador();
    const pa = await pedir(a, { formaId });
    const b = { ...comprador(), endereco: a.endereco };
    const pb = await pedir(b, { formaId, preco: 350_000 });
    expect(pb.r.ok).toBe(true);
    const sinais = (await ultimaAnalise(pb.p.id)).motivos.map((m) => m.codigo);
    expect(sinais).toEqual(["endereco_compartilhado", "primeira_compra_alta"]);
    expect(pb.p).toMatchObject({ notaRisco: 8 + 20 + 15, faixaRisco: "revisao" });

    // A pagou há 40 dias: na próxima compra é cliente antigo
    await confirmarPagamento(pa.p.id, "Pix recebido", { tipo: "sistema" });
    await db().update(schema.pedido).set({ pagoEm: new Date(Date.now() - 40 * 86_400_000) }).where(eq(schema.pedido.id, pa.p.id));
    const pc = await pedir(a, { formaId });
    expect((await ultimaAnalise(pc.p.id)).motivos.map((m) => m.codigo)).toEqual(["endereco_compartilhado", "cliente_recorrente"]);
    expect(pc.p.notaRisco).toBe(8 + 20 - 15);
  });

  it("nota de revisão no pagamento segura o pedido em análise, sem baixar o estoque", async () => {
    const u = await admin();
    const formaId = await formaTabela(u);
    const c = comprador();
    c.contato.email = `xk7q2pz9@${unico()}.mailinator.com`;
    const { r, p, variacaoId } = await pedir(c, { formaId });
    expect(r.ok).toBe(true);
    expect(p).toMatchObject({ status: "aguardando_pagamento", faixaRisco: "revisao", notaRisco: 8 + 20 + 10 + 5 });
    expect(await confirmarPagamento(p.id, "Pix recebido", { tipo: "sistema" })).toEqual({ ok: true, status: "em_analise" });
    expect(await estoqueDe(variacaoId)).toEqual({ estoque: 3, reservado: 1 });
    const [depois] = await db().select().from(schema.pedido).where(eq(schema.pedido.id, p.id));
    expect(depois.pagoEm).not.toBeNull();
    expect(depois.expiraEm).toBeNull();
    expect((await ultimaAnalise(p.id)).momento).toBe("pagamento");
    expect(await confirmarPagamento(p.id, "de novo", { tipo: "sistema" })).toMatchObject({ ok: false });
    expect((await listarFila()).find((f) => f.id === p.id)?.status).toBe("em_analise");
  });
});

describe("regras e faixas", () => {
  it("desligar uma regra refaz a nota dos pedidos abertos e vai para a auditoria", async () => {
    const u = await admin();
    const formaId = await formaTabela(u);
    const c = comprador();
    c.contato.email = `bruno.lima@${unico()}.yopmail.com`;
    const { p } = await pedir(c, { formaId });
    expect(p).toMatchObject({ notaRisco: 8 + 20, faixaRisco: "aprova" });
    const padrao = REGRAS_PADRAO.map(({ codigo, peso, ativa, parametro }) => ({ codigo, peso, ativa, parametro: parametro ?? null }));
    try {
      expect(await salvarRegras({ regras: padrao, config: { base: 8, aprova: 60, revisao: 59 } }, u, ctx)).toMatchObject({ ok: false });
      expect(await salvarRegras({ regras: padrao.map((r) => (r.codigo === "email_descartavel" ? { ...r, peso: 101 } : r)), config: CONFIG_RISCO_PADRAO }, u, ctx)).toMatchObject({ ok: false });

      // descartável passa a pesar 30 e a revisão começa em 20: o pedido vai para revisão
      const r = await salvarRegras({ regras: padrao.map((x) => (x.codigo === "email_descartavel" ? { ...x, peso: 30 } : x)), config: { base: 8, aprova: 19, revisao: 59 } }, u, ctx);
      expect(r).toMatchObject({ ok: true });
      if (r.ok) expect(r.recalculados).toBeGreaterThanOrEqual(1);
      expect((await db().select().from(schema.pedido).where(eq(schema.pedido.id, p.id)))[0]).toMatchObject({ notaRisco: 38, faixaRisco: "revisao" });
      expect((await ultimaAnalise(p.id)).momento).toBe("regras");
      const lidas = await carregarRegras();
      expect(lidas.config).toEqual({ base: 8, aprova: 19, revisao: 59 });
      expect(lidas.regras.find((x) => x.codigo === "email_descartavel")?.peso).toBe(30);

      // desligada: some da nota
      await salvarRegras({ regras: padrao.map((x) => (x.codigo === "email_descartavel" ? { ...x, ativa: false } : x)), config: CONFIG_RISCO_PADRAO }, u, ctx);
      expect((await db().select().from(schema.pedido).where(eq(schema.pedido.id, p.id)))[0]).toMatchObject({ notaRisco: 8, faixaRisco: "aprova" });
      expect(await auditoriaDe(u.id)).toContain("antifraude.regras");
    } finally {
      // volta ao padrão: os outros testes contam com os pesos da especificação
      await salvarRegras({ regras: padrao, config: CONFIG_RISCO_PADRAO }, u, ctx);
    }
    expect((await carregarRegras()).regras.find((x) => x.codigo === "email_descartavel")).toMatchObject({ peso: 20, ativa: true });
  });
});
