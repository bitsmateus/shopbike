import { describe, expect, it } from "vitest";
import { chaveEndereco, dadosDoPedido, normalizarDado, normalizarEmail, normalizarTelefone, rotuloDado } from "./vinculos";

describe("normalização dos dados ligados", () => {
  it("e-mail: minúsculo, sem +etiqueta; no Gmail os pontos não contam", () => {
    expect(normalizarEmail(" Joao.Silva+loja@Gmail.com ")).toBe("joaosilva@gmail.com");
    expect(normalizarEmail("joao.silva@googlemail.com")).toBe("joaosilva@gmail.com");
    expect(normalizarEmail("joao.silva+x@empresa.com.br")).toBe("joao.silva@empresa.com.br");
    expect(normalizarEmail("sem-arroba")).toBeNull();
  });

  it("telefone: só DDD + número, com ou sem o 55", () => {
    expect(normalizarTelefone("(48) 99999-0000")).toBe("48999990000");
    expect(normalizarTelefone("+55 48 99999-0000")).toBe("48999990000");
    expect(normalizarTelefone("4836322030")).toBe("4836322030");
    expect(normalizarTelefone("99999")).toBeNull();
  });

  it("endereço: CEP + número + complemento; rua escrita diferente não muda a chave", () => {
    const a = chaveEndereco({ cep: "88701-000", numero: "100", complemento: "Apto. 3" });
    expect(a).toBe("88701000|100|apto3");
    expect(chaveEndereco({ cep: "88701000", numero: " 100 ", complemento: "apto 3" })).toBe(a);
    expect(chaveEndereco({ cep: "8870", numero: "100" })).toBeNull();
    expect(normalizarDado("endereco", "88701-000, 100, apto 3")).toBe(a);
  });

  it("documento aceita CPF e CNPJ; cartão só BIN + final", () => {
    expect(normalizarDado("documento", "529.982.247-25")).toBe("52998224725");
    expect(normalizarDado("documento", "13.140.533/0001-10")).toBe("13140533000110");
    expect(normalizarDado("documento", "123")).toBeNull();
    expect(normalizarDado("cartao", "516292 1234")).toBe("516292|1234");
    expect(normalizarDado("cartao", "516292******1234")).toBe("516292|1234");
    expect(normalizarDado("cartao", "5162921234567890")).toBeNull();
  });

  it("rótulos para o painel", () => {
    expect(rotuloDado("documento", "52998224725")).toBe("529.982.247-25");
    expect(rotuloDado("telefone", "48999990000")).toBe("(48) 99999-0000");
    expect(rotuloDado("endereco", "88701000|100|apto3")).toBe("CEP 88701-000, nº 100, apto3");
    expect(rotuloDado("cartao", "516292|1234")).toBe("516292••••••1234");
  });

  it("dados do pedido sem repetir (entrega igual à cobrança vira um vínculo só)", () => {
    const end = { cep: "88701-000", numero: "100", complemento: "" };
    const d = dadosDoPedido({ documento: "52998224725", email: "A@x.com", whatsapp: "48999990000", entrega: end, cobranca: end, aparelho: "abcdefghijklmnopqrstuv" });
    expect(d.map((x) => x.tipo)).toEqual(["documento", "email", "telefone", "endereco", "aparelho"]);
    expect(dadosDoPedido({ documento: "52998224725", email: "a@x.com", whatsapp: "1", entrega: null, cobranca: end, aparelho: "curto" }).map((x) => x.tipo)).toEqual(["documento", "email", "endereco"]);
  });

  it("um ou dois cartões (Passo 19); chave inválida fica de fora", () => {
    const base = { documento: "52998224725", email: "a@x.com", whatsapp: "1" };
    expect(dadosDoPedido({ ...base, cartao: "544828|0007" }).filter((x) => x.tipo === "cartao")).toEqual([{ tipo: "cartao", valor: "544828|0007" }]);
    expect(dadosDoPedido({ ...base, cartao: ["544828|0007", "411111|1111", "x", "544828|0007"] }).filter((x) => x.tipo === "cartao").map((x) => x.valor)).toEqual(["544828|0007", "411111|1111"]);
  });
});
