import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import { confirmarPagamento } from "@/modules/pedidos/repositorio";
import { auditoriaDe, criarUsuario, db } from "@/test/apoio";
import { admin, cpf, endereco, estoqueDe, ipUnico, novoProduto, unico } from "@/test/loja";
import * as repo from "./repositorio";

let adm: UsuarioSessao;
let vendedor: UsuarioSessao;
let outroVendedor: UsuarioSessao;

async function comoVendedor(): Promise<UsuarioSessao> {
  const v = await criarUsuario({ perfil: "Vendedor", nome: `Vendedor ${unico()}` });
  return { id: v.id, nome: v.nome, email: v.email, perfil: "Vendedor", permissoes: ["links", "vendas.proprias", "clientes"], deveTrocarSenha: false, sessaoId: "00000000-0000-0000-0000-000000000000" };
}

const base = { modo: "produtos" as const, valorCentavos: 0, descricao: "", descontoBp: 0, clienteNome: "Bruna Lima", clienteWhatsapp: "(48) 99999-1111", entrega: "retirada" as const, freteCentavos: 0, descontoPix: false, parcelasMax: 12, validade: "48h" };
const contato = () => ({ nome: "Bruna Lima", documento: cpf(), email: `link.${unico()}@exemplo.com`, whatsapp: "48999991111" });

/** Cliente abre o link e paga com o total que a página mostrou. */
async function pagar(token: string, forma: "pix" | "cartao" = "pix", parcelas = 1, ajuste = 0) {
  const l = await repo.linkPorToken(token);
  const total = (forma === "pix" ? l!.pix.totalCentavos : l!.cartao.totalCentavos) + ajuste;
  return repo.pagarLink(token, { contato: contato(), aceitaWhatsapp: true, endereco, forma, parcelas, totalEsperado: total }, { ip: ipUnico() });
}

beforeAll(async () => {
  adm = await admin();
  vendedor = await comoVendedor();
  outroVendedor = await comoVendedor();
});

