import { describe, expect, it } from "vitest";
import { conferirDesconto, juntarItens, linkWhatsapp, mensagemDoLink, parcelasDoLink, statusDoLink, totaisDoLink, valoresDoLink } from "./regras";

const agora = new Date("2026-12-08T15:00:00Z");
const depois = new Date("2026-12-09T15:00:00Z");
const antes = new Date("2026-12-07T15:00:00Z");

describe("link de pagamento: regras", () => {
  it("desconto: passos de 0,5%, dentro do limite do perfil; sem limite para quem não tem", () => {
    expect(conferirDesconto(0, 5)).toBeNull();
    expect(conferirDesconto(500, 5)).toBeNull();
    expect(conferirDesconto(550, 5)).toMatch(/até 5%/);
    expect(conferirDesconto(125, 5)).toMatch(/0,5 em 0,5/);
    expect(conferirDesconto(3000, null)).toBeNull();
    expect(conferirDesconto(10_000, null)).toMatch(/zerar/);
    expect(conferirDesconto(-50, null)).toMatch(/inválido/);
  });

  it("valores: desconto sobre o subtotal, rateado nas linhas sem perder centavo", () => {
    const v = valoresDoLink({ modo: "produtos", valorCentavos: 0, itens: [{ precoCentavos: 199_990, qtd: 1 }, { precoCentavos: 4_990, qtd: 2 }], descontoBp: 250 });
    expect(v.subtotal).toBe(209_970);
    expect(v.desconto).toBe(5_249); // 2,5% de 2.099,70 = 52,49 (arredondado)
    expect(v.descontoPorItem.reduce((s, x) => s + x, 0)).toBe(v.desconto);
    // só o valor: o vendedor já digitou o valor final
    expect(valoresDoLink({ modo: "valor", valorCentavos: 150_000, itens: [], descontoBp: 500 })).toEqual({ subtotal: 150_000, desconto: 0, descontoPorItem: [] });
  });

  it("totais: Pix só com o desconto da loja se o vendedor deixou; frete por cima; cartão sem desconto", () => {
    const l = { subtotal: 100_000, desconto: 5_000, frete: 3_000, descontoPix: true };
    expect(totaisDoLink(l, "pix", 10)).toEqual({ descontoPagamento: 9_500, total: 88_500, descontoPagamentoPct: 10 });
    expect(totaisDoLink(l, "cartao", 10).total).toBe(98_000);
    expect(totaisDoLink({ ...l, descontoPix: false }, "pix", 10).total).toBe(98_000);
  });

  it("parcelas: o menor entre o link, a loja e a parcela mínima", () => {
    expect(parcelasDoLink(300_000, 21, 12, 5_000)).toBe(12);
    expect(parcelasDoLink(300_000, 6, 12, 5_000)).toBe(6);
    expect(parcelasDoLink(20_000, 12, 12, 5_000)).toBe(4);
  });

  it("status: sem pedido vale o gravado (vencido = expirado); com pedido, segue o pedido", () => {
    expect(statusDoLink({ status: "ativo", validoAte: depois, pedidoStatus: null }, agora)).toBe("ativo");
    expect(statusDoLink({ status: "ativo", validoAte: antes, pedidoStatus: null }, agora)).toBe("expirado");
    expect(statusDoLink({ status: "cancelado", validoAte: depois, pedidoStatus: null }, agora)).toBe("cancelado");
    expect(statusDoLink({ status: "ativo", validoAte: antes, pedidoStatus: "aguardando_pagamento" }, agora)).toBe("em_uso");
    expect(statusDoLink({ status: "ativo", validoAte: depois, pedidoStatus: "em_analise" }, agora)).toBe("em_uso");
    expect(statusDoLink({ status: "ativo", validoAte: depois, pedidoStatus: "pago" }, agora)).toBe("pago");
    expect(statusDoLink({ status: "ativo", validoAte: depois, pedidoStatus: "entregue" }, agora)).toBe("pago");
    expect(statusDoLink({ status: "ativo", validoAte: depois, pedidoStatus: "bloqueado" }, agora)).toBe("cancelado");
  });

  it("itens repetidos viram uma linha; WhatsApp com DDI e texto pronto", () => {
    expect(juntarItens([{ variacaoId: "a", qtd: 1 }, { variacaoId: "b", qtd: 2 }, { variacaoId: "a", qtd: 3 }])).toEqual([{ variacaoId: "a", qtd: 4 }, { variacaoId: "b", qtd: 2 }]);
    const url = linkWhatsapp("(48) 99999-8888", "Olá & tchau");
    expect(url).toBe("https://wa.me/5548999998888?text=Ol%C3%A1%20%26%20tchau");
    expect(mensagemDoLink({ clienteNome: "Ana Paula Souza", vendedorNome: "Carlos Lima", url: "https://x/pagar/t", totalTexto: "R$ 10,00", validade: "10/12, 15:00" })).toMatch(/^Olá, Ana! Aqui é Carlos, da ShopBike/);
  });
});
