import type { Metadata } from "next";
import Link from "next/link";
import { numero } from "@/lib/format";
import { itensDoFeed, resumoCatalogo } from "@/modules/catalogo/exportar";
import { itensValidos } from "@/modules/loja/feeds";
import { urlDaLoja } from "@/modules/loja/repositorio";
import { lojaIndexavel } from "@/modules/loja/seo";
import { Icon, type IconName } from "@/ui/icons";
import { Cabecalho, Card, Chip } from "@/ui/painel/ui";
import { CopiarFeed } from "./acoes";

export const metadata: Metadata = { title: "Importação e exportação" };

type Saida = { tipo: string; titulo: string; desc: string; feed?: string };

const LINK = "inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3.5 text-sm font-semibold ring-1 ring-black/10 hover:bg-snow";

/* Como os dados entram hoje. A importação da planilha da Climba é o Passo 12 (espera a exportação da Climba). */
const entradas: { icone: IconName; titulo: string; texto: string; href?: string; rotulo?: string }[] = [
  { icone: "sync", titulo: "Produtos, preço e estoque", texto: "Chegam sozinhos do ERP Bruning, de hora em hora.", href: "/admin/integracoes", rotulo: "Ver integração" },
  { icone: "imagem", titulo: "Fotos", texto: "Enviadas no cadastro de cada produto (arrastar e soltar, várias de uma vez).", href: "/admin/catalogo", rotulo: "Abrir catálogo" },
  { icone: "doc", titulo: "Planilha da loja antiga", texto: "Descrições, fotos e endereços da Climba entram uma vez só, na migração. Aguardando a exportação da Climba." },
];

export default async function ImportacaoPage() {
  const [resumo, itens] = await Promise.all([resumoCatalogo(), itensDoFeed()]);
  const feed = itensValidos(itens);
  const base = urlDaLoja();
  const publico = lojaIndexavel();
  const saidas: Saida[] = [
    { tipo: "catalogo", titulo: "Catálogo completo", desc: "Planilha (CSV) com uma linha por variação: códigos, preços, estoque, categoria e endereço." },
    { tipo: "fotos", titulo: "Links das fotos", desc: "Todas as fotos com o link público, na ordem de cada produto." },
    { tipo: "duplicados", titulo: "EANs repetidos", desc: "Códigos de barras usados em mais de uma variação (o Google recusa esses itens)." },
    { tipo: "google", titulo: "Feed Google Shopping", desc: `XML para o Merchant Center: ${numero(feed.ok.length)} itens com foto e preço.`, feed: `${base}/feeds/google.xml` },
    { tipo: "meta", titulo: "Catálogo da Meta", desc: `CSV para Facebook e Instagram: ${numero(feed.ok.length)} itens.`, feed: `${base}/feeds/meta.csv` },
  ];
  return (
    <>
      <Cabecalho
        titulo="Importação e exportação"
        kpis={[
          { icon: "box", rotulo: "Produtos ativos", valor: `${numero(resumo.ativos)} de ${numero(resumo.produtos)}` },
          { icon: "imagem", rotulo: "Fotos", valor: numero(resumo.fotos) },
          { icon: "alert", rotulo: "Ativos sem foto", valor: numero(resumo.ativosSemFoto) },
        ]}
      />
      <div className="grid gap-4 xl:grid-cols-[1.3fr_1fr]">
        <Card titulo="Exportar">
          <ul className="space-y-2">
            {saidas.map((s) => (
              <li key={s.tipo} className="tile flex flex-wrap items-center gap-3 p-3">
                <span className="min-w-[200px] flex-1 text-sm">
                  <span className="block font-semibold">{s.titulo}</span>
                  <span className="text-muted">{s.desc}</span>
                </span>
                <span className="flex flex-wrap gap-1.5">
                  {/* download de arquivo: <a> de propósito (o Link tentaria navegar) */}
                  <a href={`/admin/importacao/exportar/${s.tipo}`} className={LINK}>
                    <Icon name="download" className="size-4" /> Baixar
                  </a>
                  {s.feed && publico && <CopiarFeed url={s.feed} />}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
            {publico ? (
              <>
                <Chip tom="ok">Feeds no ar</Chip> O Google e a Meta leem os links sozinhos; o conteúdo se atualiza a cada hora.
              </>
            ) : (
              <>
                <Chip tom="neutro">Feeds desligados</Chip> Os links públicos dos feeds só funcionam quando a loja for liberada para o Google. Até lá, use o botão Baixar.
              </>
            )}
          </p>
          {feed.semFoto > 0 && (
            <p className="mt-2 text-sm text-muted">
              {numero(feed.semFoto)} {feed.semFoto === 1 ? "variação ativa ficou" : "variações ativas ficaram"} fora dos feeds por falta de foto.
            </p>
          )}
        </Card>
        <Card titulo="Importar">
          <ul className="space-y-2">
            {entradas.map((e) => (
              <li key={e.titulo} className="tile flex gap-3 p-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white ring-1 ring-line">
                  <Icon name={e.icone} className="size-4" />
                </span>
                <span className="text-sm">
                  <span className="block font-semibold">{e.titulo}</span>
                  <span className="text-muted">{e.texto}</span>
                  {e.href && (
                    <Link href={e.href} className="-mx-2 mt-1 flex min-h-8 w-fit items-center gap-1 rounded-full px-2 text-[13px] font-semibold text-ink hover:bg-white">
                      {e.rotulo} <Icon name="chevronRight" className="size-3.5" />
                    </Link>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
