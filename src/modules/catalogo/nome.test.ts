import { describe, expect, it } from "vitest";
import { ajustarNome, estaEmMaiusculas, nomeEmCaixaNormal } from "./nome";

describe("nome em caixa normal", () => {
  it("nomes reais da Bruning", () => {
    expect(nomeEmCaixaNormal("PNEU 29X2.2 KENDA REGIO K1256 PRETO")).toBe("Pneu 29x2.2 Kenda Regio K1256 Preto");
    expect(nomeEmCaixaNormal("BLOCAGEM DE SELIM ALUMINIO 60MM PRETO")).toBe("Blocagem de Selim Alumínio 60mm Preto");
    expect(nomeEmCaixaNormal("CORRENTE SHIMANO CAPREO CN-HG53-9 CINZA 9V 114L")).toBe("Corrente Shimano Capreo CN-HG53-9 Cinza 9V 114L");
    expect(nomeEmCaixaNormal("CARAMANHOLA GBK ICE TERMICA BRANCA/PRETA 700ML")).toBe("Caramanhola GBK Ice Térmica Branca/Preta 700ml");
    expect(nomeEmCaixaNormal("BLOCO DE AJUSTE P/BL-T400 C/PARAF DIR")).toBe("Bloco de Ajuste p/BL-T400 c/Paraf Dir");
    expect(nomeEmCaixaNormal("BICICLETA SEMINOVA A29 SPECIALIZED TERO 3 NX 12V VERDE T-17")).toBe("Bicicleta Seminova A29 Specialized Tero 3 NX 12V Verde T-17");
    expect(nomeEmCaixaNormal("GUIDÃO DOWN HILL ALUMÍNIO ALTO 31,8 MM X 700 MM PRETO (13563)")).toBe("Guidão Down Hill Alumínio Alto 31,8 mm x 700 mm Preto (13563)");
    expect(nomeEmCaixaNormal("EIXO PASSANTE ICTUS TRAS C/ARRUELA CONICA 12MMX148MM")).toBe("Eixo Passante Ictus Trás c/Arruela Cônica 12mmx148mm");
    expect(nomeEmCaixaNormal("MAO DE OBRA REVISAO GERAL")).toBe("Mão de Obra Revisão Geral");
  });

  it("siglas, palavras sem vogal e tamanho sozinho ficam em maiúsculas", () => {
    expect(nomeEmCaixaNormal("SELIM ELLEVEN MTB VAZADO")).toBe("Selim Elleven MTB Vazado");
    expect(nomeEmCaixaNormal("CORRENTE KMC Z7")).toBe("Corrente KMC Z7");
    expect(nomeEmCaixaNormal("CAMISA FURBO TAM P")).toBe("Camisa Furbo Tam P");
  });

  it("palavra curta no começo é maiúscula; no meio, minúscula", () => {
    expect(nomeEmCaixaNormal("DE ROSA BIKE COM CESTA")).toBe("De Rosa Bike com Cesta");
  });

  it("nome que já tem minúsculas não é tocado", () => {
    expect(nomeEmCaixaNormal("Pneu Kenda 29")).toBeNull();
    expect(nomeEmCaixaNormal("PNEU Kenda")).toBeNull();
    expect(estaEmMaiusculas("PNEU 29")).toBe(true);
    expect(estaEmMaiusculas("29 / 700")).toBe(false);
  });

  it("sem mudança devolve null", () => {
    expect(nomeEmCaixaNormal("MTB 29")).toBeNull();
  });
});

describe("ajuste leve de nome em caixa mista", () => {
  it("só mexe em palavra toda minúscula ou só com inicial", () => {
    expect(ajustarNome("Mao de Obra Revisão de Canote")).toBe("Mão de Obra Revisão de Canote");
    expect(ajustarNome("Parafuso Expander Para Bicicleta")).toBe("Parafuso Expander para Bicicleta");
    expect(ajustarNome("Óculos HB Apex Light Matte Black")).toBe("Óculos HB Apex Light Matte Black");
    expect(ajustarNome("de rosa bike")).toBe("De Rosa Bike");
  });
});
