import { describe, expect, it } from "vitest";
import { confirmarEmail, emailValido, lerIdentificador, mascararDocumento, mascararEmail, nascimentoValido, pedidoVisivel, problemaSenhaCliente } from "./regras";

describe("identificador do login", () => {
  it("aceita e-mail (normalizado) ou CPF/CNPJ válido; o resto é recusado", () => {
    expect(lerIdentificador("  Ana@Exemplo.COM ")).toEqual({ tipo: "email", email: "ana@exemplo.com" });
    expect(lerIdentificador("529.982.247-25")).toEqual({ tipo: "documento", documento: "52998224725" });
    expect(lerIdentificador("11.222.333/0001-81")).toEqual({ tipo: "documento", documento: "11222333000181" });
    expect(lerIdentificador("111.111.111-11")).toBeNull();
    expect(lerIdentificador("ana@")).toBeNull();
    expect(lerIdentificador("")).toBeNull();
    expect(emailValido("a@b.co")).toBe(true);
    expect(emailValido("sem arroba")).toBe(false);
  });
});

describe("máscaras", () => {
  it("esconde o miolo do documento e do e-mail", () => {
    expect(mascararDocumento("52998224725")).toBe("529.***.***-25");
    expect(mascararDocumento("11222333000181")).toBe("11.***.***/0001-**");
    expect(mascararEmail("Ana.Souza@gmail.com")).toBe("a***@g***.com");
  });
});

describe("nascimento", () => {
  const hoje = new Date("2026-12-08T12:00:00Z");
  it("data real, no passado, até 120 anos; vazio vale", () => {
    expect(nascimentoValido("", hoje)).toBe(true);
    expect(nascimentoValido("1990-05-20", hoje)).toBe(true);
    expect(nascimentoValido("1990-02-30", hoje)).toBe(false);
    expect(nascimentoValido("2027-01-01", hoje)).toBe(false);
    expect(nascimentoValido("1890-01-01", hoje)).toBe(false);
    expect(nascimentoValido("20/05/1990", hoje)).toBe(false);
  });
});

describe("pedidos visíveis e e-mails confirmados", () => {
  it("só o pedido feito com e-mail confirmado aparece", () => {
    expect(pedidoVisivel("Ana@Exemplo.com", ["ana@exemplo.com"])).toBe(true);
    expect(pedidoVisivel("golpe@exemplo.com", ["ana@exemplo.com"])).toBe(false);
    expect(pedidoVisivel("ana@exemplo.com", [])).toBe(false);
  });
  it("confirmar põe na frente sem repetir e guarda até 10", () => {
    expect(confirmarEmail(["a@x.com", "b@x.com"], "B@x.com")).toEqual(["b@x.com", "a@x.com"]);
    expect(confirmarEmail(Array.from({ length: 10 }, (_, i) => `${i}@x.com`), "novo@x.com")).toHaveLength(10);
  });
});

describe("senha do cliente", () => {
  it("mínimo 8; não pode ser o e-mail nem o CPF", () => {
    expect(problemaSenhaCliente("curta")).toContain("8");
    expect(problemaSenhaCliente("ana@exemplo.com", { email: "Ana@exemplo.com" })).toContain("e-mail");
    expect(problemaSenhaCliente("529.982.247-25", { documento: "52998224725" })).toContain("CPF");
    expect(problemaSenhaCliente("pedal-forte-2026", { email: "ana@exemplo.com", documento: "52998224725" })).toBeNull();
  });
});
