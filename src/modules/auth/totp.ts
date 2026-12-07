/*
 * Código de 6 dígitos do app autenticador (TOTP, RFC 6238): Google Authenticator, Microsoft
 * Authenticator, Authy etc. Funções puras, sem biblioteca: HMAC-SHA1, passos de 30 segundos.
 */
import { createHmac, randomBytes } from "node:crypto";

const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const PASSO_S = 30;

export function base32(buf: Buffer) {
  let bits = 0,
    valor = 0,
    saida = "";
  for (const byte of buf) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      saida += ALFABETO[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) saida += ALFABETO[(valor << (5 - bits)) & 31];
  return saida;
}

export function deBase32(texto: string) {
  const limpo = texto.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0,
    valor = 0;
  const bytes: number[] = [];
  for (const c of limpo) {
    valor = (valor << 5) | ALFABETO.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Segredo novo: 20 bytes (160 bits), em base32 como os apps esperam. */
export const novoSegredo = () => base32(randomBytes(20));

export function codigoNoPasso(segredo: string, passo: number) {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(passo));
  const h = createHmac("sha1", deBase32(segredo)).update(contador).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
}

export const passoAtual = (agoraMs = Date.now()) => Math.floor(agoraMs / 1000 / PASSO_S);

/**
 * Confere o código aceitando 30 s antes ou depois (relógio do celular adiantado/atrasado).
 * Devolve o passo usado, ou null. Passos já usados (<= ultimoPasso) são recusados.
 */
export function conferirCodigo(segredo: string, codigo: string, ultimoPasso = 0, agoraMs = Date.now()): number | null {
  const limpo = codigo.replace(/\s/g, "");
  if (!/^\d{6}$/.test(limpo)) return null;
  const atual = passoAtual(agoraMs);
  for (const p of [atual, atual - 1, atual + 1]) {
    if (p > ultimoPasso && codigoNoPasso(segredo, p) === limpo) return p;
  }
  return null;
}

/** Endereço que o app lê no QR Code. */
export function enderecoOtpauth(segredo: string, email: string, emissor = "ShopBike") {
  const rotulo = encodeURIComponent(`${emissor}:${email}`);
  return `otpauth://totp/${rotulo}?secret=${segredo}&issuer=${encodeURIComponent(emissor)}&algorithm=SHA1&digits=6&period=${PASSO_S}`;
}

/** 10 códigos de recuperação no formato XXXX-XXXX (sem letras parecidas: 0/O, 1/I). */
export function novosCodigosRecuperacao(qtd = 10) {
  const alfa = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: qtd }, () => {
    const b = randomBytes(8);
    const s = [...b].map((x) => alfa[x % alfa.length]).join("");
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}

export const normalizarCodigoRecuperacao = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");
