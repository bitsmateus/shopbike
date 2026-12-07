import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { blocosNoAr, fontesDosBlocos, paginaPorSlug } from "@/modules/vitrine";
import { vitrinesDaLoja } from "@/modules/loja/repositorio";
import { sitePublicado } from "@/modules/vitrine/armazenamento";
import { BlocoSite, varsDoSite } from "@/ui/loja/blocos/site";

/* Páginas e hotsites criados no editor visual (/quem-somos, /black-friday...). */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  await connection();
  const p = paginaPorSlug(await sitePublicado(), (await params).slug);
  return p ? { title: { absolute: p.seoTitulo }, description: p.seoDescricao } : {};
}

export default async function PaginaDoEditor({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const site = await sitePublicado();
  const pagina = paginaPorSlug(site, (await params).slug);
  if (!pagina) notFound();
  const blocos = blocosNoAr(pagina);
  const vitrines = await vitrinesDaLoja(fontesDosBlocos(blocos));
  return (
    <div className="sb-site" style={varsDoSite(site.estilos)}>
      {blocos.map((b) => (
        <BlocoSite key={b.id} b={b} estilos={site.estilos} vitrines={vitrines} />
      ))}
    </div>
  );
}
