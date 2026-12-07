/* Apoio aos testes de integração: criar usuários, fazer o papel do celular e ler o banco. */
import { vi } from "vitest";
import { eq } from "drizzle-orm";
import { banco, schema } from "@/db";
import { gerarHash } from "@/modules/auth/senha";
import { codigoNoPasso } from "@/modules/auth/totp";

export const db = () => banco()!.db;

let n = 0;
/** Cria um usuário direto no banco (como faria o convite) e devolve id, e-mail e senha. */
export async function criarUsuario(opcoes: { perfil?: string; senha?: string; nome?: string } = {}) {
  n++;
  const email = `pessoa${n}.${Date.now()}@exemplo.com`;
  const senha = opcoes.senha ?? `Senha#${n}teste`;
  const [u] = await db()
    .insert(schema.usuario)
    .values({ nome: opcoes.nome ?? `Pessoa ${n}`, email, senhaHash: await gerarHash(senha), perfil: opcoes.perfil ?? "Administrador" })
    .returning();
  return { ...u, senha };
}

/** Relógio controlado: o código do autenticador muda a cada 30 s. */
export function relogio() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now());
  return {
    passo: () => Math.floor(Date.now() / 30_000),
    avancar: (segundos = 30) => vi.setSystemTime(Date.now() + segundos * 1000),
    parar: () => vi.useRealTimers(),
  };
}

/** O que o app autenticador mostraria agora. */
export const codigoAgora = (segredo: string) => codigoNoPasso(segredo, Math.floor(Date.now() / 30_000));

export async function usuarioPorId(id: string) {
  const [u] = await db().select().from(schema.usuario).where(eq(schema.usuario.id, id));
  return u;
}

export async function auditoriaDe(usuarioId: string) {
  return (await db().select().from(schema.auditoria).where(eq(schema.auditoria.usuarioId, usuarioId))).map((a) => a.acao);
}
