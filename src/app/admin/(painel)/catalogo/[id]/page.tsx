import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { entradaDoProduto, historicoDoProduto, obterProduto, opcoesCatalogo } from "@/modules/catalogo/repositorio";
import type { ProdutoEntrada } from "@/modules/catalogo/regras";
import { limiteDaLoja } from "@/modules/precos/parcelamento";
import { obterConfig, promocoesValendo, redeAcimaDe12x, regraParaProduto } from "@/modules/precos/repositorio";
import { EditorProduto, type InfoPrecos } from "./editor";

type Props = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function carregar(id: string) {
  if (id === "novo") return null;
  if (!UUID.test(id)) notFound();
  const p = await obterProduto(id);
  if (!p) notFound();
  return p;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const p = await carregar(id);
  return { title: p?.nome ?? "Novo produto" };
}

const VAZIO: ProdutoEntrada = {
  nome: "",
  slug: "",
  codigo: "",
  ean: "",
  marcaId: null,
  status: "rascunho",
  descricaoCurta: "",
  descricao: "",
  ficha: [
    { nome: "Quadro", valor: "" },
    { nome: "Aro", valor: "" },
  ],
  garantia: "",
  disponibilidade: "Pronta entrega",
  tabelaTamanhos: null,
  precoCentavos: 0,
  sobConsulta: false,
  precoDeCentavos: null,
  limiteParcelas: null,
  pesoGramas: null,
  alturaCm: null,
  larguraCm: null,
  comprimentoCm: null,
  manuseioDias: 1,
  seoTitulo: "",
  seoDescricao: "",
  videoUrl: "",
  selos: [],
  tags: [],
  seminova: null,
  categorias: [],
  variacoes: [],
};

export default async function ProdutoPage({ params }: Props) {
  const { id } = await params;
  const [p, opcoes, historico] = await Promise.all([carregar(id), opcoesCatalogo(), id === "novo" ? [] : historicoDoProduto(id)]);

  const precos = await infoPrecos(p);

  const nomeCat = (cid: string | null): string => {
    const c = opcoes.categorias.find((x) => x.id === cid);
    return c ? (c.paiId ? `${nomeCat(c.paiId)} › ${c.nome}` : c.nome) : "";
  };

  return (
    <EditorProduto
      key={p?.id ?? "novo"}
      inicial={p ? entradaDoProduto(p) : VAZIO}
      meta={
        p
          ? {
              id: p.id,
              fotos: p.fotos,
              codigoErp: p.codigoErp,
              erpDados: p.erpDados,
              reservado: Object.fromEntries(p.variacoes.map((v) => [v.id, v.reservado])),
              statusSalvo: p.status,
              slugSalvo: p.slug,
              pesoEstimado: p.pesoEstimado ? p.pesoGramas : null,
            }
          : null
      }
      categorias={opcoes.categorias
        .map((c) => ({ id: c.id, nome: nomeCat(c.id), ativo: c.ativo }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))}
      marcas={opcoes.marcas.map((m) => ({ id: m.id, nome: m.nome }))}
      precos={precos}
      historico={historico.map((h) => ({ quando: h.quando.toISOString(), quem: h.quem, descricao: h.descricao }))}
    />
  );
}

/** Regra de parcelas herdada, desconto à vista e promoção valendo, para a prévia "na loja aparece". */
async function infoPrecos(p: Awaited<ReturnType<typeof carregar>>): Promise<InfoPrecos> {
  const cfg = await obterConfig();
  const limiteLoja = limiteDaLoja(cfg, redeAcimaDe12x());
  if (!p) return { descontoPix: cfg.descontoPix, limiteLoja, herdada: { maxParcelas: limiteLoja, parcelaMinimaCentavos: cfg.parcelaMinimaCentavos, origemNome: "Regra geral da loja" }, promocao: null };
  const [herdada, promos] = await Promise.all([regraParaProduto(p.id, null, p.marcaId), promocoesValendo([p.id])]);
  const promo = promos.get(p.id);
  const fim = promo ? new Date(promo.fim.getTime() - 1).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "";
  return {
    descontoPix: cfg.descontoPix,
    limiteLoja,
    herdada: { maxParcelas: herdada.maxParcelas, parcelaMinimaCentavos: herdada.parcelaMinimaCentavos, origemNome: herdada.origemNome },
    promocao: promo && promo.precoPromocionalCentavos < p.precoCentavos ? { nome: promo.nome, precoCentavos: promo.precoPromocionalCentavos, fim } : null,
  };
}
