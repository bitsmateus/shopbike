import { describe, expect, it } from "vitest";
import { lerPesoPadrao, padraoEfetivo, pesoSugerido } from "./peso-categoria";

describe("peso padrão por categoria", () => {
  it("sugere pelo começo das palavras do endereço, do mais específico ao geral", () => {
    expect(pesoSugerido("camara-de-ar")?.pesoGramas).toBe(200);
    expect(pesoSugerido("Câmara de ar")?.pesoGramas).toBe(200);
    expect(pesoSugerido("e-bike-seminova")?.pesoGramas).toBe(25_000);
    expect(pesoSugerido("mountain-bike")).toEqual({ pesoGramas: 16_000, alturaCm: 80, larguraCm: 25, comprimentoCm: 140 });
    expect(pesoSugerido("bicicletas")?.pesoGramas).toBe(16_000);
    expect(pesoSugerido("aros")?.pesoGramas).toBe(800);
    // "farol" não é "aro"
    expect(pesoSugerido("farol")?.pesoGramas).toBe(200);
    expect(pesoSugerido("cosmeticos")).toBeNull();
  });

  it("vale o padrão da categoria ou o da mãe mais próxima", () => {
    const p = { pesoGramas: 800, alturaCm: null, larguraCm: null, comprimentoCm: null };
    const cats = [
      { id: "pecas", paiId: null, padrao: p },
      { id: "pneu", paiId: "pecas", padrao: null },
      { id: "solta", paiId: null, padrao: null },
    ];
    expect(padraoEfetivo("pneu", cats)).toBe(p);
    expect(padraoEfetivo("solta", cats)).toBeNull();
  });

  it("valida o formulário: vazio tira o padrão; peso e medidas inteiros no limite", () => {
    expect(lerPesoPadrao({ peso: "", altura: "", largura: "", comprimento: "" })).toEqual({ ok: true, padrao: null });
    expect(lerPesoPadrao({ peso: "800", altura: "10", largura: "", comprimento: "35" })).toEqual({ ok: true, padrao: { pesoGramas: 800, alturaCm: 10, larguraCm: null, comprimentoCm: 35 } });
    expect(lerPesoPadrao({ peso: "", altura: "10", largura: "", comprimento: "" }).ok).toBe(false);
    expect(lerPesoPadrao({ peso: "0", altura: "", largura: "", comprimento: "" }).ok).toBe(false);
    expect(lerPesoPadrao({ peso: "1,5", altura: "", largura: "", comprimento: "" }).ok).toBe(false);
    expect(lerPesoPadrao({ peso: "500", altura: "301", largura: "", comprimento: "" }).ok).toBe(false);
  });
});
