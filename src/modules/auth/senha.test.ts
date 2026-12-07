import { describe, expect, it } from "vitest";
import { conferirFantasma, conferirSenha, gerarHash, problemaDaSenha, SENHA_MINIMO } from "./senha";

// senhas fictícias, só para teste
const EXEMPLO = "Pedal#2026";

describe("senha", () => {
  it("mínimo de 8 caracteres", () => {
    expect(SENHA_MINIMO).toBe(8);
    expect(problemaDaSenha("Pedal12")).toMatch(/8 caracteres/);
    expect(problemaDaSenha("Pedal123")).toBeNull();
  });

  it("não pode conter o e-mail, repetir um caractere nem ser igual à atual", () => {
    expect(problemaDaSenha("admin1234", { email: "admin@loja.com" })).toMatch(/e-mail/);
    expect(problemaDaSenha("aaaaaaaaa")).toMatch(/repetido/);
    expect(problemaDaSenha("Bicicleta1", { atual: "Bicicleta1" })).toMatch(/diferente/);
    expect(problemaDaSenha("x".repeat(201))).toMatch(/200/);
  });

  it("guarda em Argon2id e confere", async () => {
    const h = await gerarHash(EXEMPLO);
    expect(h).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await conferirSenha(EXEMPLO, h)).toBe(true);
    expect(await conferirSenha(EXEMPLO.slice(0, -1), h)).toBe(false);
  });

  it("mesma senha gera hashes diferentes (sal aleatório)", async () => {
    expect(await gerarHash(EXEMPLO)).not.toBe(await gerarHash(EXEMPLO));
  });

  it("acentos digitados de formas diferentes contam como a mesma senha", async () => {
    const h = await gerarHash("Pedalção1"); // forma composta
    expect(await conferirSenha("Pedalção1", h)).toBe(true); // forma decomposta
  });

  it("hash inválido não derruba, só recusa", async () => {
    expect(await conferirSenha("x", "lixo")).toBe(false);
  });

  it("e-mail sem acesso sempre recusa", async () => {
    expect(await conferirFantasma("qualquer")).toBe(false);
  });
});
