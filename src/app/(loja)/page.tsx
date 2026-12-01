import type { Metadata } from "next";
import { connection } from "next/server";
import { blocosNoAr, paginaInicialVigente } from "@/modules/vitrine";
import { sitePublicado } from "@/modules/vitrine/armazenamento";
import { BlocoSite, varsDoSite } from "@/ui/loja/blocos/site";

/* A página inicial é montada no editor visual. Um hotsite pode substituí-la num período. */
export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const p = paginaInicialVigente(await sitePublicado());
  return { title: { absolute: p.seoTitulo }, description: p.seoDescricao };
}

export default async function Home() {
  await connection();
  const site = await sitePublicado();
  const pagina = paginaInicialVigente(site);
  return (
    <div className="sb-site" style={varsDoSite(site.estilos)}>
      {blocosNoAr(pagina).map((b) => (
        <BlocoSite key={b.id} b={b} estilos={site.estilos} />
      ))}
    </div>
  );
}
