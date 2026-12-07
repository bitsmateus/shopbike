import type { MetadataRoute } from "next";
import { lojaIndexavel } from "@/modules/loja/seo";
import { urlDaLoja } from "@/modules/loja/repositorio";

/* Fora do ar para o Google até a virada (LOJA_INDEXAVEL=sim). Painel, API, carrinho e conta nunca entram. */
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const base = urlDaLoja();
  if (!lojaIndexavel()) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api/", "/carrinho", "/checkout", "/conta", "/pagar/", "/pedido/", "/busca"] },
    sitemap: `${base}/sitemap.xml`,
  };
}
