import { type NextRequest } from "next/server";
import { redirecionar } from "@/modules/climba/repositorio";

/*
 * Endereços da loja antiga (Climba). O proxy reescreve /{slug}/p/{id}, /.../c/{id}, /marcas/...,
 * /t/..., /pages/... e /procura para cá, com o caminho e a query originais nos cabeçalhos
 * x-sb-climba-caminho e x-sb-climba-busca (o cliente não consegue forjar: o proxy sobrescreve).
 * 301 com destino definitivo; 302 enquanto o endereço não tem vínculo (vai para a busca).
 * Location relativo: funciona atrás do Caddy/Easypanel sem depender do host interno do container.
 */
export const dynamic = "force-dynamic";

const ir = (destino: string, status: 301 | 302, cache: string) => new Response(null, { status, headers: { Location: destino, "Cache-Control": cache } });

export async function GET(req: NextRequest) {
  const caminho = req.headers.get("x-sb-climba-caminho");
  // chamada direta (sem passar pelo proxy): não é um endereço antigo
  if (!caminho) return new Response("Página não encontrada.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const busca = new URLSearchParams(req.headers.get("x-sb-climba-busca") ?? "");
  let r = null;
  try {
    r = await redirecionar(caminho, busca);
  } catch (e) {
    console.log(JSON.stringify({ nivel: "erro", evento: "climba.redirecionar_falhou", motivo: e instanceof Error ? e.message : String(e) }));
    // banco fora: não deixa a visita no erro; manda para a busca sem guardar no cache
    return ir("/busca", 302, "no-store");
  }
  if (!r?.destino) return new Response("Página não encontrada.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  // o provisório não pode ficar no cache do navegador: vira definitivo quando o vínculo chegar
  return r.status === 301 ? ir(r.destino, 301, "public, max-age=3600") : ir(r.destino, 302, "no-store");
}
