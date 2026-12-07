/* Utilidades das rotas de autenticação (formulários com POST, sem JavaScript obrigatório). */
import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_SESSAO } from "./sessao";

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

export function gravarCookie(res: NextResponse, req: NextRequest, token: string, expiraEm: Date) {
  res.cookies.set(COOKIE_SESSAO, token, { httpOnly: true, secure: usaHttps(req), sameSite: "lax", path: "/", expires: expiraEm });
}

export function apagarCookie(res: NextResponse, req: NextRequest) {
  res.cookies.set(COOKIE_SESSAO, "", { httpOnly: true, secure: usaHttps(req), sameSite: "lax", path: "/", maxAge: 0 });
}

export function ipDe(req: NextRequest) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || undefined;
}
