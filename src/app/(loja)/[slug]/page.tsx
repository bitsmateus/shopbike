import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { blocosNoAr, paginaPorSlug } from "@/modules/vitrine";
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
  return (
    <div className="sb-site" style={varsDoSite(site.estilos)}>
      {blocosNoAr(pagina).map((b) => (
        <BlocoSite key={b.id} b={b} estilos={site.estilos} />
      ))}
    </div>
  );
}
