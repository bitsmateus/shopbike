import { describe, expect, it } from "vitest";
import { centavosDeTexto, errosPorCampo, textoDeCentavos, gerarSlug, normalizarEntrada, ProdutoEntrada, problemasParaPublicar, type ProdutoEntrada as Entrada } from "./regras";

const base = (): Entrada => ({
  nome: "Oggi Big Wheel 7.0",
  slug: "",
  codigo: "OGBW7",
  ean: "",
  marcaId: null,
  status: "rascunho",
  descricaoCurta: "MTB aro 29",
  descricao: "",
  ficha: [],
  garantia: "",
  disponibilidade: "Pronta entrega",
  tabelaTamanhos: null,
  precoCentavos: 449_900,
  precoDeCentavos: null,
  sobConsulta: false,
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
  categorias: [{ id: "6f1c2d1e-1b2a-4c3d-9e8f-0a1b2c3d4e5f", principal: true }],
  variacoes: [{ sku: "OGBW7-17-PRE", ean: "", tamanho: "17", cor: "Preto", corHex: "#1a1917", aro: "29", estoque: 3, ativo: true }],
});

describe("endereço amigável (slug)", () => {
  it("tira acento, símbolo e espaço", () => {
    expect(gerarSlug("Oggi Big Wheel 7.0 – 2027!")).toBe("oggi-big-wheel-7-0-2027");
    expect(gerarSlug("Capacete Specialized Align II (MIPS)")).toBe("capacete-specialized-align-ii-mips");
    expect(gerarSlug("Câmara de ar Pirelli")).toBe("camara-de-ar-pirelli");
  });
  it("não termina nem começa com hífen e tem limite de tamanho", () => {
    expect(gerarSlug("  --Bike--  ")).toBe("bike");
    expect(gerarSlug("a".repeat(200)).length).toBeLessThanOrEqual(90);
  });
});

describe("validação do produto", () => {
  it("aceita um produto completo", () => {
    expect(ProdutoEntrada.safeParse(base()).success).toBe(true);
  });

  it("mostra cada erro no campo certo", () => {
    const r = ProdutoEntrada.safeParse({
      ...base(),
      nome: "x",
      slug: "Com Espaço",
      precoDeCentavos: 100_000,
      variacoes: [
        { ...base().variacoes[0], estoque: -1 },
        { ...base().variacoes[0], ean: "123" },
      ],
    });
    expect(r.success).toBe(false);
    const e = errosPorCampo(r.error!);
    expect(e.nome).toMatch(/nome/);
    expect(e.slug).toMatch(/minúsculas/);
    expect(e.precoDeCentavos).toMatch(/maior/);
    expect(e["variacoes.0.estoque"]).toMatch(/negativo/);
    expect(e["variacoes.1.ean"]).toMatch(/EAN/);
    expect(e["variacoes.1.sku"]).toMatch(/repetido/);
  });

  it("recusa vídeo que não é do YouTube ou Vimeo e mais de 21 parcelas", () => {
    const e = errosPorCampo(ProdutoEntrada.safeParse({ ...base(), videoUrl: "https://site.com/video", limiteParcelas: 24 }).error!);
    expect(e.videoUrl).toBeDefined();
    expect(e.limiteParcelas).toBeDefined();
  });
});

describe("normalização", () => {
  it("gera o slug pelo nome, limpa a ficha e as tags, põe SKU em maiúsculas", () => {
    const n = normalizarEntrada({
      ...base(),
      ficha: [
        { nome: "Aro", valor: "29" },
        { nome: "", valor: "" },
      ],
      tags: ["Black Friday", "black-friday", " Aro 29 "],
      variacoes: [{ ...base().variacoes[0], sku: "ogbw7-17-pre", corHex: "#1A1917" }],
    });
    expect(n.slug).toBe("oggi-big-wheel-7-0");
    expect(n.ficha).toEqual([{ nome: "Aro", valor: "29" }]);
    expect(n.tags).toEqual(["black-friday", "aro-29"]);
    expect(n.variacoes[0]).toMatchObject({ sku: "OGBW7-17-PRE", corHex: "#1a1917" });
  });

  it("sem categoria principal, a primeira vira principal", () => {
    const n = normalizarEntrada({ ...base(), categorias: [{ id: "a1b2c3d4-0000-4000-8000-000000000001", principal: false }, { id: "a1b2c3d4-0000-4000-8000-000000000002", principal: false }] });
    expect(n.categorias.map((c) => c.principal)).toEqual([true, false]);
  });
});

describe("o que falta para publicar", () => {
  it("produto completo pode publicar", () => {
    expect(problemasParaPublicar(base())).toEqual([]);
  });
  it("lista o que falta", () => {
    expect(problemasParaPublicar({ ...base(), precoCentavos: 0, categorias: [], variacoes: [{ ...base().variacoes[0], ativo: false }], descricaoCurta: "" })).toEqual([
      "Defina o preço (ou marque “sob consulta”).",
      "Escolha pelo menos uma categoria.",
      "Tenha pelo menos uma variação ativa.",
      "Escreva uma descrição.",
    ]);
  });
  it("sob consulta publica sem preço", () => {
    expect(problemasParaPublicar({ ...base(), precoCentavos: 0, sobConsulta: true })).toEqual([]);
  });
});

describe("dinheiro digitado", () => {
  it("lê os formatos comuns sem float", () => {
    expect(centavosDeTexto("4.499,90")).toBe(449_990);
    expect(centavosDeTexto("R$ 4499,9")).toBe(449_990);
    expect(centavosDeTexto("4499.90")).toBe(449_990);
    expect(centavosDeTexto("4499")).toBe(449_900);
    expect(centavosDeTexto("4.499")).toBe(449_900);
    expect(centavosDeTexto("0,1")).toBe(10);
    expect(centavosDeTexto("")).toBe(0);
  });
  it("recusa o que não é valor", () => {
    for (const t of ["abc", "4,499,90", "1,234", "-10", "44.99.0"]) expect(centavosDeTexto(t)).toBeNull();
  });
  it("volta para o campo", () => {
    expect(textoDeCentavos(449_990)).toBe("4.499,90");
    expect(textoDeCentavos(5)).toBe("0,05");
    expect(textoDeCentavos(null)).toBe("");
  });
});
