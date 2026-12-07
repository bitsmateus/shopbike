/*
 * Login, verificação em duas etapas, sessão, senha e redefinição. Só roda no servidor.
 *
 * Fluxo de entrada:
 *   senha certa ─┬─ computador lembrado (30 dias) e autenticador ativo ──► sessão
 *                ├─ autenticador ativo ─────────► "verificar"  (código de 6 dígitos ou de recuperação)
 *                └─ autenticador não configurado ► "configurar" (QR Code, obrigatório)
 *
 * Tokens (sessão, desafio, computador lembrado, redefinição) são aleatórios de 32 bytes;
 * no banco fica só o SHA-256. Logs em JSON só com o id do usuário.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import QRCode from "qrcode";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import { permissoesEfetivas, type Permissao } from "./permissoes";
import { cifrar, decifrar, sha256 } from "./cripto";
import { conferirFantasma, conferirSenha, gerarHash, problemaDaSenha } from "./senha";
import { conferirCodigo, enderecoOtpauth, normalizarCodigoRecuperacao, novoSegredo, novosCodigosRecuperacao } from "./totp";

export const COOKIE_SESSAO = "sb_sessao";
export const COOKIE_DESAFIO = "sb_desafio";
export const COOKIE_DISPOSITIVO = "sb_dispositivo";
export const DURACAO_SESSAO_MS = 12 * 60 * 60 * 1000;
export const DURACAO_DESAFIO_MS = 10 * 60 * 1000;
export const DURACAO_DISPOSITIVO_MS = 30 * 24 * 60 * 60 * 1000;
export const DURACAO_REDEFINICAO_MS = 30 * 60 * 1000;
const LIMITE_FALHAS = 5;
const BLOQUEIO_MS = 15 * 60 * 1000;
const LIMITE_CODIGOS_ERRADOS = 5;
const LIMITE_REDEFINICOES_HORA = 3;
const ATUALIZAR_USO_MS = 5 * 60 * 1000;

export type UsuarioSessao = { id: string; nome: string; email: string; perfil: string; permissoes: Permissao[]; deveTrocarSenha: boolean; sessaoId: string };
export type Contexto = { ip?: string; navegador?: string };
export type NovoToken = { token: string; expiraEm: Date };

const log = (evento: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ nivel: "info", evento, ...extra }));
type Quem = { id: string; nome: string };
const acesso = (acao: string, descricao: string, usuario: Quem | null, ctx: Contexto = {}, sucesso = true, detalhe?: Record<string, unknown>) =>
  registrar({ categoria: "acesso", acao, descricao, usuario, ip: ctx.ip, sucesso, detalhe: { ...detalhe, ...(ctx.navegador ? { navegador: ctx.navegador.slice(0, 120) } : {}) } });
const novoToken = () => randomBytes(32).toString("base64url");
export const normalizarEmail = (email: string) => email.trim().toLowerCase();

function exigirBanco() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

async function criarSessao(u: Quem, ctx: Contexto, como: string): Promise<NovoToken> {
  const usuarioId = u.id;
  const db = exigirBanco();
  const token = novoToken();
  const expiraEm = new Date(Date.now() + DURACAO_SESSAO_MS);
  await db.insert(schema.sessao).values({ tokenHash: sha256(token), usuarioId, expiraEm, ip: ctx.ip, navegador: ctx.navegador?.slice(0, 300) });
  await db.update(schema.usuario).set({ ultimoAcesso: new Date() }).where(eq(schema.usuario.id, usuarioId));
  log("auth.login", { usuario: usuarioId });
  await acesso("auth.login", `Entrou no painel (${como})`, u, ctx);
  return { token, expiraEm };
}

async function lembrarDispositivo(u: Quem, ctx: Contexto): Promise<NovoToken> {
  const usuarioId = u.id;
  const nomeDe = u.nome;
  const db = exigirBanco();
  const token = novoToken();
  const expiraEm = new Date(Date.now() + DURACAO_DISPOSITIVO_MS);
  await db.insert(schema.dispositivoConfiavel).values({ tokenHash: sha256(token), usuarioId, expiraEm, ip: ctx.ip, navegador: ctx.navegador?.slice(0, 300) });
  log("auth.dispositivo_lembrado", { usuario: usuarioId });
  await acesso("auth.dispositivo_lembrado", "Pediu para lembrar este computador por 30 dias", { id: usuarioId, nome: nomeDe }, ctx);
  return { token, expiraEm };
}

/* ---------------------------------------------------------------- entrar (senha) */

