import { describe, expect, it } from "vitest";
import { precoDoCard } from "@/modules/vitrine/operacoes";
import {
  arosDoProduto,
  arteDe,
  coresDasVariacoes,
  embedDoVideo,
  hexDaCor,
  jsonLdProduto,
  jsonParaScript,
  selosDoProduto,
  tamanhosDasVariacoes,
  termosDaBusca,
  textoEstoque,
  type ProdutoLoja,
} from "./regras";

const v = (tamanho: string, cor: string, o: { corHex?: string | null; aro?: string | null; disponivel?: number } = {}) => ({ tamanho, cor, corHex: o.corHex ?? null, aro: o.aro ?? null, disponivel: o.disponivel ?? 1 });

describe("cores, tamanhos e aros das variações", () => {
  it("usa o hex do cadastro, senão reconhece a cor pelo nome, senão cinza neutro", () => {
    expect(hexDaCor("Vermelho", "#FF0000")).toBe("#ff0000");
    expect(hexDaCor("Azul Petróleo")).toBe("#2c6bc8");
    expect(hexDaCor("Preto/Vermelho")).toBe("#1a1917");
    expect(hexDaCor("Cáqui")).toBe("#d8d6d1");
    expect(hexDaCor("Verde", "verde")).toBe("#3d7a4a"); // hex inválido no cadastro: vale o nome
  });

  it("lista cores e tamanhos na ordem, sem repetir e sem vazios", () => {
    const vs = [v("17", "Preto", { corHex: "#111111" }), v("19", "Preto"), v("17", "Vermelho"), v("", "")];
    expect(coresDasVariacoes(vs)).toEqual([
      { nome: "Preto", hex: "#111111" },
      { nome: "Vermelho", hex: "#e30618" },
    ]);
    expect(tamanhosDasVariacoes(vs)).toEqual(["17", "19"]);
  });

  it("aro: o das variações; sem ele, o da ficha técnica", () => {
    expect(arosDoProduto([v("M", "", { aro: "29" }), v("L", "", { aro: "27.5" })], [])).toEqual(["29", "27.5"]);
    expect(arosDoProduto([v("M", "")], [{ nome: "Aro", valor: " 29 " }])).toEqual(["29"]);
    expect(arosDoProduto([v("M", "")], [{ nome: "Quadro", valor: "Alumínio" }])).toEqual([]);
  });
});

describe("selos e ilustração", () => {
  it("Promoção só com promoção de fato; Seminova pelo laudo", () => {
    expect(selosDoProduto(["Promoção", "Lançamento"], false, false)).toEqual(["Lançamento"]);
    expect(selosDoProduto(["Lançamento"], true, true)).toEqual(["Promoção", "Seminova", "Lançamento"]);
    expect(selosDoProduto(["Seminova"], false, false)).toEqual([]);
  });

  it("escolhe a ilustração pela categoria mais específica", () => {
    expect(arteDe(["bicicletas", "speed"], true)).toBe("speed");
    expect(arteDe(["bicicletas", "eletricas"], true)).toBe("eletrica");
    expect(arteDe(["bicicletas", "gravel"], true)).toBe("mtb");
    expect(arteDe(["pecas-e-acessorios", "acessorios"], false)).toBe("capacete");
    expect(arteDe([], false)).toBe("pecas");
  });

  it("texto do estoque", () => {
    expect(textoEstoque(0)).toMatch(/Sem estoque/);
    expect(textoEstoque(1)).toBe("Última unidade");
    expect(textoEstoque(2)).toBe("Últimas 2 unidades");
    expect(textoEstoque(9)).toBe("Em estoque");
  });
});

