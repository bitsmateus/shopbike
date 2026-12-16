import { describe, expect, it } from "vitest";
import { nomeDeCategoria, rotuloGrupo, sugerirCategoria } from "./grupos-bruning";

const caminhos = [
  ["pecas"],
  ["pecas", "camara-de-ar"],
  ["acessorios", "outros-3"],
  ["pecas", "outros"],
  ["bicicletas", "mountain-bike"],
  ["scooter-autopropelido"],
  ["dia-dos-namorados", "oggi-namorados", "bomba"],
  ["acessorios", "bomba"],
];

describe("categorias pelos grupos da Bruning", () => {
  it("nome legível a partir do texto da Bruning", () => {
    expect(nomeDeCategoria("CÂMARA DE AR")).toBe("Câmara de ar");
    expect(nomeDeCategoria("SCOOTER ( AUTOPROPELIDO )")).toBe("Scooter (autopropelido)");
    expect(nomeDeCategoria("PNEU MTB")).toBe("Pneu MTB");
    expect(nomeDeCategoria("E-BIKE ASSISTIDAS")).toBe("E-bike assistidas");
    expect(rotuloGrupo("PEÇAS", "PNEU")).toBe("Peças › Pneu");
    expect(rotuloGrupo("PEÇAS", "")).toBe("Peças (grupo inteiro)");
  });

  it("sugere a categoria da loja antiga com o mesmo endereço, sob a mãe do mesmo grupo", () => {
    expect(sugerirCategoria("PEÇAS", "CÂMARA DE AR", caminhos)).toEqual({ nome: "Câmara de ar", slug: "camara-de-ar", pai: { nome: "Peças", slug: "pecas" } });
    // o mesmo subgrupo em grupos diferentes: fica no do grupo certo, com o sufixo da loja antiga
    expect(sugerirCategoria("ACESSÓRIOS", "OUTROS", caminhos)).toMatchObject({ slug: "outros-3", pai: { slug: "acessorios", nome: "Acessórios" } });
    expect(sugerirCategoria("PEÇAS", "OUTROS", caminhos)).toMatchObject({ slug: "outros", pai: { slug: "pecas" } });
    // prefere o caminho do próprio grupo a um de campanha
    expect(sugerirCategoria("ACESSÓRIOS", "BOMBA", caminhos)?.pai?.slug).toBe("acessorios");
  });

  it("grupo inteiro só quando a loja antiga tem a categoria de topo; sem par, nada", () => {
    expect(sugerirCategoria("SCOOTER ( AUTOPROPELIDO )", "", caminhos)).toEqual({ nome: "Scooter (autopropelido)", slug: "scooter-autopropelido", pai: null });
    expect(sugerirCategoria("PEÇAS", "PARARODA", caminhos)).toBeNull();
    expect(sugerirCategoria("", "PNEU", caminhos)).toBeNull();
  });

  it("mãe de outro grupo usa o nome com acento quando conhecido", () => {
    const nomes = new Map([["acessorios", "Acessórios"]]);
    expect(sugerirCategoria("LOJA", "BOMBA", [["acessorios", "bomba"]], nomes)?.pai).toEqual({ slug: "acessorios", nome: "Acessórios" });
  });
});
