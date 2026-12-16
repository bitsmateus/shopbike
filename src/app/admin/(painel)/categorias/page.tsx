import type { Metadata } from "next";
import { numero } from "@/lib/format";
import { TABELAS_TAMANHO } from "@/modules/catalogo/regras";
import { categoriasParaLigar, gruposDaBruning } from "@/modules/catalogo/grupos-bruning-repositorio";
import { categoriasComPeso } from "@/modules/catalogo/peso-categoria-repositorio";
import { contagemSelosETags, listarCategorias, listarMarcas } from "@/modules/catalogo/repositorio";
import { Cabecalho } from "@/ui/painel/ui";
import { Categorias } from "./categorias";
import { GruposBruning } from "./grupos-bruning";
import { PesoMedidas } from "./peso-medidas";

export const metadata: Metadata = { title: "Categorias e marcas" };

export default async function CategoriasPage({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const [cats, marcas, contagem, grupos, opcoes, pesos, { aba }] = await Promise.all([
    listarCategorias(),
    listarMarcas(),
    contagemSelosETags(),
    gruposDaBruning(),
    categoriasParaLigar(),
    categoriasComPeso(),
    searchParams,
  ]);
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
        pesos={<PesoMedidas linhas={pesos.linhas} resumo={pesos.resumo} />}
        abaInicial={aba === "bruning" ? "Grupos da Bruning" : aba === "peso" ? "Peso e medidas" : "Categorias"}
      />
    </>
  );
}
