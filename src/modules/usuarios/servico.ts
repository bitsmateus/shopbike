/*
 * Equipe do painel: convites, perfis, desativação e ajuda com acesso.
 * Toda alteração vai para a auditoria. Travas:
 *  - ninguém se desativa nem tira o próprio perfil de Administrador;
 *  - sempre sobra pelo menos um Administrador ativo;
 *  - o perfil Administrador não tem permissões editáveis.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import { enviarConvite, enviarRedefinicao } from "@/modules/auth/emails";
import { CHAVES, ehPermissao, PERFIL_ADMIN, PERMISSOES } from "@/modules/auth/permissoes";
import { gerarHash } from "@/modules/auth/senha";
import { criarLinkSenha, normalizarEmail, type Contexto, type UsuarioSessao } from "@/modules/auth/sessao";

export type Resultado = { ok: true; msg: string } | { ok: false; erro: string };

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

const acao = (admin: UsuarioSessao, ctx: Contexto, acao: string, descricao: string, alvo: string, detalhe?: Record<string, unknown>) =>
  registrar({ categoria: "acao", acao, descricao, usuario: admin, alvo, detalhe, ip: ctx.ip });

/* ---------------------------------------------------------------- leitura */

export async function listarUsuarios() {
  const conviteAberto = sql<boolean>`exists (select 1 from ${schema.redefinicaoSenha} r where r.usuario_id = ${sql.raw('"usuario"."id"')} and r.tipo = 'convite' and r.usado_em is null and r.expira_em > now())`;
  return db()
    .select({
      id: schema.usuario.id,
      nome: schema.usuario.nome,
      email: schema.usuario.email,
      perfil: schema.usuario.perfil,
      ativo: schema.usuario.ativo,
      totpAtivo: schema.usuario.totpAtivo,
      ultimoAcesso: schema.usuario.ultimoAcesso,
      criadoEm: schema.usuario.criadoEm,
      bloqueadoAte: schema.usuario.bloqueadoAte,
      conviteAberto,
    })
    .from(schema.usuario)
    .orderBy(sql`${schema.usuario.ativo} desc`, asc(schema.usuario.nome));
}

export async function listarPerfis() {
  const ordem = PERFIL_ADMIN;
  const linhas = await db()
    .select({
      nome: schema.perfil.nome,
      permissoes: schema.perfil.permissoes,
      descontoMax: schema.perfil.descontoMax,
      sistema: schema.perfil.sistema,
      usuarios: sql<number>`(select count(*)::int from ${schema.usuario} u where u.perfil = ${sql.raw('"perfil"."nome"')} and u.ativo)`,
    })
    .from(schema.perfil);
  return linhas.sort((a, b) => (a.nome === ordem ? -1 : b.nome === ordem ? 1 : a.nome.localeCompare(b.nome, "pt-BR")));
}

async function buscar(id: string) {
  const [u] = await db().select().from(schema.usuario).where(eq(schema.usuario.id, id)).limit(1);
  return u ?? null;
}

async function adminsAtivosAlemDe(id: string) {
  const [{ total }] = await db()
    .select({ total: sql<number>`count(*)::int` })
    .from(schema.usuario)
    .where(and(eq(schema.usuario.perfil, PERFIL_ADMIN), eq(schema.usuario.ativo, true), ne(schema.usuario.id, id)));
  return total;
}

/** Derruba tudo que dá acesso: sessões, computadores lembrados e etapas de login em andamento. */
async function derrubarAcessos(id: string) {
  await db().delete(schema.sessao).where(eq(schema.sessao.usuarioId, id));
  await db().delete(schema.dispositivoConfiavel).where(eq(schema.dispositivoConfiavel.usuarioId, id));
  await db().delete(schema.desafioLogin).where(eq(schema.desafioLogin.usuarioId, id));
}

/* ---------------------------------------------------------------- equipe */

export async function convidar(admin: UsuarioSessao, dados: { nome: string; email: string; perfil: string }, ctx: Contexto): Promise<Resultado> {
  const nome = dados.nome.trim().replace(/\s+/g, " ");
  const email = normalizarEmail(dados.email);
  if (nome.length < 2) return { ok: false, erro: "Digite o nome da pessoa." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, erro: "E-mail inválido." };
  const [perfil] = await db().select({ nome: schema.perfil.nome }).from(schema.perfil).where(eq(schema.perfil.nome, dados.perfil)).limit(1);
  if (!perfil) return { ok: false, erro: "Escolha um perfil." };
  const [existe] = await db().select({ id: schema.usuario.id }).from(schema.usuario).where(eq(schema.usuario.email, email)).limit(1);
  if (existe) return { ok: false, erro: "Já existe um acesso com esse e-mail." };

  // senha aleatória que ninguém conhece: a pessoa cria a dela pelo link do convite
  const [novo] = await db()
    .insert(schema.usuario)
    .values({ nome, email, perfil: perfil.nome, senhaHash: await gerarHash(randomBytes(32).toString("base64")) })
    .returning({ id: schema.usuario.id });
  const token = await criarLinkSenha(novo.id, "convite", ctx);
  void enviarConvite({ email, nome, token, convidadoPor: admin.nome });
  await acao(admin, ctx, "usuario.convidado", `Convidou ${nome} como ${perfil.nome}`, nome, { perfil: perfil.nome });
  return { ok: true, msg: `Convite enviado para ${email}.` };
}