export type ResultadoLogin =
  | { ok: true; etapa: "sessao"; sessao: NovoToken; deveTrocarSenha: boolean }
  | { ok: true; etapa: "verificar" | "configurar"; desafio: NovoToken }
  | { ok: false; motivo: "credenciais" | "bloqueado" | "inativo"; minutos?: number };

export async function entrar(emailBruto: string, senha: string, ctx: Contexto = {}, tokenDispositivo?: string): Promise<ResultadoLogin> {
  const db = exigirBanco();
  const [u] = await db.select().from(schema.usuario).where(eq(schema.usuario.email, normalizarEmail(emailBruto))).limit(1);

  if (!u) {
    await conferirFantasma(senha);
    log("auth.login_falhou", { motivo: "usuario_inexistente" });
    await acesso("auth.email_desconhecido", "Tentativa de entrar com e-mail sem acesso", null, ctx, false);
    return { ok: false, motivo: "credenciais" };
  }
  if (u.bloqueadoAte && u.bloqueadoAte > new Date()) {
    log("auth.login_bloqueado", { usuario: u.id });
    await acesso("auth.login_bloqueado", "Tentou entrar com o acesso bloqueado", u, ctx, false);
    return { ok: false, motivo: "bloqueado", minutos: Math.ceil((u.bloqueadoAte.getTime() - Date.now()) / 60_000) };
  }
  if (!(await conferirSenha(senha, u.senhaHash))) {
    const falhas = u.tentativasFalhas + 1;
    const bloquear = falhas >= LIMITE_FALHAS;
    await db
      .update(schema.usuario)
      .set({ tentativasFalhas: bloquear ? 0 : falhas, bloqueadoAte: bloquear ? new Date(Date.now() + BLOQUEIO_MS) : u.bloqueadoAte })
      .where(eq(schema.usuario.id, u.id));
    log(bloquear ? "auth.usuario_bloqueado" : "auth.login_falhou", { usuario: u.id, motivo: "senha", falhas });
    await acesso(bloquear ? "auth.usuario_bloqueado" : "auth.senha_errada", bloquear ? `Senha errada ${falhas} vezes: acesso bloqueado por 15 minutos` : "Senha errada ao entrar", u, ctx, false);
    return bloquear ? { ok: false, motivo: "bloqueado", minutos: BLOQUEIO_MS / 60_000 } : { ok: false, motivo: "credenciais" };
  }
  if (!u.ativo) {
    log("auth.login_falhou", { usuario: u.id, motivo: "inativo" });
    await acesso("auth.login_inativo", "Tentou entrar com o acesso desativado", u, ctx, false);
    return { ok: false, motivo: "inativo" };
  }
  await db.update(schema.usuario).set({ tentativasFalhas: 0, bloqueadoAte: null }).where(eq(schema.usuario.id, u.id));

  // computador lembrado: dispensa o código (só se o autenticador já está ativo)
  if (u.totpAtivo && tokenDispositivo && tokenDispositivo.length < 100) {
    const [d] = await db
      .select({ id: schema.dispositivoConfiavel.id })
      .from(schema.dispositivoConfiavel)
      .where(and(eq(schema.dispositivoConfiavel.tokenHash, sha256(tokenDispositivo)), eq(schema.dispositivoConfiavel.usuarioId, u.id), gt(schema.dispositivoConfiavel.expiraEm, sql`now()`)))
      .limit(1);
    if (d) {
      await db.update(schema.dispositivoConfiavel).set({ ultimoUso: new Date() }).where(eq(schema.dispositivoConfiavel.id, d.id));
      log("auth.dispositivo_reconhecido", { usuario: u.id });
      return { ok: true, etapa: "sessao", sessao: await criarSessao(u, ctx, "computador lembrado"), deveTrocarSenha: u.deveTrocarSenha };
    }
  }

  const token = novoToken();
  const expiraEm = new Date(Date.now() + DURACAO_DESAFIO_MS);
  await db.delete(schema.desafioLogin).where(eq(schema.desafioLogin.usuarioId, u.id));
  await db.insert(schema.desafioLogin).values({ tokenHash: sha256(token), usuarioId: u.id, expiraEm });
  log("auth.senha_ok", { usuario: u.id, proxima: u.totpAtivo ? "verificar" : "configurar" });
  return { ok: true, etapa: u.totpAtivo ? "verificar" : "configurar", desafio: { token, expiraEm } };
}

