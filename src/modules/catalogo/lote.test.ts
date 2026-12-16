import { describe, expect, it } from "vitest";
import { descreverMudanca, resumoDoLote } from "./lote";

describe("edição em lote", () => {
  it("descreve a mudança para o histórico do produto", () => {
    expect(descreverMudanca({ tipo: "categoria", categoriaId: "x", modo: "trocar" }, "Pneu")).toBe("categoria → Pneu");
    expect(descreverMudanca({ tipo: "categoria", categoriaId: "x", modo: "adicionar" }, "Ofertas")).toBe("categoria adicionada: Ofertas");
    expect(descreverMudanca({ tipo: "marca", marcaId: null }, null)).toBe("marca → sem marca");
    expect(descreverMudanca({ tipo: "peso", peso: { pesoGramas: 800, alturaCm: null, larguraCm: 35, comprimentoCm: null } }, null)).toBe("peso → 800 g, largura 35 cm");
  });

  it("resume o resultado para o aviso da tela", () => {
    expect(resumoDoLote({ tipo: "categoria", categoriaId: "x", modo: "trocar" }, 1_250, "Pneu")).toBe("1.250 produtos agora em Pneu");
    expect(resumoDoLote({ tipo: "marca", marcaId: "m" }, 1, "Shimano")).toBe("1 produto com a marca Shimano");
    expect(resumoDoLote({ tipo: "peso", peso: { pesoGramas: 16_000, alturaCm: null, larguraCm: null, comprimentoCm: null } }, 3, null)).toBe("3 produtos com peso 16.000 g");
    expect(resumoDoLote({ tipo: "marca", marcaId: null }, 0, null)).toBe("Nada mudou");
  });
});