export async function reenviarConvite(admin: UsuarioSessao, id: string, ctx: Contexto): Promise<Resultado> {
  const u = await buscar(id);
  if (!u || !u.ativo) return { ok: false, erro: "Usuário não encontrado ou desativado." };
  if (u.ultimoAcesso) return { ok: false, erro: "Essa pessoa já entrou no painel. Use “Enviar link de senha”." };
  const token = await criarLinkSenha(u.id, "convite", ctx);
  void enviarConvite({ email: u.email, nome: u.nome, token, convidadoPor: admin.nome });
  await acao(admin, ctx, "usuario.convite_reenviado", `Reenviou o convite para ${u.nome}`, u.nome);
  return { ok: true, msg: `Convite reenviado para ${u.email}.` };
}

export async function alterarUsuario(admin: UsuarioSessao, id: string, dados: { nome: string; perfil: string }, ctx: Contexto): Promise<Resultado> {
  const u = await buscar(id);
  if (!u) return { ok: false, erro: "Usuário não encontrado." };
  const nome = dados.nome.trim().replace(/\s+/g, " ");
  if (nome.length < 2) return { ok: false, erro: "Digite o nome da pessoa." };
  const [perfil] = await db().select({ nome: schema.perfil.nome }).from(schema.perfil).where(eq(schema.perfil.nome, dados.perfil)).limit(1);
  if (!perfil) return { ok: false, erro: "Escolha um perfil." };
  if (u.perfil === PERFIL_ADMIN && perfil.nome !== PERFIL_ADMIN) {
    if (u.id === admin.id) return { ok: false, erro: "Você não pode tirar o seu próprio perfil de Administrador." };
    if (u.ativo && (await adminsAtivosAlemDe(u.id)) === 0) return { ok: false, erro: "Precisa sobrar pelo menos um Administrador ativo." };
  }
  if (nome === u.nome && perfil.nome === u.perfil) return { ok: true, msg: "Nada mudou." };
  await db().update(schema.usuario).set({ nome, perfil: perfil.nome }).where(eq(schema.usuario.id, u.id));
  const mudancas = [nome !== u.nome && `nome “${u.nome}” → “${nome}”`, perfil.nome !== u.perfil && `perfil ${u.perfil} → ${perfil.nome}`].filter(Boolean).join("; ");
  await acao(admin, ctx, perfil.nome !== u.perfil ? "usuario.perfil_alterado" : "usuario.nome_alterado", `Alterou ${u.nome}: ${mudancas}`, nome, {
    antes: { nome: u.nome, perfil: u.perfil },
    depois: { nome, perfil: perfil.nome },
  });
  return { ok: true, msg: "Alterações salvas." };
}

export async function definirAtivo(admin: UsuarioSessao, id: string, ativo: boolean, ctx: Contexto): Promise<Resultado> {
  const u = await buscar(id);
  if (!u) return { ok: false, erro: "Usuário não encontrado." };
  if (!ativo) {
    if (u.id === admin.id) return { ok: false, erro: "Você não pode desativar o seu próprio acesso." };
    if (u.perfil === PERFIL_ADMIN && (await adminsAtivosAlemDe(u.id)) === 0) return { ok: false, erro: "Precisa sobrar pelo menos um Administrador ativo." };
  }
  if (u.ativo === ativo) return { ok: true, msg: "Nada mudou." };
  await db().update(schema.usuario).set({ ativo, tentativasFalhas: 0, bloqueadoAte: null }).where(eq(schema.usuario.id, u.id));
  if (!ativo) {
    await derrubarAcessos(u.id);
    await db().update(schema.redefinicaoSenha).set({ usadoEm: new Date() }).where(and(eq(schema.redefinicaoSenha.usuarioId, u.id), isNull(schema.redefinicaoSenha.usadoEm)));
  }
  await acao(admin, ctx, ativo ? "usuario.reativado" : "usuario.desativado", ativo ? `Reativou o acesso de ${u.nome}` : `Desativou o acesso de ${u.nome} (sessões encerradas)`, u.nome);
  return { ok: true, msg: ativo ? `${u.nome} pode entrar de novo.` : `${u.nome} foi desconectado e não entra mais.` };
}