/* ---------------------------------------------------------------- desafio (2ª etapa) */

async function lerDesafio(token: string | undefined) {
  if (!token || token.length > 100) return null;
  const db = exigirBanco();
  const [linha] = await db
    .select({ desafioId: schema.desafioLogin.id, tentativas: schema.desafioLogin.tentativas, u: schema.usuario })
    .from(schema.desafioLogin)
    .innerJoin(schema.usuario, eq(schema.usuario.id, schema.desafioLogin.usuarioId))
    .where(and(eq(schema.desafioLogin.tokenHash, sha256(token)), gt(schema.desafioLogin.expiraEm, sql`now()`), eq(schema.usuario.ativo, true)))
    .limit(1);
  return linha ?? null;
}

export async function desafioValido(token: string | undefined) {
  const d = await lerDesafio(token);
  return d ? { nome: d.u.nome, email: d.u.email, totpAtivo: d.u.totpAtivo } : null;
}

async function errouCodigo(desafioId: string, tentativas: number, quem: Quem, ctx: Contexto) {
  const db = exigirBanco();
  const usuarioId = quem.id;
  await acesso("auth.codigo_errado", tentativas + 1 >= LIMITE_CODIGOS_ERRADOS ? "Errou o código do autenticador 5 vezes: precisa da senha de novo" : "Código do autenticador errado", quem, ctx, false);
  if (tentativas + 1 >= LIMITE_CODIGOS_ERRADOS) {
    await db.delete(schema.desafioLogin).where(eq(schema.desafioLogin.id, desafioId));
    log("auth.codigo_bloqueou", { usuario: usuarioId });
    return { ok: false as const, erro: "Muitos códigos errados. Entre com a senha de novo.", recomecar: true };
  }
  await db.update(schema.desafioLogin).set({ tentativas: tentativas + 1 }).where(eq(schema.desafioLogin.id, desafioId));
  log("auth.codigo_errado", { usuario: usuarioId });
  return { ok: false as const, erro: "Código incorreto ou expirado. Confira o app e tente de novo." };
}

export type ResultadoVerificacao =
  | { ok: true; sessao: NovoToken; dispositivo?: NovoToken; deveTrocarSenha: boolean; codigosRestantes?: number }
  | { ok: false; erro: string; recomecar?: boolean };

/** Segunda etapa: código de 6 dígitos do app ou um código de recuperação. */
export async function verificarCodigo(tokenDesafio: string | undefined, codigo: string, lembrar: boolean, ctx: Contexto): Promise<ResultadoVerificacao> {
  const db = exigirBanco();
  const d = await lerDesafio(tokenDesafio);
  if (!d) return { ok: false, erro: "A verificação expirou. Entre com a senha de novo.", recomecar: true };
  if (!d.u.totpAtivo || !d.u.totpSegredo) return { ok: false, erro: "Configure o app autenticador primeiro.", recomecar: true };

  let restantes: number | undefined;
  let COMO = "senha e código do autenticador";
  const passo = conferirCodigo(decifrar(d.u.totpSegredo), codigo, d.u.totpUltimoPasso);
  if (passo !== null) {
    await db.update(schema.usuario).set({ totpUltimoPasso: passo }).where(eq(schema.usuario.id, d.u.id));
  } else {
    // código de recuperação (uso único)
    const norm = normalizarCodigoRecuperacao(codigo);
    const usado =
      norm.length === 8
        ? await db
            .update(schema.codigoRecuperacao)
            .set({ usadoEm: new Date() })
            .where(and(eq(schema.codigoRecuperacao.usuarioId, d.u.id), eq(schema.codigoRecuperacao.codigoHash, sha256(norm)), isNull(schema.codigoRecuperacao.usadoEm)))
            .returning({ id: schema.codigoRecuperacao.id })
        : [];
    if (!usado.length) return errouCodigo(d.desafioId, d.tentativas, d.u, ctx);
    restantes = await codigosRestantes(d.u.id);
    log("auth.codigo_recuperacao_usado", { usuario: d.u.id, restantes });
    COMO = `senha e código de recuperação; restam ${restantes}`;
  }

  await db.delete(schema.desafioLogin).where(eq(schema.desafioLogin.id, d.desafioId));
  return {
    ok: true,
    sessao: await criarSessao(d.u, ctx, COMO),
    dispositivo: lembrar ? await lembrarDispositivo(d.u, ctx) : undefined,
    deveTrocarSenha: d.u.deveTrocarSenha,
    codigosRestantes: restantes,
  };
}

