/*
 * Login, sessão e troca de senha do painel. Só roda no servidor.
 * - Token aleatório de 32 bytes no cookie; no banco fica só o SHA-256 dele.
 * - Sessão vale 12 horas a partir do login.
 * - 5 senhas erradas seguidas bloqueiam o usuário por 15 minutos.
 * Logs em JSON sem dados pessoais (só o id do usuário).
 */
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, ne, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { conferirFantasma, conferirSenha, gerarHash, problemaDaSenha } from "./senha";

export const COOKIE_SESSAO = "sb_sessao";
export const DURACAO_SESSAO_MS = 12 * 60 * 60 * 1000;
const LIMITE_FALHAS = 5;
const BLOQUEIO_MS = 15 * 60 * 1000;
const ATUALIZAR_USO_MS = 5 * 60 * 1000;

export type UsuarioSessao = { id: string; nome: string; email: string; perfil: string; deveTrocarSenha: boolean; sessaoId: string };

const log = (evento: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ nivel: "info", evento, ...extra }));
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const normalizarEmail = (email: string) => email.trim().toLowerCase();

function exigirBanco() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

export type ResultadoLogin = { ok: true; token: string; expiraEm: Date; deveTrocarSenha: boolean } | { ok: false; motivo: "credenciais" | "bloqueado" | "inativo"; minutos?: number };

export async function entrar(emailBruto: string, senha: string, contexto: { ip?: string; navegador?: string } = {}): Promise<ResultadoLogin> {
  const db = exigirBanco();
  const email = normalizarEmail(emailBruto);
  const [u] = await db.select().from(schema.usuario).where(eq(schema.usuario.email, email)).limit(1);

  if (!u) {
    await conferirFantasma(senha);
    log("auth.login_falhou", { motivo: "usuario_inexistente" });
    return { ok: false, motivo: "credenciais" };
  }
  if (u.bloqueadoAte && u.bloqueadoAte > new Date()) {
    log("auth.login_bloqueado", { usuario: u.id });
    return { ok: false, motivo: "bloqueado", minutos: Math.ceil((u.bloqueadoAte.getTime() - Date.now()) / 60_000) };
  }

  const certa = await conferirSenha(senha, u.senhaHash);
  if (!certa) {
    const falhas = u.tentativasFalhas + 1;
    const bloquear = falhas >= LIMITE_FALHAS;
    await db
      .update(schema.usuario)
      .set({ tentativasFalhas: bloquear ? 0 : falhas, bloqueadoAte: bloquear ? new Date(Date.now() + BLOQUEIO_MS) : u.bloqueadoAte })
      .where(eq(schema.usuario.id, u.id));
    log(bloquear ? "auth.usuario_bloqueado" : "auth.login_falhou", { usuario: u.id, motivo: "senha", falhas });
    return bloquear ? { ok: false, motivo: "bloqueado", minutos: BLOQUEIO_MS / 60_000 } : { ok: false, motivo: "credenciais" };
  }
  if (!u.ativo) {
    log("auth.login_falhou", { usuario: u.id, motivo: "inativo" });
    return { ok: false, motivo: "inativo" };
  }

  const token = randomBytes(32).toString("base64url");
  const expiraEm = new Date(Date.now() + DURACAO_SESSAO_MS);
  await db.insert(schema.sessao).values({ tokenHash: hashToken(token), usuarioId: u.id, expiraEm, ip: contexto.ip, navegador: contexto.navegador?.slice(0, 300) });
  await db.update(schema.usuario).set({ tentativasFalhas: 0, bloqueadoAte: null, ultimoAcesso: new Date() }).where(eq(schema.usuario.id, u.id));
  log("auth.login", { usuario: u.id });
  return { ok: true, token, expiraEm, deveTrocarSenha: u.deveTrocarSenha };
}

