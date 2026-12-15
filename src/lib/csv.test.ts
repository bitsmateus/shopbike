import { describe, expect, it } from "vitest";
import { celulaCsv, montarCsv, reaisCsv } from "./csv";

describe("csv", () => {
  it("aspas só quando precisa, com aspas internas dobradas", () => {
    expect(celulaCsv("Bike 29")).toBe("Bike 29");
    expect(celulaCsv('Pneu 29" x 2.2; preto')).toBe('"Pneu 29"" x 2.2; preto"');
    expect(celulaCsv("linha 1\nlinha 2")).toBe('"linha 1\nlinha 2"');
    expect(celulaCsv("a,b", ",")).toBe('"a,b"');
    expect(celulaCsv(null)).toBe("");
    expect(celulaCsv(12)).toBe("12");
  });

  it("texto que viraria fórmula no Excel entra com apóstrofo (menos quando é feed lido por máquina)", () => {
    expect(celulaCsv('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(celulaCsv("+55")).toBe("'+55");
    expect(celulaCsv("-10")).toBe("'-10");
    expect(celulaCsv("@x")).toBe("'@x");
    expect(celulaCsv("- Quadro alumínio", ",", false)).toBe("- Quadro alumínio");
  });

  it("planilha com BOM, ponto e vírgula e CRLF; reais com vírgula", () => {
    expect(
      montarCsv([
        ["a", "b"],
        [1, null],
      ]),
    ).toBe("﻿a;b\r\n1;");
    expect(reaisCsv(129_990)).toBe("1299,90");
    expect(reaisCsv(null)).toBe("");
  });
});
