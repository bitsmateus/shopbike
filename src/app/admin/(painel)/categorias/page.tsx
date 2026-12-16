import type { Metadata } from "next";
import { numero } from "@/lib/format";
import { TABELAS_TAMANHO } from "@/modules/catalogo/regras";
import { categoriasParaLigar, gruposDaBruning } from "@/modules/catalogo/grupos-bruning-repositorio";
import { contagemSelosETags, listarCategorias, listarMarcas } from "@/modules/catalogo/repositorio";
import { Cabecalho } from "@/ui/painel/ui";
import { Categorias } from "./categorias";
import { GruposBruning } from "./grupos-bruning";

export const metadata: Metadata = { title: "Categorias e marcas" };

export default async function CategoriasPage({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const [cats, marcas, contagem, grupos, opcoes, { aba }] = await Promise.all([listarCategorias(), listarMarcas(), contagemSelosETags(), gruposDaBruning(), categoriasParaLigar(), searchParams]);
  return (
    <>
      <Cabecalho
        titulo="Categorias e marcas"
        kpis={[
          { icon: "tag", rotulo: "Categorias", valor: numero(cats.length) },
          { icon: "star", rotulo: "Marcas", valor: numero(marcas.length) },
          { icon: "doc", rotulo: "Tabelas de tamanho", valor: numero(TABELAS_TAMANHO.length) },
        ]}
      />
      <Categorias
        categorias={cats}
        marcas={marcas}
        selos={contagem.selos}
        tags={contagem.tags}
        grupos={<GruposBruning grupos={grupos} categorias={opcoes} />}
        abaInicial={aba === "bruning" ? "Grupos da Bruning" : "Categorias"}
      />
    </>
  );
}
