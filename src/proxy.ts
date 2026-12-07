import { NextResponse, type NextRequest } from "next/server";

/*
 * Porta de entrada de todas as requisições.
 * 1. Senha da homologação (ESPECIFICACAO §9): liga quando HOMOLOG_SENHA está definida.
 * 2. Painel: sem o cookie de sessão, /admin vai direto para o login.
 *    A sessão é conferida de verdade no servidor (exigirUsuario); aqui é só o atalho.
 */

const COOKIE_SESSAO = "sb_sessao"; // mesmo nome de src/modules/auth/sessao.ts
// telas de antes do login (a 2ª etapa confere o próprio cookie de desafio no servidor)
const ABERTAS_NO_PAINEL = ["/admin/login", "/admin/verificacao", "/admin/configurar-autenticador", "/admin/esqueci-senha", "/admin/redefinir-senha"];

function iguais(a: string, b: string) {
  // comparação em tempo constante para não vazar o tamanho do acerto
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function senhaHomologacaoOk(request: NextRequest) {
  const senha = process.env.HOMOLOG_SENHA;
  if (!senha) return true;
  const usuario = process.env.HOMOLOG_USUARIO || "shopbike";
  const header = request.headers.get("authorization") ?? "";
  if (!header.startsWith("Basic ")) return false;
  const [u, ...resto] = atob(header.slice(6)).split(":");
  return iguais(u, usuario) && iguais(resto.join(":"), senha);
}

export function proxy(request: NextRequest) {
  if (!senhaHomologacaoOk(request)) {
    return new NextResponse("Acesso restrito à homologação da ShopBike.", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="ShopBike homologacao", charset="UTF-8"' },
    });
  }

  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/admin") && !ABERTAS_NO_PAINEL.some((p) => pathname === p)) {
    if (!request.cookies.get(COOKIE_SESSAO)?.value) {
      const login = new URL("/admin/login", request.url);
      login.searchParams.set("proximo", pathname + search);
      return NextResponse.redirect(login);
    }
    // o servidor usa para voltar à mesma tela depois do login
    const headers = new Headers(request.headers);
    headers.set("x-sb-caminho", pathname + search);
    return NextResponse.next({ request: { headers } });
  }
  return NextResponse.next();
}

/*
 * Ficam fora: a saúde, os arquivos do build, e imagens/fontes estáticas.
 * O otimizador de imagem (/_next/image) busca o arquivo no próprio servidor sem repassar
 * a senha; se a imagem pedisse senha, a logo quebraria. Imagens da vitrine idem.
 */
export const config = {
  matcher: ["/((?!api/saude|api/vitrine/midia|_next/static|_next/image|.*\\.(?:png|jpe?g|webp|avif|svg|ico|woff2?)$).*)"],
};
