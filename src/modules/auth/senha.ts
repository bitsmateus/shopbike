/*
 * Senhas do painel: Argon2id (DECISOES §10), em WebAssembly (hash-wasm), sem binário nativo.
 * Parâmetros mínimos recomendados pela OWASP para Argon2id: 19 MiB, 2 iterações, 1 via.
 */
import { randomBytes } from "node:crypto";
import { argon2id, argon2Verify } from "hash-wasm";

const PARAMETROS = { memorySize: 19_456, iterations: 2, parallelism: 1, hashLength: 32 } as const;
export const SENHA_MINIMO = 12;

export async function gerarHash(senha: string) {
  return argon2id({ ...PARAMETROS, password: senha.normalize("NFC"), salt: randomBytes(16), outputType: "encoded" });
}

export async function conferirSenha(senha: string, hash: string) {
  try {
    return await argon2Verify({ password: senha.normalize("NFC"), hash });
  } catch {
    return false;
  }
}

// Hash de uma senha qualquer: quando o e-mail não existe, conferimos contra ele mesmo assim,
// para a resposta levar o mesmo tempo e não revelar quais e-mails têm acesso.
let hashFantasma: Promise<string> | null = null;
export function conferirFantasma(senha: string) {
  hashFantasma ??= gerarHash(randomBytes(24).toString("base64"));
  return hashFantasma.then((h) => conferirSenha(senha, h)).then(() => false);
}

/** Problema da senha nova, ou null se ela serve. */
export function problemaDaSenha(nova: string, extras: { email?: string; atual?: string } = {}) {
  if (nova.length < SENHA_MINIMO) return `A senha precisa ter pelo menos ${SENHA_MINIMO} caracteres.`;
  if (nova.length > 200) return "A senha pode ter no máximo 200 caracteres.";
  if (extras.atual && nova === extras.atual) return "A senha nova precisa ser diferente da atual.";
  if (extras.email && nova.toLowerCase().includes(extras.email.split("@")[0].toLowerCase())) return "A senha não pode conter o seu e-mail.";
  if (/^(.)\1+$/.test(nova)) return "A senha não pode ser um caractere repetido.";
  return null;
}
