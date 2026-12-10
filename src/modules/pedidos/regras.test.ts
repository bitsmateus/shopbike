import { describe, expect, it } from "vitest";
import {
  EXPIRA_MINUTOS,
  EXPIRA_RETIRADA_HORAS,
  expiraEm,
  formaAceita,
  nadaAPagar,
  ROTULO_STATUS,
  STATUS_PEDIDO,
  avaliarCupom,
  cepValido,
  cnpjValido,
  cpfValido,
  faixaDoCep,
  opcoesDeFrete,
  podeCancelar,
  simulacaoDoStatus,
  simulacaoLiberada,
  ratear,
  telefoneValido,
  tipoDocumento,
  totaisDoPedido,
  type CupomRegra,
  type FormaFrete,
  type ItemCalculo,
} from "./regras";

const item = (o: Partial<ItemCalculo> = {}): ItemCalculo => ({ produtoId: "p1", marcaId: "m1", categorias: ["c1"], ehBike: false, precoCentavos: 10_000, qtd: 1, pesoGramas: 1_000, manuseioDias: 1, ...o });
const cupom = (o: Partial<CupomRegra> = {}): CupomRegra => ({
  codigo: "TESTE",
  tipo: "percentual",
  valor: 10,
  abrangencia: "todos",
  alvoIds: [],
  minimoCentavos: 0,
  inicio: null,
  fim: null,
  ativo: true,
  limiteUsos: null,
  usos: 0,
  usosPorDocumento: null,
  usosDoDocumento: null,
  primeiraCompra: false,
  jaComprou: null,
  acumulaPix: false,
  ...o,
});
const agora = new Date("2026-12-07T12:00:00Z");

describe("documentos e contato", () => {
  it("confere os dígitos do CPF e do CNPJ", () => {
    expect(cpfValido("529.982.247-25")).toBe(true);
    expect(cpfValido("529.982.247-24")).toBe(false);
    expect(cpfValido("111.111.111-11")).toBe(false);
    expect(cnpjValido("11.222.333/0001-81")).toBe(true);
    expect(cnpjValido("11.222.333/0001-80")).toBe(false);
    expect(tipoDocumento("52998224725")).toBe("pf");
    expect(tipoDocumento("11222333000181")).toBe("pj");
    expect(tipoDocumento("123")).toBeNull();
  });

  it("CEP com 8 dígitos e WhatsApp com DDD", () => {
    expect(cepValido("88701-000")).toBe(true);
    expect(cepValido("00000-000")).toBe(false);
    expect(cepValido("8870100")).toBe(false);
    expect(telefoneValido("(48) 99999-0000")).toBe(true);
    expect(telefoneValido("+55 48 99999-0000")).toBe(true);
    expect(telefoneValido("9999-0000")).toBe(false);
  });
});

describe("rateio", () => {
  it("divide sem perder nem sobrar centavo e nunca passa do valor da linha", () => {
    const partes = ratear([10_000, 5_000, 1], 1_001);
    expect(partes.reduce((s, v) => s + v, 0)).toBe(1_001);
    partes.forEach((p, i) => expect(p).toBeLessThanOrEqual([10_000, 5_000, 1][i]));
    expect(ratear([300, 300, 300], 100)).toEqual([34, 33, 33]);
    expect(ratear([100], 500)).toEqual([100]);
    expect(ratear([0, 0], 10)).toEqual([0, 0]);
  });
});

describe("cupom", () => {
  it("percentual sobre os itens que valem; o resto não ganha desconto", () => {
    const itens = [item({ produtoId: "a", categorias: ["acess"], precoCentavos: 10_000, qtd: 2 }), item({ produtoId: "b", categorias: ["bikes"], precoCentavos: 300_000 })];
    const r = avaliarCupom(cupom({ abrangencia: "categoria", alvoIds: ["acess"], valor: 15 }), itens, agora);
    expect(r).toMatchObject({ ok: true, desconto: 3_000, descontoPorItem: [3_000, 0] });
  });

  it("valor fixo nunca passa do que vale o item", () => {
    const r = avaliarCupom(cupom({ tipo: "valor", valor: 50_000, abrangencia: "marca", alvoIds: ["m1"] }), [item({ precoCentavos: 20_000 })], agora);
    expect(r).toMatchObject({ ok: true, desconto: 20_000 });
  });

  it("recusa fora do período, esgotado, abaixo do mínimo, já usado e sem produto que valha", () => {
    const i = [item()];
    expect(avaliarCupom(cupom({ ativo: false }), i, agora).ok).toBe(false);
    expect(avaliarCupom(cupom({ fim: new Date("2026-12-01") }), i, agora)).toEqual({ ok: false, erro: "Este cupom já expirou." });
    expect(avaliarCupom(cupom({ inicio: new Date("2026-12-31") }), i, agora).ok).toBe(false);
    expect(avaliarCupom(cupom({ limiteUsos: 5, usos: 5 }), i, agora)).toEqual({ ok: false, erro: "Este cupom esgotou." });
    expect(avaliarCupom(cupom({ minimoCentavos: 20_000 }), i, agora).ok).toBe(false);
    expect(avaliarCupom(cupom({ usosPorDocumento: 1, usosDoDocumento: 1 }), i, agora)).toEqual({ ok: false, erro: "Você já usou este cupom." });
    expect(avaliarCupom(cupom({ abrangencia: "produtos", alvoIds: ["outro"] }), i, agora).ok).toBe(false);
  });

  it("primeira compra: avisa enquanto não sabe o CPF e recusa quem já comprou", () => {
    expect(avaliarCupom(cupom({ primeiraCompra: true }), [item()], agora)).toMatchObject({ ok: true, aviso: expect.stringContaining("primeira compra") });
    expect(avaliarCupom(cupom({ primeiraCompra: true, jaComprou: true }), [item()], agora).ok).toBe(false);
    expect(avaliarCupom(cupom({ primeiraCompra: true, jaComprou: false }), [item()], agora)).toMatchObject({ ok: true, aviso: null });
  });
});

