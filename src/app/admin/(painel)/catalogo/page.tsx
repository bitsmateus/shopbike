import type { Metadata } from "next";
import { numero } from "@/lib/format";
import { exemploPermitido } from "@/modules/catalogo/exemplo";
import { listarCategorias, listarProdutos, resumoCatalogo } from "@/modules/catalogo/repositorio";
import { Cabecalho } from "@/ui/painel/ui";
import { Catalogo } from "./catalogo";

export const metadata: Metadata = { title: "Catálogo" };

type Props = { searchParams: Promise<{ q?: string; cat?: string; aba?: string; status?: string; pagina?: string }> };

/** Categorias com o caminho no nome ("Bicicletas › Mountain bike") para o filtro. */
function caminhos(cats: Awaited<ReturnType<typeof listarCategorias>>) {
  const nome = (id: string | null): string => {
    const c = cats.find((x) => x.id === id);
    return c ? (c.paiId ? `${nome(c.paiId)} › ${c.nome}` : c.nome) : "";
  };
  return cats.map((c) => ({ id: c.id, nome: nome(c.id) })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export default async function CatalogoPage({ searchParams }: Props) {
  const sp = await searchParams;
  const aba = sp.aba === "revisao" ? "revisao" : "todos";
  const pagina = Math.max(1, Number(sp.pagina) || 1);
  const [lista, resumo, cats] = await Promise.all([
    listarProdutos({ busca: sp.q, categoriaId: sp.cat || undefined, status: sp.status || undefined, revisao: aba === "revisao", pagina }),
    resumoCatalogo(),
    listarCategorias(),
  ]);
  const fracos = aba === "revisao" ? lista.total : (await listarProdutos({ revisao: true, porPagina: 10 })).total;

  return (
    <>
      <Cabecalho
        titulo="Catálogo"
        kpis={[
          { icon: "box", rotulo: "Produtos ativos", valor: numero(resumo.ativos) },
          { icon: "tag", rotulo: "Ativos sem estoque", valor: numero(resumo.semEstoque) },
          { icon: "alert", rotulo: "Cadastro fraco", valor: numero(fracos) },
        ]}
      />
      <Catalogo
        itens={lista.itens.map((i) => ({ ...i, atualizadoEm: i.atualizadoEm.toISOString() }))}
        total={lista.total}
        pagina={lista.pagina}
        porPagina={lista.porPagina}
        filtros={{ q: sp.q ?? "", cat: sp.cat ?? "", aba, status: sp.status ?? "" }}
        categorias={caminhos(cats)}
        totalCatalogo={resumo.total}
        fracos={fracos}
        podeCarregarExemplo={resumo.total === 0 && exemploPermitido()}
      />
    </>
  );
}
