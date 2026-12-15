import type { Metadata } from "next";
import { connection } from "next/server";
import { blocosNoAr, fontesDosBlocos, paginaInicialVigente } from "@/modules/vitrine";
import { jsonParaScript } from "@/modules/loja";
import { jsonLdLoja } from "@/modules/loja/dados";
import { obterDadosLoja } from "@/modules/loja/dados-repositorio";
import { urlDaLoja, vitrinesDaLoja } from "@/modules/loja/repositorio";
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
  const blocos = blocosNoAr(pagina);
  const [vitrines, dados] = await Promise.all([vitrinesDaLoja(fontesDosBlocos(blocos)), obterDadosLoja()]);
  return (
    <div className="sb-site" style={varsDoSite(site.estilos)}>
      {/* dados da loja para o Google (Configurações › Loja) */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonParaScript(jsonLdLoja(dados, urlDaLoja())) }} />
      {blocos.map((b) => (
        <BlocoSite key={b.id} b={b} estilos={site.estilos} vitrines={vitrines} />
      ))}
    </div>
  );
}
