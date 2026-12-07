import type { Metadata } from "next";
import { buscarNaLoja } from "@/modules/loja/repositorio";
import { Listagem } from "@/ui/loja/listagem";

// resultado de busca não entra no Google (conteúdo duplicado das categorias)
export const metadata: Metadata = { title: "Busca", robots: { index: false, follow: true } };

/* Busca simples no Postgres (nome, marca, código, categoria, etiquetas). O Meilisearch entra no Passo 15. */
export default async function BuscaPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const bruto = (await searchParams).q;
  const q = (Array.isArray(bruto) ? bruto[0] : (bruto ?? "")).trim().slice(0, 100);
  const lista = await buscarNaLoja(q);
  return (
    <div className="container-loja pt-8">
      <p className="text-sm text-muted">Resultados para</p>
      <h1 className="text-3xl font-bold tracking-tight md:text-4xl">“{q}”</h1>
      {lista.length === 0 ? (
        <div className="mt-8 rounded-3xl bg-snow p-10 text-center">
          <p className="font-semibold">Não encontramos nada com esse termo.</p>
          <p className="mt-1 text-sm text-muted">Tente outra palavra, o nome da marca ou fale com um vendedor no WhatsApp.</p>
        </div>
      ) : (
        <Listagem key={q} produtos={lista} />
      )}
    </div>
  );
}