/** Primeiro acesso: gera (ou reaproveita) o segredo pendente e devolve o QR Code. */
export async function prepararAutenticador(tokenDesafio: string | undefined) {
  const db = exigirBanco();
  const d = await lerDesafio(tokenDesafio);
  if (!d || d.u.totpAtivo) return null;
  let segredo = d.u.totpSegredo ? decifrar(d.u.totpSegredo) : null;
  if (!segredo) {
    segredo = novoSegredo();
    await db.update(schema.usuario).set({ totpSegredo: cifrar(segredo), totpUltimoPasso: 0 }).where(eq(schema.usuario.id, d.u.id));
  }
  const url = enderecoOtpauth(segredo, d.u.email);
  return { nome: d.u.nome, segredo, qrSvg: await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) };
}

/** Primeiro acesso: confere o primeiro código do app, ativa e entra. */
export async function ativarAutenticador(tokenDesafio: string | undefined, codigo: string, lembrar: boolean, ctx: Contexto): Promise<ResultadoVerificacao> {
  const db = exigirBanco();
  const d = await lerDesafio(tokenDesafio);
  if (!d) return { ok: false, erro: "A verificação expirou. Entre com a senha de novo.", recomecar: true };
  if (d.u.totpAtivo || !d.u.totpSegredo) return { ok: false, erro: "O autenticador já está configurado.", recomecar: true };
  const passo = conferirCodigo(decifrar(d.u.totpSegredo), codigo, 0);
  if (passo === null) return errouCodigo(d.desafioId, d.tentativas, d.u, ctx);
  await db.update(schema.usuario).set({ totpAtivo: true, totpUltimoPasso: passo }).where(eq(schema.usuario.id, d.u.id));
  await db.delete(schema.desafioLogin).where(eq(schema.desafioLogin.id, d.desafioId));
  log("auth.autenticador_ativado", { usuario: d.u.id });
  await acesso("auth.autenticador_ativado", "Configurou o Google Authenticator", d.u, ctx);
  const COMO = "primeiro acesso com o autenticador";
  return { ok: true, sessao: await criarSessao(d.u, ctx, COMO), dispositivo: lembrar ? await lembrarDispositivo(d.u, ctx) : undefined, deveTrocarSenha: d.u.deveTrocarSenha };
}

/** Gera 10 códigos de recuperação novos (os antigos deixam de valer). Mostrados uma única vez. */
export async function gerarCodigosRecuperacao(quem: Quem, ctx: Contexto = {}) {
  const usuarioId = quem.id;
  const db = exigirBanco();
  const codigos = novosCodigosRecuperacao();
  await db.transaction(async (tx) => {
    await tx.delete(schema.codigoRecuperacao).where(eq(schema.codigoRecuperacao.usuarioId, usuarioId));
    await tx.insert(schema.codigoRecuperacao).values(codigos.map((c) => ({ usuarioId, codigoHash: sha256(normalizarCodigoRecuperacao(c)) })));
  });
  log("auth.codigos_gerados", { usuario: usuarioId });
  await acesso("auth.codigos_gerados", "Gerou novos códigos de recuperação", quem, ctx);
  return codigos;
}

export async function codigosRestantes(usuarioId: string) {
  const db = exigirBanco();
  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(schema.codigoRecuperacao)
    .where(and(eq(schema.codigoRecuperacao.usuarioId, usuarioId), isNull(schema.codigoRecuperacao.usadoEm)));
  return total;
}

