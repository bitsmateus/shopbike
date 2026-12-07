import type { Metadata } from "next";
import { numero } from "@/lib/format";
import { TABELAS_TAMANHO } from "@/modules/catalogo/regras";
import { contagemSelosETags, listarCategorias, listarMarcas } from "@/modules/catalogo/repositorio";
import { Cabecalho } from "@/ui/painel/ui";
import { Categorias } from "./categorias";

export const metadata: Metadata = { title: "Categorias e marcas" };

export default async function CategoriasPage() {
  const [cats, marcas, contagem] = await Promise.all([listarCategorias(), listarMarcas(), contagemSelosETags()]);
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
      <Categorias categorias={cats} marcas={marcas} selos={contagem.selos} tags={contagem.tags} />
    </>
  );
}
