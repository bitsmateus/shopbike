import { describe, expect, it } from "vitest";
import { LIMITE_GLOBAL_PARCELAS, parcelasPermitidas, precoAVista, tabelaParcelas, valorParcela } from "./parcelamento";

describe("parcelamento", () => {
  it("oferece até 21x quando a parcela mínima permite", () => {
    expect(parcelasPermitidas(449_900)).toBe(21);
  });

  it("nunca passa do limite global, mesmo com regra maior", () => {
    expect(parcelasPermitidas(10_000_000, 36)).toBe(LIMITE_GLOBAL_PARCELAS);
  });

  it("respeita o limite da regra (categoria, marca ou produto)", () => {
    expect(parcelasPermitidas(2_499_900, 12)).toBe(12);
  });

  it("respeita a parcela mínima de R$ 50", () => {
    expect(parcelasPermitidas(29_900)).toBe(5); // 299 / 50 = 5,98 → 5x
    expect(parcelasPermitidas(5_000)).toBe(1);
  });

  it("à vista sempre pode, mesmo abaixo da parcela mínima ou com valor zero", () => {
    expect(parcelasPermitidas(1_990)).toBe(1);
    expect(parcelasPermitidas(0)).toBe(1);
    expect(parcelasPermitidas(100_000, 0)).toBe(1);
  });

  it("parcela sem juros arredonda o centavo para cima (a soma nunca fica abaixo do total)", () => {
    expect(valorParcela(449_900, 21)).toBe(21_424); // R$ 214,24
    for (const total of [100_000, 449_900, 99_999, 12_345]) {
      for (let n = 1; n <= 21; n++) expect(valorParcela(total, n) * n).toBeGreaterThanOrEqual(total);
    }
  });

  it("valores sempre inteiros (centavos)", () => {
    for (const total of [1, 99, 449_900, 2_538_800]) {
      expect(Number.isInteger(precoAVista(total))).toBe(true);
      for (const { valor } of tabelaParcelas(total)) expect(Number.isInteger(valor)).toBe(true);
    }
  });

  it("10% de desconto à vista (Pix ou cartão 1x)", () => {
    expect(precoAVista(449_900)).toBe(404_910); // R$ 4.049,10
  });

  it("tabela vai de 1x até o máximo permitido", () => {
    const t = tabelaParcelas(449_900);
    expect(t[0]).toEqual({ parcelas: 1, valor: 449_900 });
    expect(t.at(-1)!.parcelas).toBe(21);
  });
});
