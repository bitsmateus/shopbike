import { describe, expect, it } from "vitest";
import { base32, codigoNoPasso, conferirCodigo, deBase32, enderecoOtpauth, normalizarCodigoRecuperacao, novoSegredo, novosCodigosRecuperacao } from "./totp";

// Vetores oficiais da RFC 6238 (SHA-1, segredo "12345678901234567890"), últimos 6 dígitos
const SEGREDO_RFC = base32(Buffer.from("12345678901234567890"));
const VETORES: [number, string][] = [
  [59, "287082"],
  [1111111109, "081804"],
  [1111111111, "050471"],
  [1234567890, "005924"],
  [2000000000, "279037"],
  [20000000000, "353130"],
];

describe("código do autenticador (TOTP)", () => {
  it.each(VETORES)("RFC 6238: tempo %i → %s", (t, esperado) => {
    expect(codigoNoPasso(SEGREDO_RFC, Math.floor(t / 30))).toBe(esperado);
  });

  it("base32 vai e volta", () => {
    for (let i = 0; i < 20; i++) {
      const s = novoSegredo();
      expect(s).toMatch(/^[A-Z2-7]{32}$/);
      expect(base32(deBase32(s))).toBe(s);
    }
  });

  const agora = 1_700_000_000_000;
  const passo = Math.floor(agora / 30_000);
  const s = novoSegredo();

  it("aceita o código atual e 30 s antes ou depois (relógio do celular)", () => {
    expect(conferirCodigo(s, codigoNoPasso(s, passo), 0, agora)).toBe(passo);
    expect(conferirCodigo(s, codigoNoPasso(s, passo - 1), 0, agora)).toBe(passo - 1);
    expect(conferirCodigo(s, codigoNoPasso(s, passo + 1), 0, agora)).toBe(passo + 1);
  });

  it("recusa código de 1 minuto atrás", () => {
    expect(conferirCodigo(s, codigoNoPasso(s, passo - 2), 0, agora)).toBeNull();
  });

  it("recusa o mesmo código duas vezes", () => {
    expect(conferirCodigo(s, codigoNoPasso(s, passo), passo, agora)).toBeNull();
  });

  it("aceita espaços no meio e recusa formato errado", () => {
    const c = codigoNoPasso(s, passo);
    expect(conferirCodigo(s, `${c.slice(0, 3)} ${c.slice(3)}`, 0, agora)).toBe(passo);
    expect(conferirCodigo(s, "12345", 0, agora)).toBeNull();
    expect(conferirCodigo(s, "abcdef", 0, agora)).toBeNull();
  });

  it("endereço do QR Code tem emissor, conta e segredo", () => {
    const u = enderecoOtpauth("ABC", "fulano@loja.com");
    expect(u).toMatch(/^otpauth:\/\/totp\/ShopBike%3Afulano%40loja\.com\?/);
    expect(u).toContain("secret=ABC");
    expect(u).toContain("issuer=ShopBike");
  });

  it("10 códigos de recuperação únicos, no formato XXXX-XXXX, sem letras confusas", () => {
    const c = novosCodigosRecuperacao();
    expect(c).toHaveLength(10);
    expect(new Set(c).size).toBe(10);
    for (const x of c) expect(x).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(normalizarCodigoRecuperacao(" ab2c-d3ef ")).toBe("AB2CD3EF");
  });
});
