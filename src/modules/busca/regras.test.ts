import { describe, expect, it } from "vitest";
import { aplicarFixados, CONFIG_INDICE, documentoDoProduto, lerEquivalentes, normalizarTermo, RELEVANCIA, sinonimosParaMeili } from "./regras";

describe("termos", () => {
  it("normaliza para guardar e comparar", () => {
    expect(normalizarTermo("  Bicicleta   ELÉTRICA ")).toBe("bicicleta eletrica");
    expect(normalizarTermo("Câmara de ar")).toBe("camara de ar");
    expect(normalizarTermo("x".repeat(150))).toHaveLength(100);
  });

  it("lê os equivalentes digitados, sem repetir nem incluir o próprio termo", () => {
    expect(lerEquivalentes("road, Estrada ; bike de estrada\nroad, speed, s", "speed")).toEqual(["road", "estrada", "bike de estrada"]);
    expect(lerEquivalentes(["Bicicleta", "bicicleta"], "bike")).toEqual(["bicicleta"]);
    expect(lerEquivalentes("Tênis de clip, tenis de clip, Sapatilha", "sapatilha")).toEqual(["tênis de clip"]); // guarda com acento, compara sem
  });
});

describe("sinônimos para o Meilisearch", () => {
  it("valem nos dois sentidos e grupos com a mesma palavra se juntam", () => {
    expect(
      sinonimosParaMeili([
        { termo: "bike", equivalentes: ["bicicleta"] },
        { termo: "bicicleta", equivalentes: ["magrela"] },
        { termo: "mtb", equivalentes: ["Mountain Bike"] },
      ]),
    ).toEqual({
      bike: ["bicicleta"],
      bicicleta: ["bike", "magrela"],
      magrela: ["bicicleta"],
      mtb: ["mountain bike"],
      "mountain bike": ["mtb"],
    });
    expect(sinonimosParaMeili([])).toEqual({});
  });
});

describe("fixados", () => {
  it("vão para o topo na ordem da curadoria, sem repetir; os que não estão na loja ficam de fora", () => {
    expect(aplicarFixados(["a", "b", "c"], ["c", "x", "c"])).toEqual(["c", "x", "a", "b"]);
    expect(aplicarFixados(["a", "b", "c"], ["c", "x"], new Set(["a", "b", "c"]))).toEqual(["c", "a", "b"]);
    expect(aplicarFixados(["a"], [])).toEqual(["a"]);
  });
});

describe("documento do índice", () => {
  const base = {
    id: "p1",
    nome: "Oggi Big Wheel 7.0",
    marca: "Oggi",
    codigo: "OGBW7",
    ean: "789",
    tags: ["mtb", "mtb"],
    categorias: [
      { id: "c2", nome: "Mountain bike" },
      { id: "c1", nome: "Bicicletas" },
    ],
    ficha: [{ nome: "Aro", valor: "29" }],
    sobConsulta: false,
  };
  it("junta o que o cliente digita: categorias, aro, tamanho, SKU, EAN, cores", () => {
    const d = documentoDoProduto({
      ...base,
      variacoes: [
        { sku: "OGBW7-17-PRE", ean: null, tamanho: "17", cor: "Preto", aro: null, disponivel: 0 },
        { sku: "OGBW7-19-PRE", ean: "790", tamanho: "19", cor: "Preto", aro: "", disponivel: 2 },
      ],
    });
    expect(d).toEqual({
      id: "p1",
      nome: "Oggi Big Wheel 7.0",
      marca: "Oggi",
      categorias: ["Mountain bike", "Bicicletas"],
      categoriaIds: ["c2", "c1"],
      codigo: "OGBW7",
      skus: ["OGBW7-17-PRE", "OGBW7-19-PRE"],
      eans: ["789", "790"],
      tags: ["mtb"],
      aros: ["29"],
      tamanhos: ["17", "19"],
      cores: ["Preto"],
      atributos: ["aro 29", "tamanho 17", "tamanho 19"],
      emEstoque: 1,
    });
  });

  it("esgotado fica atrás; sob consulta conta como disponível", () => {
    const v = [{ sku: "S", ean: null, tamanho: "", cor: "", aro: null, disponivel: 0 }];
    expect(documentoDoProduto({ ...base, variacoes: v }).emEstoque).toBe(0);
    expect(documentoDoProduto({ ...base, sobConsulta: true, variacoes: v }).emEstoque).toBe(1);
  });

  it("configuração: código e SKU sem erro de digitação; estoque desempata no fim", () => {
    expect(CONFIG_INDICE.typoTolerance.disableOnAttributes).toEqual(["codigo", "skus", "eans"]);
    expect(CONFIG_INDICE.rankingRules.at(-1)).toBe("emEstoque:desc");
    expect(RELEVANCIA).toHaveLength(CONFIG_INDICE.rankingRules.filter((r) => r !== "sort").length); // "sort" não vale sem ordenação
  });
});
