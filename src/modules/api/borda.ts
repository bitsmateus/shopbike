/*
 * Borda das rotas /api/ia (Passo 26): token, escopo, limite por minuto, log e resposta JSON.
 * Erros respondem { erro } com o status certo; exceção vira 500 sem detalhe (o detalhe vai para o log do servidor).
 */
import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { bancoConfigurado } from "@/db";
import { lerBearer, type Escopo } from "./regras";
import { autenticar, registrarChamada, type TokenAutenticado } from "./repositorio";

const SEM_CACHE = { "cache-control": "no-store" };

export const respostaJson = (corpo: unknown, status = 200, extra: Record<string, string> = {}) => NextResponse.json(corpo, { status, headers: { ...SEM_CACHE, ...extra } });

export function comToken<C>(escopo: Escopo, rota: string, fn: (req: NextRequest, t: TokenAutenticado, ctx: C) => Promise<NextResponse>) {
  return async (req: NextRequest, ctx: C) => {
    const inicio = Date.now();
    if (!bancoConfigurado()) return respostaJson({ erro: "Serviço indisponível." }, 503);
    let tokenId: string | null = null;
    let res: NextResponse;
    try {
      const a = await autenticar(lerBearer(req.headers.get("authorization")), escopo);
      if (!a.ok) {
        tokenId = a.tokenId ?? null;
        res = respostaJson({ erro: a.erro }, a.status, a.status === 429 ? { "retry-after": "60" } : a.status === 401 ? { "www-authenticate": "Bearer" } : {});
      } else {
        tokenId = a.t.id;
        res = await fn(req, a.t, ctx);
      }
    } catch (e) {
      console.error(JSON.stringify({ nivel: "erro", evento: "api.erro", rota, mensagem: (e as Error).message }));
      res = respostaJson({ erro: "Erro interno. Tente de novo." }, 500);
    }
    // sem token válido não grava (chamada anônima em massa não enche o log)
    if (tokenId) await registrarChamada({ tokenId, metodo: req.method, rota, status: res.status, ms: Date.now() - inicio });
    return res;
  };
}
