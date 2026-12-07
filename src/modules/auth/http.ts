/* Utilidades das rotas de autenticação (formulários com POST, sem JavaScript obrigatório). */
import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_DESAFIO, COOKIE_DISPOSITIVO, COOKIE_SESSAO, type NovoToken } from "./sessao";

/** Recusa POST vindo de outro site (CSRF). O cookie também é SameSite=Lax. */
export function mesmaOrigem(req: NextRequest) {
  const origem = req.headers.get("origin");
  if (!origem) return true; // navegadores antigos não mandam; SameSite=Lax cobre
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origem).host === host;
  } catch {
    return false;
  }
}

export function usaHttps(req: NextRequest) {
  return (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "")) === "https";
}

/** Só aceita voltar para dentro do painel (evita redirecionar para outro site). */
export function destinoSeguro(valor: FormDataEntryValue | string | null | undefined) {
  const v = typeof valor === "string" ? valor : "";
  return v.startsWith("/admin") && !v.startsWith("//") && !v.startsWith("/admin/login") ? v : "/admin";
}

/** Redireciona para um caminho do próprio site depois de um POST (303 = abre com GET). */
export function irPara(req: NextRequest, caminho: string) {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  return NextResponse.redirect(new URL(caminho, `${usaHttps(req) ? "https" : "http"}://${host}`), 303);
}

type NomeCookie = typeof COOKIE_SESSAO | typeof COOKIE_DESAFIO | typeof COOKIE_DISPOSITIVO;

export function gravarCookie(res: NextResponse, req: NextRequest, t: NovoToken, nome: NomeCookie = COOKIE_SESSAO) {
  res.cookies.set(nome, t.token, { httpOnly: true, secure: usaHttps(req), sameSite: "lax", path: "/", expires: t.expiraEm });
}

export function apagarCookie(res: NextResponse, req: NextRequest, nome: NomeCookie = COOKIE_SESSAO) {
  res.cookies.set(nome, "", { httpOnly: true, secure: usaHttps(req), sameSite: "lax", path: "/", maxAge: 0 });
}

/**
 * Endereço público do painel para links em e-mail. Vem de APP_URL, nunca do cabeçalho Host
 * (um Host falso faria o link de redefinição apontar para outro site).
 */
export function urlPublica(caminho: string) {
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  return base + caminho;
}

export const contextoDe = (req: NextRequest) => ({ ip: ipDe(req), navegador: req.headers.get("user-agent") ?? undefined });

export function ipDe(req: NextRequest) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || undefined;
}
