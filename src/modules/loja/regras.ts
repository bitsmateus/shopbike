/*
 * Loja: o produto como o cliente vê (preço vigente, parcelas da regra, fotos, variações com estoque).
 * Só regras puras e tipos (podem ir para o navegador). A leitura no banco fica em ./repositorio.
 */
import type { ArtKind } from "@/ui/product-art";
import type { FonteProdutos } from "@/modules/vitrine/tipos";

export type FotoLoja = { midiaId: string; larguras: number[]; largura: number; altura: number; alt: string; cor: string };
export type CorLoja = { nome: string; hex: string };
export type RegraParcelasLoja = { maxParcelas: number; parcelaMinimaCentavos: number };

/** O que o card da listagem e a vitrine precisam. Dinheiro em centavos. */
export type CardLoja = {
  id: string;
  slug: string;
  nome: string;
  marca: string;
  /** nome da categoria principal (filtro "Tipo") */
  tipo: string;
  categoriaSlug: string;
  ehBike: boolean;
  /** ilustração quando o produto ainda não tem foto */
  arte: ArtKind;
  preco: number;
  precoDe: number | null;
  emPromocao: boolean;
  sobConsulta: boolean;
  selos: string[];
  cores: CorLoja[];
  tamanhos: string[];
  aros: string[];
  capa: FotoLoja | null;
  parcelas: RegraParcelasLoja;
  descontoPix: number;
  /** unidades disponíveis (estoque − reservado) somando as variações ativas */
  disponivel: number;
  criadoEm: string;
};

export type VariacaoLoja = { sku: string; tamanho: string; cor: string; aro: string; disponivel: number };

export type ProdutoLoja = CardLoja & {
  codigo: string;
  ean: string | null;
  descricaoCurta: string;
  descricao: string;
  ficha: { nome: string; valor: string }[];
  garantia: string;
  disponibilidade: string;
  tabelaTamanhos: string | null;
  seminova: { estado: string; laudo: string; ano: string; revisadoPor: string; garantia: string } | null;
  videoUrl: string | null;
  fotos: FotoLoja[];
  variacoes: VariacaoLoja[];
  /** da raiz até a categoria principal */
  trilha: { nome: string; slug: string }[];
  promocaoFim: string | null;
  seoTitulo: string;
  seoDescricao: string;
  atualizadoEm: string;
};

/** Raiz da árvore que marca "é bicicleta" (frete grátis e selo da vitrine, tabela de quadro). */
export const SLUG_BICICLETAS = "bicicletas";

/* ---------------------------------------------------------------- cores */

const CORES_CONHECIDAS: Record<string, string> = {
  vermelho: "#e30618",
  preto: "#1a1917",
  grafite: "#5f5d58",
  cinza: "#8b8983",
  prata: "#c0c0c0",
  branco: "#e9e7e3",
  azul: "#2c6bc8",
  verde: "#3d7a4a",
  amarelo: "#f2c230",
  laranja: "#ef7d22",
  rosa: "#e58fb1",
  roxo: "#6a4c93",
  marrom: "#7a5230",
  bege: "#d8c8a8",
};
const COR_NEUTRA = "#d8d6d1";