/* ---------------------------------------------------------------- sessão */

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
      permissoes: schema.perfil.permissoes,
    })
    .from(schema.sessao)
    .innerJoin(schema.usuario, eq(schema.usuario.id, schema.sessao.usuarioId))
    .innerJoin(schema.perfil, eq(schema.perfil.nome, schema.usuario.perfil))
    .where(and(eq(schema.sessao.tokenHash, sha256(token)), gt(schema.sessao.expiraEm, sql`now()`), eq(schema.usuario.ativo, true)))
    .limit(1);
  if (!linha) return null;
  if (Date.now() - linha.ultimoUso.getTime() > ATUALIZAR_USO_MS) {
    await b.db.update(schema.sessao).set({ ultimoUso: new Date() }).where(eq(schema.sessao.id, linha.sessaoId));
  }
  return {
    sessaoId: linha.sessaoId,
    id: linha.id,
    nome: linha.nome,
    email: linha.email,
    perfil: linha.perfil,
    permissoes: permissoesEfetivas(linha.perfil, linha.permissoes),
    deveTrocarSenha: linha.deveTrocarSenha,
  };
}

export async function sair(token: string | undefined, ctx: Contexto = {}) {
  if (!token) return;
  const b = banco();
  if (!b) return;
  const apagadas = await b.db.delete(schema.sessao).where(eq(schema.sessao.tokenHash, sha256(token))).returning({ usuario: schema.sessao.usuarioId });
  if (apagadas[0]) {
    log("auth.logout", { usuario: apagadas[0].usuario });
    const [u] = await b.db.select({ id: schema.usuario.id, nome: schema.usuario.nome }).from(schema.usuario).where(eq(schema.usuario.id, apagadas[0].usuario)).limit(1);
    if (u) await acesso("auth.logout", "Saiu do painel", u, ctx);
  }
}

export async function sessoesDoUsuario(usuarioId: string) {
  const db = exigirBanco();
  return db
    .select({ id: schema.sessao.id, criadaEm: schema.sessao.criadaEm, ultimoUso: schema.sessao.ultimoUso, ip: schema.sessao.ip, navegador: schema.sessao.navegador })
    .from(schema.sessao)
    .where(and(eq(schema.sessao.usuarioId, usuarioId), gt(schema.sessao.expiraEm, sql`now()`)))
    .orderBy(sql`${schema.sessao.ultimoUso} desc`);
}

export async function encerrarSessao(quem: Quem, sessaoId: string, ctx: Contexto = {}) {
  const db = exigirBanco();
  const usuarioId = quem.id;
  await db.delete(schema.sessao).where(and(eq(schema.sessao.id, sessaoId), eq(schema.sessao.usuarioId, usuarioId)));
  log("auth.sessao_encerrada", { usuario: usuarioId });
  await acesso("auth.sessao_encerrada", "Encerrou uma sessão aberta em outro aparelho", quem, ctx);
}

export async function dispositivosDoUsuario(usuarioId: string) {
  const db = exigirBanco();
  return db
    .select({ id: schema.dispositivoConfiavel.id, criadoEm: schema.dispositivoConfiavel.criadoEm, expiraEm: schema.dispositivoConfiavel.expiraEm, navegador: schema.dispositivoConfiavel.navegador })
    .from(schema.dispositivoConfiavel)
    .where(and(eq(schema.dispositivoConfiavel.usuarioId, usuarioId), gt(schema.dispositivoConfiavel.expiraEm, sql`now()`)))
    .orderBy(sql`${schema.dispositivoConfiavel.criadoEm} desc`);
}

export async function esquecerDispositivos(quem: Quem, dispositivoId?: string, ctx: Contexto = {}) {
  const db = exigirBanco();
  const usuarioId = quem.id;
  await db
    .delete(schema.dispositivoConfiavel)
    .where(
      dispositivoId
        ? and(eq(schema.dispositivoConfiavel.usuarioId, usuarioId), eq(schema.dispositivoConfiavel.id, dispositivoId))
        : eq(schema.dispositivoConfiavel.usuarioId, usuarioId),
    );
  log("auth.dispositivos_esquecidos", { usuario: usuarioId, todos: !dispositivoId });
  await acesso("auth.dispositivos_esquecidos", dispositivoId ? "Esqueceu um computador lembrado" : "Esqueceu todos os computadores lembrados", quem, ctx);
}

