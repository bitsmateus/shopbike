import { NextResponse, type NextRequest } from "next/server";
import { permissoesDaSessao } from "./modules/auth/permissao-proxy";
import { permissaoDaRota } from "./modules/auth/permissoes";
import { ehEnderecoClimba } from "./modules/climba/regras";
import { comprasLigadas, rotaDeCompra } from "./modules/loja/compras";

/*
 * Porta de entrada de todas as requisições.
 * 1. Senha da homologação (ESPECIFICACAO §9): liga quando HOMOLOG_SENHA está definida.
 * 2. Painel sem o cookie de sessão: vai direto para o login.
 * 3. Permissão do perfil (Passo 5): telas que exigem permissão são conferidas aqui, porque o
 *    proxy roda também na navegação por link (layouts e templates não são recalculados nela).
 *    Sem permissão, mostra /admin/sem-permissao no lugar da tela.
 * 4. Endereços da loja antiga (Climba, Passo 28): /{slug}/p/{id}, /.../c/{id}, /marcas/..., /procura
 *    vão para /api/climba/redirecionar, que responde 301 (ou 302 provisório) para a loja nova.
 * 5. Compras desligadas (LOJA_COMPRAS vazia): carrinho, checkout, link de pagamento e pedido voltam
 *    para a home. As ações do servidor também recusam (src/modules/loja/compras.ts).
 * O login em si é conferido de novo no servidor (exigirUsuario).
 */

const COOKIE_SESSAO = "sb_sessao"; // mesmo nome de src/modules/auth/sessao.ts
// telas de antes do login (a 2ª etapa confere o próprio cookie de desafio no servidor)
const ABERTAS_NO_PAINEL = ["/admin/login", "/admin/verificacao", "/admin/configurar-autenticador", "/admin/esqueci-senha", "/admin/redefinir-senha"];
// rotas que devolvem arquivo conferem a permissão sozinhas e respondem 403 (não uma tela)
const ROTAS_DE_ARQUIVO = /\/(exportar|etiquetas)(\/[a-z-]+)?$/;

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

/** Endereço com "%" malformado (ex.: /p/%E0%A4%A): o Next responderia 500 sem passar pelo código da loja. */
function enderecoMalformado(pathname: string) {
  try {
    decodeURIComponent(pathname);
    return false;
  } catch {
    return true;
  }
}

export async function proxy(request: NextRequest) {
  if (enderecoMalformado(request.nextUrl.pathname)) {
    return new NextResponse("Endereço inválido.", { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  // imagens da vitrine: abertas (o otimizador de imagem busca sem senha); só a conferência acima
  if (request.nextUrl.pathname.startsWith("/api/vitrine/midia/")) return NextResponse.next();
  // aviso do Pix vem da Rede, que não sabe a senha da homologação; ele só faz o sistema consultar a Rede
  if (request.nextUrl.pathname === "/api/rede/pix") return NextResponse.next();

  if (!senhaHomologacaoOk(request)) {
    return new NextResponse("Acesso restrito à homologação da ShopBike.", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="ShopBike homologacao", charset="UTF-8"' },
    });
  }

  const { pathname, search } = request.nextUrl;
  if (!comprasLigadas() && rotaDeCompra(pathname)) return NextResponse.redirect(new URL("/", request.url));
  if (!pathname.startsWith("/admin") && !pathname.startsWith("/api/") && ehEnderecoClimba(pathname)) {
    // o caminho e a query originais vão por cabeçalho (a rota reescrita não vê a URL antiga de forma confiável)
    const h = new Headers(request.headers);
    h.set("x-sb-climba-caminho", pathname);
    h.set("x-sb-climba-busca", search);
    return NextResponse.rewrite(new URL("/api/climba/redirecionar", request.url), { request: { headers: h } });
  }
  if (!pathname.startsWith("/admin") || ABERTAS_NO_PAINEL.includes(pathname)) return NextResponse.next();

  const token = request.cookies.get(COOKIE_SESSAO)?.value;
  if (!token) {
    const login = new URL("/admin/login", request.url);
    login.searchParams.set("proximo", pathname + search);
    return NextResponse.redirect(login);
  }

  // o servidor usa para voltar à mesma tela depois do login e para saber qual tela foi pedida
  const headers = new Headers(request.headers);
  headers.set("x-sb-caminho", pathname + search);

  const exigida = permissaoDaRota(pathname);
  if (exigida && !ROTAS_DE_ARQUIVO.test(pathname)) {
    const permissoes = await permissoesDaSessao(token).catch(() => null);
    // sessão inválida: segue, e o layout manda para o login
    if (permissoes && !permissoes.includes(exigida)) {
      const destino = new URL("/admin/sem-permissao", request.url);
      destino.searchParams.set("permissao", exigida);
      headers.set("x-sb-caminho", "/admin/sem-permissao");
      return NextResponse.rewrite(destino, { request: { headers } });
    }
  }
  return NextResponse.next({ request: { headers } });
}

/*
 * Ficam fora: a saúde, os arquivos do build, e imagens/fontes estáticas.
 * O otimizador de imagem (/_next/image) busca o arquivo no próprio servidor sem repassar
 * a senha; se a imagem pedisse senha, a logo quebraria. As imagens da vitrine passam pelo proxy
 * só para a conferência de endereço malformado e continuam sem senha.
 */
export const config = {
  matcher: ["/((?!api/saude|_next/static|_next/image|.*\\.(?:png|jpe?g|webp|avif|svg|ico|woff2?)$).*)"],
};