describe("link de pagamento", () => {
  it("produtos: desconto no limite do perfil, reserva ao gerar, pedido do link com a venda do vendedor, baixa ao pagar", async () => {
    const p = await novoProduto(adm, { estoque: 5, preco: 100_000 });
    // perfil Vendedor: até 5%
    expect(await repo.gerarLink({ ...base, itens: [{ variacaoId: p.variacaoId, qtd: 2 }], descontoBp: 550 }, vendedor, {})).toMatchObject({ ok: false, erro: expect.stringMatching(/até 5%/) });
    const r = await repo.gerarLink({ ...base, itens: [{ variacaoId: p.variacaoId, qtd: 1 }, { variacaoId: p.variacaoId, qtd: 1 }], descontoBp: 500 }, vendedor, {});
    if (!r.ok) throw new Error(r.erro);
    expect(await estoqueDe(p.variacaoId)).toEqual({ estoque: 5, reservado: 2 });

    const l = await repo.linkPorToken(r.token);
    expect(l).toMatchObject({ status: "ativo", subtotalCentavos: 200_000, descontoCentavos: 10_000, modo: "produtos" });
    expect(l!.itens).toEqual([expect.objectContaining({ qtd: 2, precoCentavos: 100_000 })]); // linhas repetidas viram uma
    expect(l!.pix.totalCentavos).toBe(190_000); // sem o desconto do Pix: o vendedor não deu

    // total diferente do que a página mostrou: não cria
    expect(await pagar(r.token, "pix", 1, -1)).toMatchObject({ ok: false, mudou: true });
    const pg = await pagar(r.token, "cartao", 10);
    if (!pg.ok) throw new Error(pg.erro);
    const [ped] = await db().select().from(schema.pedido).where(eq(schema.pedido.numero, pg.numero));
    expect(ped).toMatchObject({ canal: "link", vendedorId: vendedor.id, subtotalCentavos: 200_000, descontoVendedorCentavos: 10_000, totalCentavos: 190_000, parcelas: 10, status: "aguardando_pagamento" });
    const itens = await db().select().from(schema.pedidoItem).where(eq(schema.pedidoItem.pedidoId, ped.id));
    expect(itens.reduce((s, i) => s + i.descontoCentavos, 0)).toBe(10_000);
    // a reserva do link vira a do pedido (não reserva de novo)
    expect(await estoqueDe(p.variacaoId)).toEqual({ estoque: 5, reservado: 2 });
    // uso único
    expect(await pagar(r.token)).toMatchObject({ ok: false, erro: expect.stringMatching(/já foi usado/) });
    expect((await repo.linkPorToken(r.token))?.status).toBe("em_uso");

    expect(await confirmarPagamento(ped.id, "Pago (teste)", { tipo: "sistema" })).toMatchObject({ ok: true });
    expect(await estoqueDe(p.variacaoId)).toEqual({ estoque: 3, reservado: 0 });
    const meus = await repo.listarLinks(vendedor, "todos");
    expect(meus.find((x) => x.id === r.id)).toMatchObject({ status: "pago", pedido: { numero: pg.numero }, totalCentavos: 190_000 });
    expect((await repo.resumoLinks(vendedor)).pagosMesCentavos).toBe(190_000);
    expect(await auditoriaDe(vendedor.id)).toContain("link.criado");
  });

  it("vendedor só vê e cancela os próprios links; cancelar devolve a reserva; sem estoque não gera", async () => {
    const p = await novoProduto(adm, { estoque: 2, preco: 30_000 });
    expect(await repo.gerarLink({ ...base, itens: [{ variacaoId: p.variacaoId, qtd: 3 }] }, vendedor, {})).toMatchObject({ ok: false, erro: expect.stringMatching(/Só temos 2/) });
    const r = await repo.gerarLink({ ...base, itens: [{ variacaoId: p.variacaoId, qtd: 2 }] }, vendedor, {});
    if (!r.ok) throw new Error(r.erro);
    // o estoque reservado não vende de novo
    expect(await repo.gerarLink({ ...base, itens: [{ variacaoId: p.variacaoId, qtd: 1 }] }, outroVendedor, {})).toMatchObject({ ok: false });

    expect((await repo.listarLinks(outroVendedor, "todos")).some((x) => x.id === r.id)).toBe(false);
    expect((await repo.listarLinks(adm, "todos")).some((x) => x.id === r.id)).toBe(true);
    expect(await repo.cancelarLink(r.id, outroVendedor, {})).toMatchObject({ ok: false, erro: expect.stringMatching(/outro vendedor/) });
    expect(await repo.cancelarLink(r.id, vendedor, {})).toEqual({ ok: true });
    expect(await estoqueDe(p.variacaoId)).toEqual({ estoque: 2, reservado: 0 });
    expect(await repo.cancelarLink(r.id, vendedor, {})).toMatchObject({ ok: false });
    expect(await pagar(r.token)).toMatchObject({ ok: false, erro: expect.stringMatching(/cancelado/) });
    expect(await auditoriaDe(vendedor.id)).toContain("link.cancelado");
  });

  it("cancelar depois de o cliente confirmar cancela o pedido e devolve a reserva", async () => {
    const p = await novoProduto(adm, { estoque: 3, preco: 20_000 });
    const r = await repo.gerarLink({ ...base, itens: [{ variacaoId: p.variacaoId, qtd: 1 }] }, adm, {});
    if (!r.ok) throw new Error(r.erro);
    const pg = await pagar(r.token);
    if (!pg.ok) throw new Error(pg.erro);
    expect(await repo.cancelarLink(r.id, adm, {})).toEqual({ ok: true });
    const [ped] = await db().select({ status: schema.pedido.status }).from(schema.pedido).where(eq(schema.pedido.numero, pg.numero));
    expect(ped.status).toBe("cancelado");
    expect(await estoqueDe(p.variacaoId)).toEqual({ estoque: 3, reservado: 0 });
  });

  it("link vencido sem uso: a rotina devolve a reserva e o cliente não consegue mais pagar", async () => {
    const p = await novoProduto(adm, { estoque: 4, preco: 15_000 });
    const r = await repo.gerarLink({ ...base, itens: [{ variacaoId: p.variacaoId, qtd: 3 }] }, adm, {});
    if (!r.ok) throw new Error(r.erro);
    await db().update(schema.linkPagamento).set({ validoAte: new Date(Date.now() - 60_000) }).where(eq(schema.linkPagamento.id, r.id));
    expect((await repo.linkPorToken(r.token))?.status).toBe("expirado"); // antes da rotina já aparece vencido
    expect(await repo.expirarLinks()).toBeGreaterThanOrEqual(1);
    expect(await estoqueDe(p.variacaoId)).toEqual({ estoque: 4, reservado: 0 });
    expect(await pagar(r.token).catch(() => ({ ok: false }))).toMatchObject({ ok: false });
  });

  it("só o valor: uma linha sem produto, sem estoque; parcelas no limite da loja e da parcela mínima; desconto do Pix se o vendedor deu", async () => {
    expect(await repo.gerarLink({ ...base, modo: "valor", valorCentavos: 50 }, vendedor, {})).toMatchObject({ ok: false });
    const r = await repo.gerarLink({ ...base, modo: "valor", valorCentavos: 300_000, descricao: "Bike + revisão", parcelasMax: 21, descontoPix: true, entrega: "envio", freteCentavos: 5_000 }, vendedor, {});
    if (!r.ok) throw new Error(r.erro);
    const l = await repo.linkPorToken(r.token);
    // 21x pedido, mas a loja fica em 12x até a Rede confirmar
    expect(l!.cartao.opcoes.length).toBeLessThanOrEqual(12);
    expect(l!.cartao.totalCentavos).toBe(305_000);
    expect(l!.pix.totalCentavos).toBeLessThan(305_000);
    expect(await pagar(r.token, "cartao", 13)).toMatchObject({ ok: false });
    const pg = await pagar(r.token, "pix");
    if (!pg.ok) throw new Error(pg.erro);
    const [ped] = await db().select().from(schema.pedido).where(eq(schema.pedido.numero, pg.numero));
    expect(ped).toMatchObject({ canal: "link", freteCentavos: 5_000, totalCentavos: l!.pix.totalCentavos, freteNome: "Envio combinado com o vendedor" });
    expect(ped.entrega).toMatchObject({ cidade: "Tubarão" });
    const itens = await db().select().from(schema.pedidoItem).where(eq(schema.pedidoItem.pedidoId, ped.id));
    expect(itens).toEqual([expect.objectContaining({ sku: "LINK", nome: "Bike + revisão", qtd: 1, precoUnitarioCentavos: 300_000, variacaoId: null })]);
  });
});
