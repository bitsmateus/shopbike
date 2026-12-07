"use client";

import { Icon } from "@/ui/icons";
import { useAviso } from "@/ui/painel/controles";
import { Botao } from "@/ui/painel/ui";

const saidas: { titulo: string; desc: string; feed?: string }[] = [
  { titulo: "Catálogo completo", desc: "XLSX com produtos, variações, preços e estoque" },
  { titulo: "URLs das imagens", desc: "Lista de todas as fotos com link público" },
  { titulo: "Feed Google Shopping", desc: "XML atualizado a cada hora", feed: "https://shopbike.com.br/feeds/google.xml" },
  { titulo: "Catálogo Meta", desc: "CSV para Facebook e Instagram, atualizado a cada hora", feed: "https://shopbike.com.br/feeds/meta.csv" },
  { titulo: "Códigos duplicados", desc: "SKUs e EANs repetidos" },
];

/** Exportações. Feed é um link que o Google/Meta leem: a ação principal é copiar o link. */
export function ListaExportar() {
  const { avisar, aviso } = useAviso();
  const copiar = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      avisar("Link do feed copiado: cole no Merchant Center ou no Gerenciador de Comércio");
    } catch {
      avisar(url);
    }
  };
  return (
    <ul className="space-y-2">
      {saidas.map((s) => (
        <li key={s.titulo} className="tile flex flex-wrap items-center gap-3 p-3">
          <span className="min-w-[180px] flex-1 text-sm">
            <span className="block font-semibold">{s.titulo}</span>
            <span className="text-muted">{s.desc}</span>
          </span>
          {s.feed ? (
            <span className="flex gap-1.5">
              <Botao tom="ghost" tamanho="card" onClick={() => avisar(`${s.titulo}: arquivo baixado`)}>
                <Icon name="download" className="size-4" /> Baixar
              </Botao>
              <Botao tamanho="card" onClick={() => copiar(s.feed!)}>
                <Icon name="copy" className="size-4" /> Copiar link do feed
              </Botao>
            </span>
          ) : (
            <Botao tom="ghost" tamanho="card" onClick={() => avisar(`${s.titulo}: arquivo baixado`)}>
              <Icon name="download" className="size-4" /> Baixar
            </Botao>
          )}
        </li>
      ))}
      {aviso}
    </ul>
  );
}

/** Link do relatório de erros de uma importação (alvo de 32px, sem vermelho). */
export function BaixarErros({ qtd, arquivo }: { qtd: number; arquivo: string }) {
  const { avisar, aviso } = useAviso();
  return (
    <>
      <button onClick={() => avisar(`Relatório de erros de ${arquivo} baixado (XLSX)`)} className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-sm font-semibold text-ink hover:bg-snow">
        <Icon name="download" className="size-4" /> Baixar {qtd} {qtd === 1 ? "erro" : "erros"}
      </button>
      {aviso}
    </>
  );
}

/** Ação de cada tipo de importação (baixar modelo, ver regra). */
export function AcaoEntrada({ rotulo }: { rotulo: string }) {
  const { avisar, aviso } = useAviso();
  return (
    <>
      <button onClick={() => avisar(rotulo === "Ver regra de nomes" ? "Nome do arquivo = código do produto + número da foto (CODIGO-1.jpg, CODIGO-2.jpg)" : "Modelo baixado (XLSX)")} className="-mx-2 mt-1 inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-[13px] font-semibold text-ink hover:bg-white">
        {rotulo} <Icon name="chevronRight" className="size-3.5" />
      </button>
      {aviso}
    </>
  );
}
