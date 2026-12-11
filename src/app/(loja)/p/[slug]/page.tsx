import Link from "next/link";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { jsonLdAvaliacoes } from "@/modules/avaliacoes";
import { avaliacoesDoProduto, perguntasDoProduto } from "@/modules/avaliacoes/repositorio";
import { MEDIDAS_TABELA } from "@/modules/catalogo/regras";
import { embedDoVideo, jsonLdProduto, jsonParaScript } from "@/modules/loja";
import { produtoDaLoja, relacionados, urlDaLoja } from "@/modules/loja/repositorio";
import { larguraPara, urlMidia } from "@/modules/midia";
import { Icon } from "@/ui/icons";
import { SecaoAvaliacoes, SecaoPerguntas } from "@/ui/loja/avaliacoes-lista";
import { CompraProduto } from "@/ui/loja/compra-produto";
import { comprasLigadas } from "@/modules/loja/compras";
import { ProductCard } from "@/ui/loja/product-card";

type Props = { params: Promise<{ slug: string }> };

/* Lido do banco a cada acesso (preço, promoção e estoque mudam a qualquer hora). */

async function carregar(slug: string) {
  const r = await produtoDaLoja(slug);
  if (!r) notFound();
  // endereço antigo (o produto mudou de slug): redirecionamento permanente, para o Google trocar o endereço
  if (r.tipo === "mudou") permanentRedirect(`/p/${r.slug}`);
  return r.p;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await carregar((await params).slug);
  const capa = p.fotos[0];
  const descricao = p.seoDescricao || p.descricaoCurta || p.descricao.slice(0, 160);
  return {
    // o título do cadastro já vem com "| ShopBike"; sem ele, o modelo do layout completa
    title: p.seoTitulo ? { absolute: p.seoTitulo } : p.nome,
    description: descricao,
    alternates: { canonical: `/p/${p.slug}` },
    openGraph: {
      title: p.nome,
      description: descricao,
      url: `/p/${p.slug}`,
      ...(capa ? { images: [{ url: urlMidia(capa.midiaId, larguraPara(capa.larguras, 1200)), alt: capa.alt || p.nome }] } : {}),
    },
  };
}

export default async function ProdutoPage({ params }: Props) {
  const p = await carregar((await params).slug);
  const base = urlDaLoja();
  const [outros, avaliacoes, perguntas] = await Promise.all([relacionados(p), avaliacoesDoProduto(p.id), perguntasDoProduto(p.id)]);
  const ld = jsonLdAvaliacoes(
    avaliacoes.resumo,
    avaliacoes.lista.map((a) => ({ nome: a.nome, nota: a.nota, texto: a.texto, titulo: a.titulo, data: a.data })),
  );
  const tabela = p.tabelaTamanhos ? MEDIDAS_TABELA[p.tabelaTamanhos] : undefined;
  const video = embedDoVideo(p.videoUrl);
  const imagens = p.fotos.map((f) => base + urlMidia(f.midiaId, larguraPara(f.larguras, 1200)));
  const categoria = p.trilha.at(-1);

  return (
    <div className="container-loja pt-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonParaScript(jsonLdProduto(p, base, imagens, ld)) }} />
      <nav aria-label="Trilha" className="mb-5 flex flex-wrap items-center gap-1.5 text-sm text-muted">
        <Link href="/" className="hover:text-ink">
          Início
        </Link>
        {p.trilha.map((c) => (
          <span key={c.slug} className="contents">
            <Icon name="chevronRight" className="size-3.5" />
            <Link href={`/c/${c.slug}`} className="hover:text-ink">
              {c.nome}
            </Link>
          </span>
        ))}
        <Icon name="chevronRight" className="size-3.5" />
        <span className="text-ink" aria-current="page">
          {p.nome}
        </span>
      </nav>

      <CompraProduto p={p} nota={avaliacoes.resumo} compras={comprasLigadas()} />

      <div className="mt-16 grid gap-10 lg:grid-cols-[1.25fr_1fr] lg:gap-12">
        <div className="space-y-12">
          {p.descricao && (
            <section>
              <h2 className="text-2xl font-bold tracking-tight">Sobre o produto</h2>
              <div className="mt-3 space-y-3 text-lg leading-relaxed text-ink-2">
                {p.descricao
                  .split(/\n{2,}/)
                  .filter(Boolean)
                  .map((par, i) => (
                    <p key={i} className="whitespace-pre-line">
                      {par}
                    </p>
                  ))}
              </div>
            </section>
          )}
          {video ? (
            <section>
              <h2 className="text-2xl font-bold tracking-tight">Vídeo</h2>
              <div className="mt-4 aspect-video overflow-hidden rounded-3xl bg-snow">
                <iframe src={video} title={`Vídeo: ${p.nome}`} className="size-full" loading="lazy" allow="encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
              </div>
            </section>
          ) : (
            p.videoUrl && (
              <a href={p.videoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-semibold text-red">
                Assistir ao vídeo do produto <Icon name="chevronRight" className="size-4" />
              </a>
            )
          )}
          {p.ficha.length > 0 && (
            <section>
              <h2 className="text-2xl font-bold tracking-tight">Ficha técnica</h2>
              <dl className="mt-4 divide-y divide-line overflow-hidden rounded-3xl ring-1 ring-line">
                {p.ficha.map((f, i) => (
                  <div key={`${f.nome}-${i}`} className="grid grid-cols-[150px_1fr] gap-4 px-5 py-3.5 text-sm odd:bg-snow">
                    <dt className="text-muted">{f.nome}</dt>
                    <dd className="font-medium">{f.valor}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {tabela && (
            <section id="tamanhos">
              <h2 className="text-2xl font-bold tracking-tight">Tabela de tamanhos</h2>
              <p className="mt-2 text-sm text-muted">{tabela.dica}</p>
              <table className="mt-4 w-full overflow-hidden rounded-3xl text-sm ring-1 ring-line">
                <thead className="bg-snow text-left">
                  <tr>
                    {tabela.colunas.map((c) => (
                      <th key={c} className="px-5 py-3 font-semibold">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {tabela.linhas.map((r) => (
                    <tr key={r[0]}>
                      {r.map((c, i) => (
                        <td key={i} className="px-5 py-3 tabular">
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          <SecaoAvaliacoes produtoId={p.id} resumo={avaliacoes.resumo} lista={avaliacoes.lista} />
          <SecaoPerguntas produtoId={p.id} lista={perguntas} />
        </div>
        <aside className="hidden lg:block">
          <div className="sticky top-[150px] rounded-3xl bg-snow p-6">
            <h3 className="font-bold">Ficou em dúvida?</h3>
            <p className="mt-2 text-sm text-muted">Um vendedor da ShopBike monta o pedido com você e manda o link de pagamento no WhatsApp.</p>
            <a href="https://wa.me/" className="mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-white">
              <Icon name="whatsapp" className="size-5" /> Falar com vendedor
            </a>
          </div>
        </aside>
      </div>

      {outros.length > 0 && (
        <section className="mt-16">
          <div className="flex items-end justify-between gap-4">
            <h2 className="text-2xl font-bold tracking-tight">Você também pode gostar</h2>
            {categoria && (
              <Link href={`/c/${categoria.slug}`} className="text-sm font-semibold text-red">
                Ver {categoria.nome.toLowerCase()}
              </Link>
            )}
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
            {outros.map((x) => (
              <ProductCard key={x.id} p={x} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