const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Hex da cor: o do cadastro; senão, pelo nome ("Azul Petróleo" → azul); senão, cinza neutro. */
export function hexDaCor(nome: string, hex?: string | null): string {
  if (hex && /^#[0-9a-f]{6}$/i.test(hex)) return hex.toLowerCase();
  const n = semAcento(nome.toLowerCase());
  // a primeira palavra conhecida manda ("Preto/Vermelho" → preto)
  const chave = n.split(/[\s/-]+/).find((p) => Object.hasOwn(CORES_CONHECIDAS, p));
  return chave ? CORES_CONHECIDAS[chave] : COR_NEUTRA;
}

type VariacaoBruta = { tamanho: string; cor: string; corHex: string | null; aro: string | null; disponivel: number };

/** Cores na ordem das variações, sem repetir (variação sem cor não entra). */
export function coresDasVariacoes(vs: VariacaoBruta[]): CorLoja[] {
  const r: CorLoja[] = [];
  for (const v of vs) if (v.cor && !r.some((c) => c.nome === v.cor)) r.push({ nome: v.cor, hex: hexDaCor(v.cor, v.corHex) });
  return r;
}

const unicos = (xs: string[]) => [...new Set(xs.filter(Boolean))];

/** Cor no endereço do produto (?cor=azul-petroleo): links da IA e do feed de catálogo abrem já na cor certa. */
export const slugCor = (nome: string) =>
  semAcento(nome)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** A cor do produto que casa com o ?cor= do endereço, ou null. */
export const corPeloSlug = (cores: { nome: string }[], valor: string | null) => (valor ? (cores.find((c) => slugCor(c.nome) === valor)?.nome ?? null) : null);

export function tamanhosDasVariacoes(vs: VariacaoBruta[]) {
  return unicos(vs.map((v) => v.tamanho));
}

/** Aros das variações; se nenhuma tiver, o "Aro" da ficha técnica. */
export function arosDoProduto(vs: VariacaoBruta[], ficha: { nome: string; valor: string }[]) {
  const daVariacao = unicos(vs.map((v) => v.aro ?? ""));
  if (daVariacao.length) return daVariacao;
  const f = ficha.find((x) => semAcento(x.nome.toLowerCase()) === "aro")?.valor.trim();
  return f ? [f] : [];
}

/* ---------------------------------------------------------------- selos e ilustração */

/** Selos do cadastro, com "Promoção" só quando há promoção de fato e "Seminova" quando tem laudo. */
export function selosDoProduto(selos: string[], emPromocao: boolean, seminova: boolean) {
  const r = selos.filter((s) => s !== "Promoção" && s !== "Seminova");
  if (seminova) r.unshift("Seminova");
  if (emPromocao) r.unshift("Promoção");
  return r;
}

const ARTES: ArtKind[] = ["mtb", "speed", "urbana", "eletrica", "infantil", "capacete", "vestuario", "pecas", "acessorio", "pneu"];

/** Ilustração do produto sem foto: pela categoria (slug) mais específica que tiver desenho. */
export function arteDe(slugsDaTrilha: string[], ehBike: boolean): ArtKind {
  for (const s of [...slugsDaTrilha].reverse()) {
    if ((ARTES as string[]).includes(s)) return s as ArtKind;
    if (s === "eletricas") return "eletrica";
    if (s === "urbanas") return "urbana";
    if (s === "acessorios") return "capacete";
    if (s === "seminovas") return "mtb";
  }
  return ehBike ? "mtb" : "pecas";
}

/* ---------------------------------------------------------------- disponibilidade e vídeo */

export function textoEstoque(disponivel: number) {
  if (disponivel <= 0) return "Sem estoque nessa combinação";
  if (disponivel === 1) return "Última unidade";
  if (disponivel === 2) return "Últimas 2 unidades";
  return "Em estoque";
}

/** Endereço para incorporar o vídeo (YouTube sem cookies ou Vimeo). Outro endereço: null (vira link). */
export function embedDoVideo(url: string | null): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\.|^m\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1);
  else if (host === "youtube.com") id = u.searchParams.get("v") ?? (/^\/(shorts|embed)\/([^/]+)/.exec(u.pathname)?.[2] ?? null);
  if (id && /^[\w-]{6,20}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}`;
  const vimeo = host === "vimeo.com" ? /^\/(\d{5,12})$/.exec(u.pathname)?.[1] : null;
  return vimeo ? `https://player.vimeo.com/video/${vimeo}` : null;
}

/* ---------------------------------------------------------------- busca simples (até o Meilisearch, Passo 15) */

/** Termos da busca: minúsculos, sem acento, sem palavras curtas demais; no máximo 6. */
export function termosDaBusca(q: string): string[] {
  return unicos(
    semAcento(q.toLowerCase())
      .replace(/[^a-z0-9.,\s-]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2),
  ).slice(0, 6);
}

/* ---------------------------------------------------------------- dados estruturados (schema.org) */

const reaisSchema = (c: number) => (c / 100).toFixed(2);

/** `avaliacoes`: aggregateRating e review das avaliações publicadas (src/modules/avaliacoes); vazio sem nenhuma. */
export function jsonLdProduto(p: ProdutoLoja, base: string, imagens: string[], avaliacoes: Record<string, unknown> = {}) {
  const url = `${base}/p/${p.slug}`;
  const oferta = p.sobConsulta
    ? undefined
    : {
        "@type": "Offer",
        url,
        priceCurrency: "BRL",
        price: reaisSchema(p.preco),
        ...(p.promocaoFim ? { priceValidUntil: p.promocaoFim.slice(0, 10) } : {}),
        availability: p.disponivel > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
        itemCondition: p.seminova ? "https://schema.org/UsedCondition" : "https://schema.org/NewCondition",
        seller: { "@type": "Organization", name: "ShopBike" },
      };
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product",
        name: p.nome,
        url,
        sku: p.codigo,
        ...(p.ean ? { gtin: p.ean } : {}),
        ...(p.marca ? { brand: { "@type": "Brand", name: p.marca } } : {}),
        description: p.seoDescricao || p.descricaoCurta || p.descricao.slice(0, 300),
        ...(imagens.length ? { image: imagens } : {}),
        ...(p.tipo ? { category: p.tipo } : {}),
        ...(oferta ? { offers: oferta } : {}),
        ...avaliacoes,
      },
      jsonLdTrilha(base, [...p.trilha.map((c) => ({ nome: c.nome, url: `/c/${c.slug}` })), { nome: p.nome, url: `/p/${p.slug}` }]),
    ],
  };
}

export function jsonLdTrilha(base: string, itens: { nome: string; url: string }[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: [{ nome: "Início", url: "/" }, ...itens].map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x.nome, item: x.url === "/" ? base : base + x.url })),
  };
}

/** JSON dentro de <script>: sem "</script>" nem "<!--" que fechem a tag antes da hora. */
export function jsonParaScript(v: unknown) {
  return JSON.stringify(v).replace(/</g, "\\u003c");
}

/** Produtos de cada fonte dos blocos "Vitrine de produtos" do editor visual. */
export type VitrinesLoja = Partial<Record<FonteProdutos, CardLoja[]>>;
