import { NextResponse, type NextRequest } from "next/server";

/*
 * Senha da homologação (ESPECIFICACAO §9: ambiente de homologação protegido).
 * Liga quando HOMOLOG_SENHA está definida; em produção fica sem a variável.
 * A rota /api/saude fica aberta para o Easypanel e o monitor de uptime.
 */

function iguais(a: string, b: string) {
  // comparação em tempo constante para não vazar o tamanho do acerto
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function proxy(request: NextRequest) {
  const senha = process.env.HOMOLOG_SENHA;
  if (!senha) return NextResponse.next();

  const usuario = process.env.HOMOLOG_USUARIO || "shopbike";
  const header = request.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    const [u, ...resto] = atob(header.slice(6)).split(":");
    if (iguais(u, usuario) && iguais(resto.join(":"), senha)) return NextResponse.next();
  }

  return new NextResponse("Acesso restrito à homologação da ShopBike.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="ShopBike homologacao", charset="UTF-8"' },
  });
}

/*
 * Ficam fora da senha: a saúde, os arquivos do build, e imagens/fontes estáticas.
 * O otimizador de imagem (/_next/image) busca o arquivo no próprio servidor sem repassar
 * a senha; se a imagem pedisse senha, a logo quebraria. Imagens da vitrine idem.
 */
export const config = {
  matcher: ["/((?!api/saude|api/vitrine/midia|_next/static|_next/image|.*\\.(?:png|jpe?g|webp|avif|svg|ico|woff2?)$).*)"],
};
