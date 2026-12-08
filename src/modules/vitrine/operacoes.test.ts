import { describe, expect, it } from "vitest";
import { trocarUrls, urlsLegadas } from "./operacoes";

const A = "/api/vitrine/midia/0b6f3a52-1d1e-4c3b-9f7a-111111111111.png";
const B = "/api/vitrine/midia/0b6f3a52-1d1e-4c3b-9f7a-222222222222.jpg";

describe("imagens da vitrine da Etapa 0", () => {
  it("acha as URLs da pasta antiga sem repetir", () => {
    const json = JSON.stringify({ a: A, b: [A, B], c: "/api/midia/x/480.webp", d: "texto com /api/vitrine/midia/nada" });
    expect(urlsLegadas(json)).toEqual([A, B]);
  });

  it("troca só as URLs inteiras que têm destino; o resto fica igual e o JSON continua válido", () => {
    const json = JSON.stringify({ imagem: A, outra: B, texto: `veja ${A}` });
    const novo = JSON.parse(trocarUrls(json, new Map([[A, "/api/midia/0b6f3a52-1d1e-4c3b-9f7a-333333333333/1440.webp"]])));
    expect(novo).toEqual({ imagem: "/api/midia/0b6f3a52-1d1e-4c3b-9f7a-333333333333/1440.webp", outra: B, texto: `veja ${A}` });
    expect(trocarUrls(json, new Map())).toBe(json);
  });
});
