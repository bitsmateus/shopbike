import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { jsonLdTrilha, jsonParaScript } from "@/modules/loja";
import { categoriaDaLoja, urlDaLoja } from "@/modules/loja/repositorio";
import { Icon } from "@/ui/icons";
import { Listagem } from "@/ui/loja/listagem";

type Props = { params: Promise<{ categoria: string }>; searchParams: Promise<{ promo?: string }> };

/* Lida do banco a cada acesso; endereço antigo da categoria responde com redirecionamento permanente. */

async function carregar(slug: string) {
  const r = await categoriaDaLoja(slug);
  if (!r) notFound();
  if (r.tipo === "mudou") permanentRedirect(`/c/${r.slug}`);
  return r;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { c } = await carregar((await params).categoria);
  const descricao = c.seoDescricao || c.descricao || undefined;
  return {
    title: c.seoTitulo ? { absolute: c.seoTitulo } : c.nome,
    description: descricao,
    alternates: { canonical: `/c/${c.slug}` },
    openGraph: { title: c.nome, description: descricao, url: `/c/${c.slug}` },
  };
}

export default async function CategoriaPage({ params, searchParams }: Props) {
  const { c, trilha, atalhos, produtos } = await carregar((await params).categoria);
  const { promo } = await searchParams;
  const ld = { "@context": "https://schema.org", ...jsonLdTrilha(urlDaLoja(), trilha.map((x) => ({ nome: x.nome, url: `/c/${x.slug}` }))) };
  return (
    <div className="container-loja pt-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonParaScript(ld) }} />
      <nav aria-label="Trilha" className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
        <Link href="/" className="hover:text-ink">
          Início
        </Link>
        {trilha.map((x) => (
          <span key={x.id} className="contents">
            <Icon name="chevronRight" className="size-3.5" />
            {x.id === c.id ? (
              <span className="text-ink" aria-current="page">
                {x.nome}
              </span>
            ) : (
              <Link href={`/c/${x.slug}`} className="hover:text-ink">
                {x.nome}
              </Link>
            )}
          </span>
        ))}
      </nav>
      <div className="mt-4 flex items-end justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-tight md:text-4xl">{c.nome}</h1>
      </div>
      {c.descricao && <p className="mt-2 max-w-3xl text-muted">{c.descricao}</p>}
      {atalhos.length > 0 && (
        <div className="scrollbar-none mt-4 flex gap-2 overflow-x-auto">
          {atalhos.map((x) => (
            <Link
              key={x.id}
              href={`/c/${x.slug}`}
              aria-current={x.id === c.id ? "page" : undefined}
              className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ring-1 ${x.id === c.id ? "bg-ink text-white ring-ink" : "ring-line-2 hover:ring-ink"}`}
            >
              {x.nome}
            </Link>
          ))}
        </div>
      )}
      <Listagem key={c.id} produtos={produtos} promoInicial={promo === "1"} />
    </div>
  );
}
