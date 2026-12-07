/*
 * Criptografia do segredo do autenticador no banco (AES-256-GCM).
 * A chave vem de TOTP_CHAVE (32 bytes em base64). Quem tiver só uma cópia do banco
 * não consegue gerar os códigos.
 */
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

function chave() {
  const bruta = process.env.TOTP_CHAVE ?? "";
  const k = Buffer.from(bruta, "base64");
  if (k.length !== 32) throw new Error("TOTP_CHAVE ausente ou inválida (precisa de 32 bytes em base64)");
  return k;
}

export const chaveConfigurada = () => {
  try {
    chave();
    return true;
  } catch {
    return false;
  }
};

export function cifrar(texto: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chave(), iv);
  const dados = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${dados.toString("base64url")}`;
}

export function decifrar(guardado: string) {
  const [versao, iv, tag, dados] = guardado.split(".");
  if (versao !== "v1") throw new Error("formato de segredo desconhecido");
  const d = createDecipheriv("aes-256-gcm", chave(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(dados, "base64url")), d.final()]).toString("utf8");
}

export const sha256 = (t: string) => createHash("sha256").update(t).digest("hex");

/*
 * Arquivos sensíveis (documentos do antifraude): AES-256-GCM com uma chave derivada da mesma
 * TOTP_CHAVE (HKDF, rótulo próprio), para não exigir mais um segredo. Formato: versão (1 byte),
 * IV (12), tag (16) e os dados.
 */
const chaveArquivos = () => Buffer.from(hkdfSync("sha256", chave(), Buffer.alloc(0), "shopbike/documentos/v1", 32));

export function cifrarBytes(dados: Buffer) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chaveArquivos(), iv);
  const corpo = Buffer.concat([c.update(dados), c.final()]);
  return Buffer.concat([Buffer.from([1]), iv, c.getAuthTag(), corpo]);
}

export function decifrarBytes(guardado: Buffer) {
  if (guardado[0] !== 1) throw new Error("formato de arquivo cifrado desconhecido");
  const d = createDecipheriv("aes-256-gcm", chaveArquivos(), guardado.subarray(1, 13));
  d.setAuthTag(guardado.subarray(13, 29));
  return Buffer.concat([d.update(guardado.subarray(29)), d.final()]);
}
