import { itensDoFeed } from "@/modules/catalogo/exportar";
import { obterDadosLoja } from "@/modules/loja/dados-repositorio";
import { feedGoogle } from "@/modules/loja/feeds";
import { urlDaLoja } from "@/modules/loja/repositorio";
import { lojaIndexavel } from "@/modules/loja/seo";

/* Feed do Google Merchant Center. Só existe com a loja liberada para o Google (LOJA_INDEXAVEL=sim). */
export const dynamic = "force-dynamic";

export async function GET() {
  if (!lojaIndexavel()) return new Response("Não encontrado", { status: 404 });
  const xml = feedGoogle(await itensDoFeed(), { nome: (await obterDadosLoja()).nome, base: urlDaLoja() });
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
