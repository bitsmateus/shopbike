import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { destinoDePaginaClimba } from "@/modules/climba/repositorio";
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
  const { slug } = await params;
  const pagina = paginaPorSlug(site, slug);
  if (!pagina) {
    // página da loja antiga (Climba) sem página no editor: destino manual do painel, se houver
    const destino = await destinoDePaginaClimba(slug).catch(() => null);
    if (destino) permanentRedirect(destino);
    notFound();
  }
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
