/*
 * Acesso ao painel. Use:
 * - exigirUsuario()     em páginas e layouts do painel (redireciona para o login)
 * - exigirUsuarioApi()  em rotas que devolvem arquivo/JSON (responde 401)
 * - usuarioAtual()      quando só precisa saber quem é
 */
import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE_SESSAO, validarToken, type UsuarioSessao } from "./sessao";

export { COOKIE_SESSAO, type UsuarioSessao } from "./sessao";

export async function usuarioAtual() {
  return validarToken((await cookies()).get(COOKIE_SESSAO)?.value);
}

export async function exigirUsuario(opcoes: { permitirTrocaPendente?: boolean } = {}): Promise<UsuarioSessao> {
  const u = await usuarioAtual();
  if (!u) {
    const destino = (await headers()).get("x-sb-caminho") ?? "/admin";
    redirect(`/admin/login?proximo=${encodeURIComponent(destino)}`);
  }
  if (u.deveTrocarSenha && !opcoes.permitirTrocaPendente) redirect("/admin/trocar-senha");
  return u;
}

export async function exigirUsuarioApi(): Promise<UsuarioSessao | Response> {
  const u = await usuarioAtual();
  if (!u || u.deveTrocarSenha) return Response.json({ erro: "Faça login no painel." }, { status: 401 });
  return u;
}

/** Para server actions: devolve o usuário ou lança erro (a ação não roda sem login). */
export async function exigirUsuarioAcao(): Promise<UsuarioSessao> {
  const u = await usuarioAtual();
  if (!u || u.deveTrocarSenha) throw new Error("Sessão expirada: faça login no painel de novo.");
  return u;
}
