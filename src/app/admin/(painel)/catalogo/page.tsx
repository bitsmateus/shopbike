import type { Metadata } from "next";
import { numero } from "@/lib/format";
import { exemploPermitido } from "@/modules/catalogo/exemplo";
import { listarCategorias, listarMarcas, listarProdutos, resumoCatalogo } from "@/modules/catalogo/repositorio";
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
  const aba = sp.aba === "revisao" || sp.aba === "prontos" ? sp.aba : "todos";
  const pagina = Math.max(1, Number(sp.pagina) || 1);
  const [lista, resumo, cats, marcas] = await Promise.all([
    listarProdutos({ busca: sp.q, categoriaId: sp.cat || undefined, status: sp.status || undefined, revisao: aba === "revisao", prontos: aba === "prontos", pagina }),
    resumoCatalogo(),
    listarCategorias(),
    listarMarcas(),
  ]);
  const [fracos, prontos] = await Promise.all([
    aba === "revisao" ? lista.total : listarProdutos({ revisao: true, porPagina: 10 }).then((l) => l.total),
    aba === "prontos" ? lista.total : listarProdutos({ prontos: true, porPagina: 10 }).then((l) => l.total),
  ]);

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
        marcas={marcas.map((m) => ({ id: m.id, nome: m.nome }))}
        totalCatalogo={resumo.total}
        fracos={fracos}
        prontos={prontos}
        podeCarregarExemplo={resumo.total === 0 && exemploPermitido()}
      />
    </>
  );
}
