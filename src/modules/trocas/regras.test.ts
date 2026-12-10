import { describe, expect, it } from "vitest";
import { avisosDePrazo, clientePodePedir, codigoVale, numeroTroca, podeMudar, qtdDisponivel, RESOLUCOES_ATIVAS, saldoDoVale, TIPOS_ABERTOS, VALE_VALIDADE_DIAS, valorDevolvido } from "./regras";

describe("trocas: regras", () => {
  it("fluxo: só avança uma etapa; recusa antes de concluir; concluída e recusada não mudam", () => {
    expect(podeMudar("solicitada", "aprovada")).toBe(true);
    expect(podeMudar("solicitada", "recebida")).toBe(false);
    expect(podeMudar("aprovada", "recebida")).toBe(true);
    expect(podeMudar("recebida", "concluida")).toBe(true);
    expect(podeMudar("recebida", "recusada")).toBe(true);
    expect(podeMudar("concluida", "recusada")).toBe(false);
    expect(podeMudar("recusada", "aprovada")).toBe(false);
  });

  it("valor devolvido: proporcional ao que foi pago pelos produtos, sem frete", () => {
    // sem desconto: 2 x R$ 100, frete R$ 20, total R$ 220 → devolver 1 = R$ 100
    expect(valorDevolvido({ subtotalCentavos: 20_000, freteCentavos: 2_000, totalCentavos: 22_000 }, { precoUnitarioCentavos: 10_000, qtd: 2, descontoCentavos: 0 }, 1)).toBe(10_000);
    // Pix 10% sobre R$ 200 (total 200 - 20 + 20 frete = 200): devolver tudo = R$ 180
    expect(valorDevolvido({ subtotalCentavos: 20_000, freteCentavos: 2_000, totalCentavos: 20_000 }, { precoUnitarioCentavos: 10_000, qtd: 2, descontoCentavos: 0 }, 2)).toBe(18_000);
    // desconto no item e mais de um item no pedido
    expect(valorDevolvido({ subtotalCentavos: 30_000, freteCentavos: 0, totalCentavos: 30_000 }, { precoUnitarioCentavos: 10_000, qtd: 1, descontoCentavos: 1_000 }, 1)).toBe(9_000);
    // nunca mais que o comprado; zero ou negativo = 0
    expect(valorDevolvido({ subtotalCentavos: 10_000, freteCentavos: 0, totalCentavos: 10_000 }, { precoUnitarioCentavos: 10_000, qtd: 1, descontoCentavos: 0 }, 5)).toBe(10_000);
    expect(valorDevolvido({ subtotalCentavos: 10_000, freteCentavos: 0, totalCentavos: 10_000 }, { precoUnitarioCentavos: 10_000, qtd: 1, descontoCentavos: 0 }, 0)).toBe(0);
  });

  it("prazo: arrependimento em 7 dias, o resto em 90; o cliente só pede depois de a peça sair", () => {
    expect(avisosDePrazo("Arrependimento (7 dias)", 5)).toEqual([]);
    expect(avisosDePrazo("Arrependimento (7 dias)", 8)).toHaveLength(1);
    expect(avisosDePrazo("Tamanho não serviu", 30)).toEqual([]);
    expect(avisosDePrazo("Produto com defeito", 91)).toHaveLength(1);
    expect(clientePodePedir("entregue", 10)).toBe(true);
    expect(clientePodePedir("enviado", 10)).toBe(true);
    expect(clientePodePedir("pago", 1)).toBe(false);
    expect(clientePodePedir("entregue", 91)).toBe(false);
  });

  it("quantidade disponível, número e código do vale", () => {
    expect(qtdDisponivel(3, 1)).toBe(2);
    expect(qtdDisponivel(1, 2)).toBe(0);
    expect(numeroTroca(1001)).toBe("T-1001");
    expect(codigoVale(() => 0)).toBe("VALE-AAAAAAAA");
    expect(codigoVale()).toMatch(/^VALE-[A-HJ-NP-Z2-9]{8}$/);
  });
});

describe("trocas: política da ShopBike (decisão de 10/12/2026)", () => {
  it("só devolução e garantia, resolvidas com estorno ou vale", () => {
    expect([...TIPOS_ABERTOS]).toEqual(["devolucao"]);
    expect([...RESOLUCOES_ATIVAS].sort()).toEqual(["estorno", "vale"]);
  });

  it("vale de 365 dias; o saldo de uma compra menor fica guardado", () => {
    expect(VALE_VALIDADE_DIAS).toBe(365);
    expect(saldoDoVale(50_000, 32_000)).toBe(18_000);
    expect(saldoDoVale(50_000, 50_000)).toBe(0);
    expect(saldoDoVale(50_000, 80_000)).toBe(0);
    expect(saldoDoVale(50_000, -1)).toBe(50_000);
  });
});