describe("frete", () => {
  const pac: FormaFrete = {
    id: "pac",
    nome: "PAC",
    tipo: "tabela",
    prazoTexto: "",
    faixas: [
      { cepInicio: 1_000_000, cepFim: 99_999_999, valorCentavos: 8_000, pesoIncluidoGramas: 5_000, adicionalPorKgCentavos: 1_000, prazoDias: 8 },
      { cepInicio: 88_000_000, cepFim: 89_999_999, valorCentavos: 3_000, pesoIncluidoGramas: 5_000, adicionalPorKgCentavos: 500, prazoDias: 3 },
    ],
  };
  const sedex: FormaFrete = { id: "sedex", nome: "Sedex", tipo: "tabela", prazoTexto: "", faixas: [{ cepInicio: 88_000_000, cepFim: 89_999_999, valorCentavos: 6_000, pesoIncluidoGramas: 30_000, adicionalPorKgCentavos: 0, prazoDias: 1 }] };
  const retirada: FormaFrete = { id: "ret", nome: "Retirar na loja", tipo: "retirada", prazoTexto: "Em 1 dia útil", faixas: [] };

  it("a faixa mais estreita vence (exceção dentro da faixa geral)", () => {
    expect(faixaDoCep(pac.faixas, 88_701_000)?.valorCentavos).toBe(3_000);
    expect(faixaDoCep(pac.faixas, 1_310_000)?.valorCentavos).toBe(8_000);
    expect(faixaDoCep(sedex.faixas, 1_310_000)).toBeNull();
  });

  it("cobra o quilo excedente, soma o manuseio e esconde a forma sem faixa para o CEP", () => {
    const itens = [item({ pesoGramas: 15_500, manuseioDias: 2 }), item({ pesoGramas: null, qtd: 2 })]; // 17,5 kg
    const longe = opcoesDeFrete({ formas: [retirada, pac, sedex], gratis: [], cep: 1_310_000, itens, subtotalCentavos: 30_000, cupomFreteGratis: false });
    expect(longe.map((o) => o.formaId)).toEqual(["ret", "pac"]);
    expect(longe[1]).toMatchObject({ valorCentavos: 8_000 + 13 * 1_000, prazoDias: 10, prazoTexto: "10 dias úteis" });
  });

  it("frete grátis por regra (região, mínimo, só com bicicleta) e por cupom na opção paga mais barata", () => {
    const gratis = [{ formaId: "pac", cepInicio: 88_000_000, cepFim: 89_999_999, minimoCentavos: 29_900, somenteBicicletas: false }];
    const base = { formas: [retirada, pac, sedex], cep: 88_701_000, itens: [item()] };
    expect(opcoesDeFrete({ ...base, gratis, subtotalCentavos: 29_899, cupomFreteGratis: false })[1].valorCentavos).toBe(3_000);
    expect(opcoesDeFrete({ ...base, gratis, subtotalCentavos: 29_900, cupomFreteGratis: false })[1]).toMatchObject({ valorCentavos: 0, valorCheioCentavos: 3_000, gratisPor: "regra" });
    const soBike = [{ ...gratis[0], somenteBicicletas: true }];
    expect(opcoesDeFrete({ ...base, gratis: soBike, subtotalCentavos: 50_000, cupomFreteGratis: false })[1].gratisPor).toBeNull();
    expect(opcoesDeFrete({ ...base, itens: [item({ ehBike: true })], gratis: soBike, subtotalCentavos: 50_000, cupomFreteGratis: false })[1].gratisPor).toBe("regra");
    const comCupom = opcoesDeFrete({ ...base, gratis: [], subtotalCentavos: 10_000, cupomFreteGratis: true });
    expect(comCupom.map((o) => [o.formaId, o.valorCentavos, o.gratisPor])).toEqual([
      ["ret", 0, null],
      ["pac", 0, "cupom"],
      ["sedex", 6_000, null],
    ]);
  });
});