describe("vídeo", () => {
  it("incorpora YouTube (sem cookies) e Vimeo; o resto não", () => {
    expect(embedDoVideo("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(embedDoVideo("https://youtu.be/dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(embedDoVideo("https://youtube.com/shorts/dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(embedDoVideo("https://vimeo.com/123456789")).toBe("https://player.vimeo.com/video/123456789");
    expect(embedDoVideo("https://exemplo.com/video.mp4")).toBeNull();
    expect(embedDoVideo("javascript:alert(1)")).toBeNull();
    expect(embedDoVideo("https://www.youtube.com/watch?v=<script>")).toBeNull();
    expect(embedDoVideo(null)).toBeNull();
  });
});

describe("busca", () => {
  it("termos minúsculos, sem acento, sem curinga do LIKE e no máximo 6", () => {
    expect(termosDaBusca("  Bicicleta ELÉTRICA aro 29 ")).toEqual(["bicicleta", "eletrica", "aro", "29"]);
    expect(termosDaBusca("100%_off a")).toEqual(["100", "off"]);
    expect(termosDaBusca("a b c d e f g h i j k l m n o p")).toEqual([]);
    expect(termosDaBusca("um dois tres quatro cinco seis sete")).toHaveLength(6);
  });
});

describe("preço do card na vitrine", () => {
  const card = { preco: 449_900, precoDe: 499_900, parcelas: { maxParcelas: 10, parcelaMinimaCentavos: 5_000 }, descontoPix: 8 };
  it("respeita a regra do produto, o limite do bloco e o desconto Pix da loja", () => {
    expect(precoDoCard(card, 21)).toEqual({ de: 499_900, por: 449_900, parcelas: 10, parcela: 44_990, pix: 413_908, descontoPct: 10 });
    expect(precoDoCard(card, 6).parcelas).toBe(6);
    expect(precoDoCard({ ...card, preco: 12_000, precoDe: null }, 21)).toMatchObject({ de: undefined, parcelas: 2, descontoPct: 0 });
  });
});

describe("dados estruturados", () => {
  const p = {
    id: "1", slug: "bike-x", nome: "Bike X", marca: "Oggi", tipo: "Mountain bike", categoriaSlug: "mtb", ehBike: true, arte: "mtb", preco: 199_990, precoDe: 249_990,
    emPromocao: true, sobConsulta: false, selos: [], cores: [], tamanhos: [], aros: [], capa: null, parcelas: { maxParcelas: 12, parcelaMinimaCentavos: 5_000 }, descontoPix: 10,
    disponivel: 3, criadoEm: "2026-01-01T00:00:00.000Z", codigo: "BX1", ean: "7891234567895", descricaoCurta: "Curta", descricao: "Longa", ficha: [], garantia: "", disponibilidade: "Pronta entrega",
    tabelaTamanhos: null, seminova: null, videoUrl: null, fotos: [], variacoes: [], trilha: [{ nome: "Bicicletas", slug: "bicicletas" }, { nome: "Mountain bike", slug: "mtb" }],
    promocaoFim: "2026-12-20T03:00:00.000Z", seoTitulo: "", seoDescricao: "Descrição SEO", atualizadoEm: "2026-01-01T00:00:00.000Z",
  } satisfies ProdutoLoja;

  it("Product com oferta (preço vigente, validade da promoção, estoque) e trilha absoluta", () => {
    const ld = jsonLdProduto(p, "https://loja.test", ["https://loja.test/api/midia/a/960.webp"]);
    const [prod, trilha] = ld["@graph"] as unknown as [Record<string, unknown>, { itemListElement: { name: string; item: string }[] }];
    expect(prod).toMatchObject({ "@type": "Product", name: "Bike X", sku: "BX1", gtin: "7891234567895", brand: { name: "Oggi" }, description: "Descrição SEO", image: ["https://loja.test/api/midia/a/960.webp"] });
    expect(prod.offers).toMatchObject({ price: "1999.90", priceCurrency: "BRL", priceValidUntil: "2026-12-20", availability: "https://schema.org/InStock", itemCondition: "https://schema.org/NewCondition" });
    expect(prod).not.toHaveProperty("aggregateRating"); // sem avaliação inventada
    expect(trilha.itemListElement.map((i) => i.item)).toEqual(["https://loja.test", "https://loja.test/c/bicicletas", "https://loja.test/c/mtb", "https://loja.test/p/bike-x"]);
  });

  it("sob consulta não publica preço; esgotado e seminova aparecem na oferta", () => {
    expect(jsonLdProduto({ ...p, sobConsulta: true }, "https://loja.test", [])["@graph"][0]).not.toHaveProperty("offers");
    const usado = jsonLdProduto({ ...p, disponivel: 0, seminova: { estado: "Bom", laudo: "", ano: "", revisadoPor: "", garantia: "" } }, "https://loja.test", [])["@graph"][0] as unknown as { offers: Record<string, string> };
    expect(usado.offers.availability).toBe("https://schema.org/OutOfStock");
    expect(usado.offers.itemCondition).toBe("https://schema.org/UsedCondition");
  });

  it("o JSON não fecha a tag <script> antes da hora", () => {
    const s = jsonParaScript({ nome: "</script><script>alert(1)</script>" });
    expect(s).not.toContain("</script>");
    expect(JSON.parse(s)).toEqual({ nome: "</script><script>alert(1)</script>" });
  });
});
