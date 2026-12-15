import { describe, expect, it } from "vitest";
import { DADOS_LOJA_PADRAO, DadosLojaSchema, formatarCnpj, formatarFone, jsonLdLoja, lerDadosLoja } from "./dados";

const base = { ...DADOS_LOJA_PADRAO };

describe("dados da loja", () => {
  it("limpa CNPJ, WhatsApp e Instagram", () => {
    const r = DadosLojaSchema.parse({ ...base, cnpj: "11.222.333/0001-81", whatsapp: "(48) 99999-0000", instagram: "https://instagram.com/shopbike/", email: " Atendimento@ShopBike.com.br " });
    expect(r).toMatchObject({ cnpj: "11222333000181", whatsapp: "48999990000", instagram: "shopbike", email: "atendimento@shopbike.com.br" });
    expect(DadosLojaSchema.parse({ ...base, instagram: "@@shopbike" }).instagram).toBe("shopbike");
  });

  it("recusa CNPJ, WhatsApp, e-mail e nome inválidos", () => {
    const erro = (d: object) => DadosLojaSchema.safeParse({ ...base, ...d }).error?.issues[0].message;
    expect(erro({ cnpj: "11.222.333/0001-82" })).toBe("CNPJ inválido.");
    expect(erro({ whatsapp: "9999" })).toMatch(/DDD/);
    expect(erro({ email: "nao-e-email" })).toBe("E-mail inválido.");
    expect(erro({ nome: "  " })).toBe("Informe o nome da loja.");
    expect(erro({ avisoCheckout: "x".repeat(301) })).toMatch(/300/);
  });

  it("o que está salvo errado volta ao padrão sem quebrar a loja", () => {
    expect(lerDadosLoja(null)).toEqual(DADOS_LOJA_PADRAO);
    expect(lerDadosLoja({ nome: "", cnpj: "123", avisoCheckout: "Feriado", whatsapp: 48 })).toEqual({ ...DADOS_LOJA_PADRAO, avisoCheckout: "Feriado" });
  });

  it("formata para a tela", () => {
    expect(formatarCnpj("11222333000181")).toBe("11.222.333/0001-81");
    expect(formatarFone("48999990000")).toBe("(48) 99999-0000");
    expect(formatarFone("4836260000")).toBe("(48) 3626-0000");
  });

  it("dados estruturados: só o que foi preenchido", () => {
    expect(jsonLdLoja(DADOS_LOJA_PADRAO, "https://loja.com")).toEqual({
      "@context": "https://schema.org",
      "@type": "BicycleStore",
      name: "ShopBike",
      url: "https://loja.com",
      logo: "https://loja.com/brand/shopbike.png",
    });
    expect(jsonLdLoja({ ...DADOS_LOJA_PADRAO, cnpj: "11222333000181", whatsapp: "48999990000", instagram: "shopbike" }, "https://loja.com")).toMatchObject({
      taxID: "11.222.333/0001-81",
      telephone: "+5548999990000",
      sameAs: ["https://www.instagram.com/shopbike"],
    });
  });
});
