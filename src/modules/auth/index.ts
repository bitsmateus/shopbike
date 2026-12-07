/*
 * Acesso ao painel. Use:
 * - exigirUsuario()            em páginas e layouts do painel (redireciona para o login)
 * - exigirPermissao(p)         em páginas que pedem uma permissão (mostra "sem permissão")
 * - exigirUsuarioApi(p?)       em rotas que devolvem arquivo/JSON (401 sem login, 403 sem permissão)
 * - exigirUsuarioAcao(p?)      em server actions (lança erro)
 */
import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { pode, type Permissao } from "./permissoes";
import { COOKIE_SESSAO, validarToken, type UsuarioSessao } from "./sessao";

export { COOKIE_SESSAO, type UsuarioSessao } from "./sessao";
export { pode, type Permissao } from "./permissoes";

export async function usuarioAtual() {
  return validarToken((await cookies()).get(COOKIE_SESSAO)?.value);
}

/** Caminho da tela pedida (o proxy manda no cabeçalho x-sb-caminho). */
export async function caminhoAtual() {
  return (await headers()).get("x-sb-caminho") ?? "/admin";
}

export async function exigirUsuario(opcoes: { permitirTrocaPendente?: boolean } = {}): Promise<UsuarioSessao> {
  const u = await usuarioAtual();
  if (!u) redirect(`/admin/login?proximo=${encodeURIComponent(await caminhoAtual())}`);
  if (u.deveTrocarSenha && !opcoes.permitirTrocaPendente) redirect("/admin/trocar-senha");
  return u;
}

/** Para páginas fora do layout do painel (ex.: editor da vitrine). Sem permissão, volta para a visão geral. */
export async function exigirPermissao(p: Permissao): Promise<UsuarioSessao> {
  const u = await exigirUsuario();
  if (!pode(u.permissoes, p)) redirect("/admin?sem_permissao=1");
  return u;
}

export async function exigirUsuarioApi(p?: Permissao): Promise<UsuarioSessao | Response> {
  const u = await usuarioAtual();
  if (!u || u.deveTrocarSenha) return Response.json({ erro: "Faça login no painel." }, { status: 401 });
  if (p && !pode(u.permissoes, p)) return Response.json({ erro: "O seu perfil não tem permissão para isso." }, { status: 403 });
  return u;
}

/** Para server actions: devolve o usuário ou lança erro (a ação não roda sem login ou permissão). */
export async function exigirUsuarioAcao(p?: Permissao): Promise<UsuarioSessao> {
  const u = await usuarioAtual();
  if (!u || u.deveTrocarSenha) throw new Error("Sessão expirada: faça login no painel de novo.");
  if (p && !pode(u.permissoes, p)) throw new Error("O seu perfil não tem permissão para isso.");
  return u;
}
