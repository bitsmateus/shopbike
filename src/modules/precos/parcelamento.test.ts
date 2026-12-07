import { describe, expect, it } from "vitest";
import { CONFIG_PADRAO, LIMITE_GLOBAL_PARCELAS, limiteDaLoja, parcelamentoDe, parcelasPermitidas, precoAVista, regraDoCarrinho, regraDoProduto, tabelaParcelas, valorParcela, type RegraParcelamento } from "./parcelamento";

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

  it("desconto à vista configurável, só com inteiros", () => {
    expect(precoAVista(449_900, 5)).toBe(427_405);
    expect(precoAVista(449_900, 0)).toBe(449_900);
    expect(precoAVista(99_999, 7)).toBe(92_999); // 92.999,07 arredonda
  });

  it("parcela mínima e limite da loja vindos da configuração", () => {
    expect(parcelasPermitidas(449_900, 21, { limiteLoja: 10, parcelaMinimaCentavos: 100_000 })).toBe(4);
  });
});

describe("limite da Rede", () => {
  it("trava em 12x enquanto a Rede não confirmar acima de 12x", () => {
    expect(limiteDaLoja({ limiteParcelas: 21 }, false)).toBe(12);
    expect(limiteDaLoja({ limiteParcelas: 21 }, true)).toBe(21);
    expect(limiteDaLoja({ limiteParcelas: 10 }, false)).toBe(10);
    expect(limiteDaLoja({ limiteParcelas: 40 }, true)).toBe(21);
  });
});

describe("regra por produto, marca e categoria", () => {
  const regras: RegraParcelamento[] = [
    { id: "r1", tipo: "marca", alvoId: "specialized", maxParcelas: 10, parcelaMinimaCentavos: 10_000, ativo: true },
    { id: "r2", tipo: "categoria", alvoId: "pecas", maxParcelas: 6, parcelaMinimaCentavos: null, ativo: true },
    { id: "r3", tipo: "categoria", alvoId: "bicicletas", maxParcelas: 18, parcelaMinimaCentavos: null, ativo: true },
    { id: "r4", tipo: "marca", alvoId: "desligada", maxParcelas: 2, parcelaMinimaCentavos: null, ativo: false },
  ];
  const cfg = CONFIG_PADRAO;

  it("o limite do produto ganha de tudo", () => {
    const r = regraDoProduto({ limiteParcelas: 3, marcaId: "specialized", categorias: ["pecas"] }, regras, cfg, true);
    expect(r).toMatchObject({ maxParcelas: 3, origem: { tipo: "produto" } });
  });
  it("depois a marca, com a parcela mínima dela", () => {
    const r = regraDoProduto({ limiteParcelas: null, marcaId: "specialized", categorias: ["pecas"] }, regras, cfg, true);
    expect(r).toEqual({ maxParcelas: 10, parcelaMinimaCentavos: 10_000, origem: { tipo: "marca", alvoId: "specialized", regraId: "r1" } });
  });
  it("depois a categoria principal e, sem regra nela, as categorias acima", () => {
    expect(regraDoProduto({ limiteParcelas: null, marcaId: null, categorias: ["pecas"] }, regras, cfg, true).maxParcelas).toBe(6);
    expect(regraDoProduto({ limiteParcelas: null, marcaId: null, categorias: ["mtb", "bicicletas"] }, regras, cfg, true).origem.regraId).toBe("r3");
  });
  it("regra desligada não vale; sem regra, vale a loja", () => {
    expect(regraDoProduto({ limiteParcelas: null, marcaId: "desligada", categorias: [] }, regras, cfg, true)).toMatchObject({ maxParcelas: 21, origem: { tipo: "loja" } });
  });
  it("regra nenhuma passa do limite da Rede", () => {
    expect(regraDoProduto({ limiteParcelas: null, marcaId: null, categorias: ["bicicletas"] }, regras, cfg, false).maxParcelas).toBe(12);
    expect(regraDoProduto({ limiteParcelas: 18, marcaId: null, categorias: [] }, regras, cfg, false).maxParcelas).toBe(12);
  });
  it("carrinho: vale a regra mais restritiva", () => {
    const a = regraDoProduto({ limiteParcelas: null, marcaId: "specialized", categorias: [] }, regras, cfg, true);
    const b = regraDoProduto({ limiteParcelas: null, marcaId: null, categorias: ["bicicletas"] }, regras, cfg, true);
    expect(regraDoCarrinho([a, b], cfg, true)).toEqual({ maxParcelas: 10, parcelaMinimaCentavos: 10_000 });
    expect(regraDoCarrinho([], cfg, false)).toEqual({ maxParcelas: 12, parcelaMinimaCentavos: 5_000 });
  });
  it("texto da vitrine a partir da regra", () => {
    expect(parcelamentoDe(449_900, { maxParcelas: 10, parcelaMinimaCentavos: 10_000 })).toEqual({ parcelas: 10, valor: 44_990 });
    expect(parcelamentoDe(30_000, { maxParcelas: 10, parcelaMinimaCentavos: 10_000 })).toEqual({ parcelas: 3, valor: 10_000 });
  });
});