/* ---------------------------------------------------------------- senha */

export type ResultadoTroca = { ok: true } | { ok: false; erro: string };

/** Troca a senha e encerra as outras sessões e os computadores lembrados (a sessão atual continua). */
export async function trocarSenha(usuario: UsuarioSessao, atual: string, nova: string, confirmacao: string, ctx: Contexto = {}): Promise<ResultadoTroca> {
  const db = exigirBanco();
  if (nova !== confirmacao) return { ok: false, erro: "A confirmação não é igual à senha nova." };
  const problema = problemaDaSenha(nova, { email: usuario.email, atual });
  if (problema) return { ok: false, erro: problema };
  const [u] = await db.select({ senhaHash: schema.usuario.senhaHash }).from(schema.usuario).where(eq(schema.usuario.id, usuario.id)).limit(1);
  if (!u || !(await conferirSenha(atual, u.senhaHash))) {
    log("auth.troca_senha_falhou", { usuario: usuario.id });
    await acesso("auth.troca_senha_falhou", "Errou a senha atual ao trocar a senha", usuario, ctx, false);
    return { ok: false, erro: "A senha atual está errada." };
  }
  await db.update(schema.usuario).set({ senhaHash: await gerarHash(nova), deveTrocarSenha: false, senhaAlteradaEm: new Date() }).where(eq(schema.usuario.id, usuario.id));
  await db.delete(schema.sessao).where(and(eq(schema.sessao.usuarioId, usuario.id), ne(schema.sessao.id, usuario.sessaoId)));
  await db.delete(schema.dispositivoConfiavel).where(eq(schema.dispositivoConfiavel.usuarioId, usuario.id));
  log("auth.senha_trocada", { usuario: usuario.id });
  await acesso("auth.senha_trocada", usuario.deveTrocarSenha ? "Trocou a senha inicial no primeiro acesso" : "Trocou a senha", usuario, ctx);
  return { ok: true };
}

/* ---------------------------------------------------------------- esqueci a senha */

/**
 * Cria o link de redefinição. Devolve null quando não há o que enviar (e-mail sem acesso,
 * usuário inativo ou limite de 3 pedidos por hora): a tela responde igual em todos os casos.
 */
export async function pedirRedefinicao(emailBruto: string, ctx: Contexto): Promise<{ email: string; nome: string; token: string } | null> {
  const db = exigirBanco();
  const [u] = await db.select().from(schema.usuario).where(eq(schema.usuario.email, normalizarEmail(emailBruto))).limit(1);
  if (!u || !u.ativo) {
    log("auth.redefinicao_ignorada", { motivo: u ? "inativo" : "usuario_inexistente" });
    return null;
  }
  const [{ recentes }] = await db
    .select({ recentes: sql<number>`count(*)::int` })
    .from(schema.redefinicaoSenha)
    .where(and(eq(schema.redefinicaoSenha.usuarioId, u.id), gt(schema.redefinicaoSenha.criadoEm, sql`now() - interval '1 hour'`)));
  if (recentes >= LIMITE_REDEFINICOES_HORA) {
    log("auth.redefinicao_limite", { usuario: u.id });
    return null;
  }
  const token = await criarLinkSenha(u.id, "redefinicao", ctx);
  log("auth.redefinicao_pedida", { usuario: u.id });
  await acesso("auth.redefinicao_pedida", "Pediu o link de \"esqueci a senha\"", u, ctx);
  return { email: u.email, nome: u.nome, token };
}

export const DURACAO_CONVITE_MS = 7 * 24 * 60 * 60 * 1000;

