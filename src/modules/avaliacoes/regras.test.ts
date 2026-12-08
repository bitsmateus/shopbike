import { describe, expect, it } from "vitest";
import { AvaliacaoEntrada, jsonLdAvaliacoes, nomePublico, PerguntaEntrada, resumoNotas } from "./regras";

describe("avaliações: regras", () => {
  it("nome público: primeiro nome e inicial", () => {
    expect(nomePublico("ana maria de SOUZA")).toBe("Ana S.");
    expect(nomePublico("  BRUNO ")).toBe("Bruno");
    expect(nomePublico("")).toBe("Cliente");
  });

  it("resumo: média com uma casa e distribuição; ignora nota inválida", () => {
    expect(resumoNotas([5, 4, 4, 3, 0, 6])).toEqual({ media: 4, total: 4, distribuicao: [0, 0, 1, 2, 1] });
    expect(resumoNotas([5, 5, 4])).toMatchObject({ media: 4.7, total: 3 });
    expect(resumoNotas([])).toEqual({ media: 0, total: 0, distribuicao: [0, 0, 0, 0, 0] });
  });

  it("entrada: nota de 1 a 5, texto mínimo e sem links", () => {
    expect(AvaliacaoEntrada.safeParse({ nota: 6, texto: "muito bom mesmo" }).success).toBe(false);
    expect(AvaliacaoEntrada.safeParse({ nota: 5, texto: "curto" }).success).toBe(false);
    expect(AvaliacaoEntrada.safeParse({ nota: 5, texto: "compre em www.outraloja.com" }).success).toBe(false);
    expect(AvaliacaoEntrada.parse({ nota: 4, texto: "  chegou rápido e bem embalado " })).toEqual({ nota: 4, titulo: "", texto: "chegou rápido e bem embalado" });
    expect(PerguntaEntrada.safeParse({ nome: "A", texto: "serve no aro 29?" }).success).toBe(false);
  });

  it("JSON-LD: só com avaliação publicada", () => {
    expect(jsonLdAvaliacoes(resumoNotas([]), [])).toEqual({});
    const ld = jsonLdAvaliacoes(resumoNotas([5, 4]), [{ nome: "Ana S.", nota: 5, texto: "Ótimo", titulo: "", data: "2026-12-08T10:00:00.000Z" }]);
    expect(ld).toMatchObject({ aggregateRating: { ratingValue: 4.5, reviewCount: 2 }, review: [{ author: { name: "Ana S." }, datePublished: "2026-12-08", reviewRating: { ratingValue: 5 } }] });
  });
});