export async function validarToken(token: string | undefined): Promise<UsuarioSessao | null> {
  if (!token || token.length > 100) return null;
  const b = banco();
  if (!b) return null;
  const [linha] = await b.db
    .select({
      sessaoId: schema.sessao.id,
      ultimoUso: schema.sessao.ultimoUso,
      id: schema.usuario.id,
      nome: schema.usuario.nome,
      email: schema.usuario.email,
      perfil: schema.usuario.perfil,
      deveTrocarSenha: schema.usuario.deveTrocarSenha,
    })
    .from(schema.sessao)
    .innerJoin(schema.usuario, eq(schema.usuario.id, schema.sessao.usuarioId))
    .where(and(eq(schema.sessao.tokenHash, hashToken(token)), gt(schema.sessao.expiraEm, sql`now()`), eq(schema.usuario.ativo, true)))
    .limit(1);
  if (!linha) return null;
  if (Date.now() - linha.ultimoUso.getTime() > ATUALIZAR_USO_MS) {
    await b.db.update(schema.sessao).set({ ultimoUso: new Date() }).where(eq(schema.sessao.id, linha.sessaoId));
  }
  return { sessaoId: linha.sessaoId, id: linha.id, nome: linha.nome, email: linha.email, perfil: linha.perfil, deveTrocarSenha: linha.deveTrocarSenha };
}

export async function sair(token: string | undefined) {
  if (!token) return;
  const b = banco();
  if (!b) return;
  const apagadas = await b.db.delete(schema.sessao).where(eq(schema.sessao.tokenHash, hashToken(token))).returning({ usuario: schema.sessao.usuarioId });
  if (apagadas[0]) log("auth.logout", { usuario: apagadas[0].usuario });
}

export type ResultadoTroca = { ok: true } | { ok: false; erro: string };

/** Troca a senha e encerra as outras sessões do usuário (a atual continua). */
export async function trocarSenha(usuario: UsuarioSessao, atual: string, nova: string, confirmacao: string): Promise<ResultadoTroca> {
  const db = exigirBanco();
  if (nova !== confirmacao) return { ok: false, erro: "A confirmação não é igual à senha nova." };
  const problema = problemaDaSenha(nova, { email: usuario.email, atual });
  if (problema) return { ok: false, erro: problema };
  const [u] = await db.select({ senhaHash: schema.usuario.senhaHash }).from(schema.usuario).where(eq(schema.usuario.id, usuario.id)).limit(1);
  if (!u || !(await conferirSenha(atual, u.senhaHash))) {
    log("auth.troca_senha_falhou", { usuario: usuario.id });
    return { ok: false, erro: "A senha atual está errada." };
  }
  await db.update(schema.usuario).set({ senhaHash: await gerarHash(nova), deveTrocarSenha: false, senhaAlteradaEm: new Date() }).where(eq(schema.usuario.id, usuario.id));
  await db.delete(schema.sessao).where(and(eq(schema.sessao.usuarioId, usuario.id), ne(schema.sessao.id, usuario.sessaoId)));
  log("auth.senha_trocada", { usuario: usuario.id });
  return { ok: true };
}

export async function sessoesDoUsuario(usuarioId: string) {
  const db = exigirBanco();
  return db
    .select({ id: schema.sessao.id, criadaEm: schema.sessao.criadaEm, ultimoUso: schema.sessao.ultimoUso, ip: schema.sessao.ip, navegador: schema.sessao.navegador })
    .from(schema.sessao)
    .where(and(eq(schema.sessao.usuarioId, usuarioId), gt(schema.sessao.expiraEm, sql`now()`)))
    .orderBy(sql`${schema.sessao.ultimoUso} desc`);
}

export async function encerrarSessao(usuarioId: string, sessaoId: string) {
  const db = exigirBanco();
  await db.delete(schema.sessao).where(and(eq(schema.sessao.id, sessaoId), eq(schema.sessao.usuarioId, usuarioId)));
  log("auth.sessao_encerrada", { usuario: usuarioId });
}