/** Cria o link de senha: "redefinicao" (30 min) ou "convite" (7 dias). Links anteriores do mesmo tipo deixam de valer. */
export async function criarLinkSenha(usuarioId: string, tipo: "redefinicao" | "convite", ctx: Contexto = {}) {
  const db = exigirBanco();
  const token = novoToken();
  await db
    .update(schema.redefinicaoSenha)
    .set({ usadoEm: new Date() })
    .where(and(eq(schema.redefinicaoSenha.usuarioId, usuarioId), eq(schema.redefinicaoSenha.tipo, tipo), isNull(schema.redefinicaoSenha.usadoEm)));
  await db.insert(schema.redefinicaoSenha).values({
    tokenHash: sha256(token),
    usuarioId,
    tipo,
    expiraEm: new Date(Date.now() + (tipo === "convite" ? DURACAO_CONVITE_MS : DURACAO_REDEFINICAO_MS)),
    ip: ctx.ip,
  });
  return token;
}

async function lerRedefinicao(token: string | undefined) {
  if (!token || token.length > 100) return null;
  const db = exigirBanco();
  const [r] = await db
    .select({ id: schema.redefinicaoSenha.id, tipo: schema.redefinicaoSenha.tipo, usuarioId: schema.usuario.id, email: schema.usuario.email, nome: schema.usuario.nome })
    .from(schema.redefinicaoSenha)
    .innerJoin(schema.usuario, eq(schema.usuario.id, schema.redefinicaoSenha.usuarioId))
    .where(and(eq(schema.redefinicaoSenha.tokenHash, sha256(token)), gt(schema.redefinicaoSenha.expiraEm, sql`now()`), isNull(schema.redefinicaoSenha.usadoEm), eq(schema.usuario.ativo, true)))
    .limit(1);
  return r ?? null;
}

export async function redefinicaoValida(token: string | undefined) {
  const r = await lerRedefinicao(token);
  return r ? { nome: r.nome, convite: r.tipo === "convite" } : null;
}

/** Define a senha nova pelo link. Encerra todas as sessões e esquece os computadores lembrados. */
export async function redefinirSenha(token: string | undefined, nova: string, confirmacao: string, ctx: Contexto = {}): Promise<{ ok: true; email: string; nome: string; convite: boolean } | { ok: false; erro: string; expirado?: boolean }> {
  const db = exigirBanco();
  const r = await lerRedefinicao(token);
  if (!r) return { ok: false, erro: "Este link expirou ou já foi usado. Peça um novo.", expirado: true };
  if (nova !== confirmacao) return { ok: false, erro: "A confirmação não é igual à senha nova." };
  const problema = problemaDaSenha(nova, { email: r.email });
  if (problema) return { ok: false, erro: problema };
  // marca como usado antes de trocar: dois cliques no mesmo link não trocam duas vezes
  const marcado = await db
    .update(schema.redefinicaoSenha)
    .set({ usadoEm: new Date() })
    .where(and(eq(schema.redefinicaoSenha.id, r.id), isNull(schema.redefinicaoSenha.usadoEm)))
    .returning({ id: schema.redefinicaoSenha.id });
  if (!marcado.length) return { ok: false, erro: "Este link já foi usado. Peça um novo.", expirado: true };
  await db
    .update(schema.usuario)
    .set({ senhaHash: await gerarHash(nova), deveTrocarSenha: false, senhaAlteradaEm: new Date(), tentativasFalhas: 0, bloqueadoAte: null })
    .where(eq(schema.usuario.id, r.usuarioId));
  await db.delete(schema.sessao).where(eq(schema.sessao.usuarioId, r.usuarioId));
  await db.delete(schema.dispositivoConfiavel).where(eq(schema.dispositivoConfiavel.usuarioId, r.usuarioId));
  // outros links pedidos antes deixam de valer
  await db.update(schema.redefinicaoSenha).set({ usadoEm: new Date() }).where(and(eq(schema.redefinicaoSenha.usuarioId, r.usuarioId), isNull(schema.redefinicaoSenha.usadoEm)));
  log("auth.senha_redefinida", { usuario: r.usuarioId });
  const convite = r.tipo === "convite";
  await acesso(convite ? "auth.convite_aceito" : "auth.senha_redefinida", convite ? "Aceitou o convite e criou a senha" : "Redefiniu a senha pelo link do e-mail", { id: r.usuarioId, nome: r.nome }, ctx);
  return { ok: true, email: r.email, nome: r.nome, convite };
}
