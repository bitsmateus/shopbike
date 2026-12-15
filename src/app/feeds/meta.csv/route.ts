import { itensDoFeed } from "@/modules/catalogo/exportar";
import { feedMeta } from "@/modules/loja/feeds";
import { lojaIndexavel } from "@/modules/loja/seo";

/* Catálogo da Meta (Gerenciador de Comércio). Só existe com a loja liberada para o Google (LOJA_INDEXAVEL=sim). */
export const dynamic = "force-dynamic";

export async function GET() {
  if (!lojaIndexavel()) return new Response("Não encontrado", { status: 404 });
  return new Response(feedMeta(await itensDoFeed()), { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
