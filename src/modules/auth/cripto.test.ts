import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { chaveConfigurada, cifrar, cifrarBytes, decifrar, decifrarBytes, sha256 } from "./cripto";

describe("criptografia do segredo do autenticador", () => {
  beforeEach(() => {
    process.env.TOTP_CHAVE = randomBytes(32).toString("base64");
  });

  it("cifra e decifra", () => {
    const c = cifrar("JBSWY3DPEHPK3PXP");
    expect(c).toMatch(/^v1\./);
    expect(c).not.toContain("JBSWY3DPEHPK3PXP");
    expect(decifrar(c)).toBe("JBSWY3DPEHPK3PXP");
  });

  it("mesmo texto cifra diferente a cada vez", () => {
    expect(cifrar("abc")).not.toBe(cifrar("abc"));
  });

  it("recusa texto adulterado", () => {
    const [v, iv, tag, dados] = cifrar("abc").split(".");
    const outro = Buffer.from(dados, "base64url");
    outro[0] ^= 1;
    expect(() => decifrar([v, iv, tag, outro.toString("base64url")].join("."))).toThrow();
  });

  it("com outra chave não abre", () => {
    const c = cifrar("abc");
    process.env.TOTP_CHAVE = randomBytes(32).toString("base64");
    expect(() => decifrar(c)).toThrow();
  });

  it("chave ausente ou curta é detectada", () => {
    delete process.env.TOTP_CHAVE;
    expect(chaveConfigurada()).toBe(false);
    process.env.TOTP_CHAVE = randomBytes(16).toString("base64");
    expect(chaveConfigurada()).toBe(false);
    expect(() => cifrar("x")).toThrow(/TOTP_CHAVE/);
  });

  it("sha256 em hexadecimal", () => {
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("criptografia de arquivos (documentos do antifraude)", () => {
  beforeEach(() => {
    process.env.TOTP_CHAVE = randomBytes(32).toString("base64");
  });

  it("cifra e decifra bytes, sem deixar o conteúdo à vista", () => {
    const foto = Buffer.from("conteudo-da-foto-do-documento");
    const c = cifrarBytes(foto);
    expect(c.includes(foto)).toBe(false);
    expect(decifrarBytes(c).equals(foto)).toBe(true);
  });

  it("recusa arquivo adulterado e não abre com outra chave", () => {
    const c = cifrarBytes(Buffer.from("abc"));
    const adulterado = Buffer.from(c);
    adulterado[adulterado.length - 1] ^= 1;
    expect(() => decifrarBytes(adulterado)).toThrow();
    process.env.TOTP_CHAVE = randomBytes(32).toString("base64");
    expect(() => decifrarBytes(c)).toThrow();
  });
});