export async function redefinirAutenticador(admin: UsuarioSessao, id: string, ctx: Contexto): Promise<Resultado> {
  const u = await buscar(id);
  if (!u) return { ok: false, erro: "Usuário não encontrado." };
  if (u.id === admin.id) return { ok: false, erro: "Para o seu próprio acesso, peça a outro administrador." };
  await db().update(schema.usuario).set({ totpAtivo: false, totpSegredo: null, totpUltimoPasso: 0 }).where(eq(schema.usuario.id, u.id));
  await db().delete(schema.codigoRecuperacao).where(eq(schema.codigoRecuperacao.usuarioId, u.id));
  await derrubarAcessos(u.id);
  await acao(admin, ctx, "usuario.autenticador_redefinido", `Redefiniu o Google Authenticator de ${u.nome} (novo QR Code no próximo login)`, u.nome);
  return { ok: true, msg: `${u.nome} vai configurar o autenticador de novo no próximo login.` };
}

export async function enviarLinkSenha(admin: UsuarioSessao, id: string, ctx: Contexto): Promise<Resultado> {
  const u = await buscar(id);
  if (!u || !u.ativo) return { ok: false, erro: "Usuário não encontrado ou desativado." };
  const token = await criarLinkSenha(u.id, "redefinicao", ctx);
  void enviarRedefinicao({ email: u.email, nome: u.nome, token, peloAdministrador: admin.nome });
  await acao(admin, ctx, "usuario.link_senha_enviado", `Enviou um link de senha nova para ${u.nome}`, u.nome);
  return { ok: true, msg: `Link enviado para ${u.email} (vale 30 minutos).` };
}

export async function desbloquear(admin: UsuarioSessao, id: string, ctx: Contexto): Promise<Resultado> {
  const u = await buscar(id);
  if (!u) return { ok: false, erro: "Usuário não encontrado." };
  await db().update(schema.usuario).set({ tentativasFalhas: 0, bloqueadoAte: null }).where(eq(schema.usuario.id, u.id));
  await acao(admin, ctx, "usuario.desbloqueado", `Desbloqueou o acesso de ${u.nome} (senha errada várias vezes)`, u.nome);
  return { ok: true, msg: `${u.nome} pode tentar entrar de novo.` };
}

/* ---------------------------------------------------------------- perfis */

export async function salvarPerfil(admin: UsuarioSessao, nome: string, permissoes: string[], descontoMax: number | null, ctx: Contexto): Promise<Resultado> {
  const [p] = await db().select().from(schema.perfil).where(eq(schema.perfil.nome, nome)).limit(1);
  if (!p) return { ok: false, erro: "Perfil não encontrado." };
  if (p.sistema || p.nome === PERFIL_ADMIN) return { ok: false, erro: "O perfil Administrador sempre tem todas as permissões." };
  const novas = CHAVES.filter((c) => permissoes.includes(c));
  if (permissoes.some((x) => !ehPermissao(x))) return { ok: false, erro: "Permissão desconhecida." };
  if (descontoMax !== null && (!Number.isInteger(descontoMax) || descontoMax < 0 || descontoMax > 100)) return { ok: false, erro: "Desconto máximo entre 0 e 100%." };
  const antes = p.permissoes ?? [];
  const ganhou = novas.filter((x) => !antes.includes(x));
  const perdeu = antes.filter((x) => !novas.includes(x as (typeof CHAVES)[number]));
  if (!ganhou.length && !perdeu.length && descontoMax === p.descontoMax) return { ok: true, msg: "Nada mudou." };
  await db().update(schema.perfil).set({ permissoes: novas, descontoMax, atualizadoEm: new Date() }).where(eq(schema.perfil.nome, nome));
  const rot = (c: string) => PERMISSOES.find((x) => x.chave === c)?.rotulo ?? c;
  const partes = [ganhou.length && `ganhou: ${ganhou.map(rot).join(", ")}`, perdeu.length && `perdeu: ${perdeu.map(rot).join(", ")}`, descontoMax !== p.descontoMax && `desconto máximo ${p.descontoMax ?? "livre"} → ${descontoMax ?? "livre"}`].filter(Boolean);
  await acao(admin, ctx, "perfil.alterado", `Alterou as permissões do perfil ${nome}: ${partes.join("; ")}`, nome, { antes, depois: novas, descontoAntes: p.descontoMax, descontoDepois: descontoMax });
  return { ok: true, msg: `Perfil ${nome} salvo. Vale na próxima tela que a equipe abrir.` };
}

/** Quantas pessoas estão com o acesso bloqueado agora (senha errada 5 vezes). */
export async function bloqueadosAgora() {
  const [{ total }] = await db().select({ total: sql<number>`count(*)::int` }).from(schema.usuario).where(gt(schema.usuario.bloqueadoAte, sql`now()`));
  return total;
}
