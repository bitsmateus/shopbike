import type { Metadata } from "next";
import { contagemSelosETags, listarCategorias, listarMarcas } from "@/modules/catalogo/repositorio";
import { limiteDaLoja } from "@/modules/precos/parcelamento";
import { contarEmPromocao, listarPromocoes, listarRegras, obterConfig, redeAcimaDe12x } from "@/modules/precos/repositorio";
import { Cabecalho } from "@/ui/painel/ui";
import { Precos, type AbaPrecos } from "./precos";

export const metadata: Metadata = { title: "Preços e parcelamento" };

type Props = { searchParams: Promise<{ aba?: string }> };

const ABAS: Record<string, AbaPrecos> = { promocoes: "Promoções", massa: "Alterar em massa", parcelamento: "Parcelamento", avista: "Desconto à vista", listas: "Listas de preço" };

export default async function PrecosPage({ searchParams }: Props) {
  const sp = await searchParams;
  const [cfg, regras, promocoes, emPromocao, categorias, marcas, etiquetas] = await Promise.all([
    obterConfig(),
    listarRegras(),
    listarPromocoes(),
    contarEmPromocao(),
    listarCategorias(),
    listarMarcas(),
    contagemSelosETags(),
  ]);
  const rede = redeAcimaDe12x();
  const limite = limiteDaLoja(cfg, rede);
  const caminho = (id: string | null): string => {
    const c = categorias.find((x) => x.id === id);
    return c ? (c.paiId ? `${caminho(c.paiId)} › ${c.nome}` : c.nome) : "";
  };

  return (
    <>
      <Cabecalho
        titulo="Preços e parcelamento"
        kpis={[
          { icon: "card", rotulo: "Parcelamento geral", valor: `até ${limite}x` },
          { icon: "pix", rotulo: "Desconto no Pix", valor: `${cfg.descontoPix}%` },
          { icon: "tag", rotulo: "Em promoção agora", valor: String(emPromocao) },
        ]}
      />
      <Precos
        abaInicial={ABAS[sp.aba ?? ""] ?? "Promoções"}
        config={cfg}
        redeAcimaDe12x={rede}
        regras={regras.map((r) => ({ id: r.id, tipo: r.tipo, alvoId: r.alvoId, alvo: r.tipo === "categoria" ? caminho(r.alvoId) : r.alvo, maxParcelas: r.maxParcelas, parcelaMinimaCentavos: r.parcelaMinimaCentavos, ativo: r.ativo }))}
        promocoes={promocoes.map((p) => ({ ...p, inicio: p.inicio.toISOString(), fim: p.fim.toISOString(), criadoEm: p.criadoEm.toISOString(), canceladaEm: p.canceladaEm?.toISOString() ?? null }))}
        categorias={categorias.map((c) => ({ id: c.id, nome: caminho(c.id) })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))}
        marcas={marcas.map((m) => ({ id: m.id, nome: m.nome }))}
        tags={etiquetas.tags.map((t) => t.nome)}
      />
    </>
  );
}
