import type { MetadataRoute } from "next";
import { enderecosDoMapa, urlDaLoja } from "@/modules/loja/repositorio";
import { paginaNoAr } from "@/modules/vitrine";
import { sitePublicado } from "@/modules/vitrine/armazenamento";

/* Mapa do site para o Google: início, páginas do editor no ar, categorias visíveis e produtos ativos. */
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = urlDaLoja();
  const [{ categorias, produtos }, site] = await Promise.all([enderecosDoMapa(), sitePublicado()]);
  const paginas = Object.values(site.paginas).filter((p) => p.slug !== "/" && paginaNoAr(p));
  return [
    { url: base, changeFrequency: "daily", priority: 1 },
    ...paginas.map((p) => ({ url: base + p.slug, changeFrequency: "weekly" as const, priority: 0.5 })),
    ...categorias.map((slug) => ({ url: `${base}/c/${slug}`, changeFrequency: "daily" as const, priority: 0.8 })),
    ...produtos.map((p) => ({ url: `${base}/p/${p.slug}`, lastModified: p.atualizadoEm, changeFrequency: "weekly" as const, priority: 0.7 })),
  ];
}