describe("totais", () => {
  const base = { subtotal: 100_000, descontoCupom: 0, cupomAcumulaPix: false, forma: "cartao" as const, parcelas: 10, descontoPix: 10, descontoCartao1x: 5, frete: 3_000 };

  it("cartão parcelado sem desconto; 1x e Pix com desconto à vista só nos produtos", () => {
    expect(totaisDoPedido(base).total).toBe(103_000);
    expect(totaisDoPedido({ ...base, parcelas: 1 })).toMatchObject({ descontoPagamento: 5_000, total: 98_000 });
    expect(totaisDoPedido({ ...base, forma: "pix" })).toMatchObject({ descontoPagamento: 10_000, total: 93_000, descontoPagamentoPct: 10 });
  });

  it("pagar na retirada: sem desconto à vista, mesmo em 1x", () => {
    expect(totaisDoPedido({ ...base, forma: "retirada", parcelas: 1 })).toMatchObject({ descontoPagamento: 0, total: 103_000, descontoPagamentoPct: 0 });
  });

  it("cupom que acumula: Pix sobre o valor já com cupom", () => {
    expect(totaisDoPedido({ ...base, forma: "pix", descontoCupom: 5_000, cupomAcumulaPix: true })).toMatchObject({ descontoCupom: 5_000, descontoPagamento: 9_500, total: 88_500, cupomAplicado: true });
  });

  it("cupom que não acumula: vale o maior desconto para o cliente", () => {
    expect(totaisDoPedido({ ...base, forma: "pix", descontoCupom: 5_000 })).toMatchObject({ descontoCupom: 0, descontoPagamento: 10_000, cupomAplicado: false });
    expect(totaisDoPedido({ ...base, forma: "pix", descontoCupom: 15_000 })).toMatchObject({ descontoCupom: 15_000, descontoPagamento: 0, cupomAplicado: true, total: 88_000 });
    expect(totaisDoPedido({ ...base, descontoCupom: 5_000 })).toMatchObject({ descontoCupom: 5_000, total: 98_000 });
  });

  it("só pedido com reserva pode ser cancelado sem estorno", () => {
    expect(podeCancelar("aguardando_pagamento")).toBe(true);
    expect(podeCancelar("pago")).toBe(false);
    expect(podeCancelar("cancelado")).toBe(false);
  });
});

describe("simulação da homologação", () => {
  it("só fora da produção", () => {
    expect(simulacaoLiberada({ APP_AMBIENTE: "homologacao" })).toBe(true);
    expect(simulacaoLiberada({})).toBe(true);
    expect(simulacaoLiberada({ APP_AMBIENTE: "producao" })).toBe(false);
  });
  it("a próxima etapa de cada status", () => {
    expect(simulacaoDoStatus("aguardando_pagamento")).toBe("pagamento");
    expect(simulacaoDoStatus("pago")).toBe("envio");
    expect(simulacaoDoStatus("faturado")).toBe("envio");
    expect(simulacaoDoStatus("enviado")).toBe("entrega");
    for (const s of ["em_analise", "bloqueado", "cancelado", "entregue"] as const) expect(simulacaoDoStatus(s)).toBeNull();
  });
});

describe("formas de pagamento (decisão de 10/12/2026)", () => {
  it("pagar na retirada só com a entrega retirada na loja", () => {
    expect(formaAceita("retirada", "retirada")).toBe(true);
    expect(formaAceita("retirada", "tabela")).toBe(false);
    expect(formaAceita("retirada", null)).toBe(false);
    expect(formaAceita("pix", "tabela")).toBe(true);
    expect(formaAceita("cartao", "retirada")).toBe(true);
  });

  it("nada a pagar só com total zero", () => {
    expect(nadaAPagar(0)).toBe(true);
    expect(nadaAPagar(1)).toBe(false);
  });

  it("reserva: 30 min no Pix e no cartão, 48 h na retirada", () => {
    const agora = Date.UTC(2026, 11, 10, 12);
    expect(EXPIRA_MINUTOS).toBe(30);
    expect(expiraEm("pix", agora).getTime() - agora).toBe(30 * 60_000);
    expect(expiraEm("cartao", agora).getTime() - agora).toBe(30 * 60_000);
    expect(expiraEm("retirada", agora).getTime() - agora).toBe(EXPIRA_RETIRADA_HORAS * 3_600_000);
  });
});

describe("status (decisão de 10/12/2026)", () => {
  it("sem \"autorizado\": NF autorizada é faturado", () => {
    expect(STATUS_PEDIDO as readonly string[]).not.toContain("autorizado");
    expect(Object.keys(ROTULO_STATUS)).toHaveLength(STATUS_PEDIDO.length);
  });
});
