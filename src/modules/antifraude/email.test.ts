import { describe, expect, it } from "vitest";
import { emailComCaraDeGerado, emailDescartavel, emailLembraONome, regrasDoEmail } from "./email";

describe("sinais do e-mail no antifraude", () => {
  it("reconhece provedor descartável, inclusive subdomínio", () => {
    expect(emailDescartavel("x@mailinator.com")).toBe(true);
    expect(emailDescartavel("x@abc.yopmail.com")).toBe(true);
    expect(emailDescartavel("x@gmail.com")).toBe(false);
  });

  it("cara de gerado: 5+ números, 5+ consoantes ou letras e números misturados", () => {
    expect(emailComCaraDeGerado("joao48213@gmail.com")).toBe(true);
    expect(emailComCaraDeGerado("xkcdrtq@gmail.com")).toBe(true);
    expect(emailComCaraDeGerado("a7x2k9z@gmail.com")).toBe(true);
    // ano de nascimento (4 números) e e-mails comuns não pesam
    expect(emailComCaraDeGerado("joao1987@gmail.com")).toBe(false);
    expect(emailComCaraDeGerado("rafa.med@gmail.com")).toBe(false);
  });

  it("aceita nome, sobrenome, apelido e iniciais", () => {
    expect(emailLembraONome("rafa.med@gmail.com", "Rafael Medeiros")).toBe(true);
    expect(emailLembraONome("gabi.nunes@yahoo.com.br", "Gabriela Nunes")).toBe(true);
    expect(emailLembraONome("phc.compras@proton.me", "Paulo H. Castro")).toBe(true);
    expect(emailLembraONome("compras.rapida@gmail.com", "Lucas Ferreira Antunes")).toBe(false);
  });

  it("ignora acento e a etiqueta depois do +", () => {
    expect(emailLembraONome("jessica+loja@hotmail.com", "Jéssica Pacheco")).toBe(true);
  });

  it("cliente comum não dispara nenhuma regra de e-mail", () => {
    expect(regrasDoEmail("marcosvieira.mtb@gmail.com", "Marcos Vieira")).toEqual([]);
  });

  it("e-mail descartável e gerado dispara as três regras", () => {
    expect(regrasDoEmail("zx81234567@mailinator.com", "Ana Clara Bez")).toEqual(["email_descartavel", "email_gerado", "email_nome_diferente"]);
  });
});
