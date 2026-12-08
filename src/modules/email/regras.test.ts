import { describe, expect, it } from "vitest";
import { emailLiberado } from "./regras";

describe("trava de e-mail fora da produção", () => {
  it("produção envia para qualquer um", () => {
    expect(emailLiberado("cliente@gmail.com", { APP_AMBIENTE: "producao" })).toBe(true);
  });
  it("homologação e local sem lista não enviam", () => {
    expect(emailLiberado("cliente@gmail.com", { APP_AMBIENTE: "homologacao" })).toBe(false);
    expect(emailLiberado("cliente@gmail.com", {})).toBe(false);
  });
  it("libera endereço e domínio da lista, sem diferença de maiúsculas", () => {
    const env = { APP_AMBIENTE: "homologacao", EMAIL_PERMITIDOS: " equipe@loja.com , @ShopBike.com.br" };
    expect(emailLiberado("Equipe@Loja.com", env)).toBe(true);
    expect(emailLiberado("vendas@shopbike.com.br", env)).toBe(true);
    expect(emailLiberado("x@shopbike.com.br.golpe.com", env)).toBe(false);
    expect(emailLiberado("outra@loja.com", env)).toBe(false);
    expect(emailLiberado("invalido", env)).toBe(false);
  });
  it("* libera tudo", () => {
    expect(emailLiberado("qualquer@x.com", { EMAIL_PERMITIDOS: "*" })).toBe(true);
  });
});
