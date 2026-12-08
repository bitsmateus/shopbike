import { describe, expect, it } from "vitest";
import { comQuery, destinoValido, ehEnderecoClimba, lerCaminhoClimba, lerPaginaClimba, lerSitemap, normalizarCaminho, resolverEndereco, type Indices } from "./regras";

const idx = (p: Partial<Indices> = {}): Indices => ({
  produtoPorId: new Map(),
  produtoPorSlug: new Map(),
  categoriaPorId: new Map(),
  categoriaPorSlug: new Map(),
  marcaPorSlug: new Map(),
  paginas: new Set(),
  ...p,
});

describe("endereços da Climba", () => {
  it("lê produto, categoria em vários níveis, marca e busca", () => {
    expect(lerCaminhoClimba("/pedal-shimano-m520-clip/p/2366")).toEqual({ tipo: "produto", climbaId: 2366, slugs: ["pedal-shimano-m520-clip"] });
    expect(lerCaminhoClimba("/pecas/suspensao/c/673")).toEqual({ tipo: "categoria", climbaId: 673, slugs: ["pecas", "suspensao"] });
    expect(lerCaminhoClimba("/dia-dos-namorados/oggi-namorados/2024/c/1315")?.slugs).toEqual(["dia-dos-namorados", "oggi-namorados", "2024"]);
    expect(lerCaminhoClimba("/pecas/c/560/pagina-2/filtro/categoria_x")?.climbaId).toBe(560);
    expect(lerCaminhoClimba("/marcas/shimano-2/pagina-3")).toEqual({ tipo: "marca", slugs: ["shimano-2"] });
    expect(lerCaminhoClimba("/procura", new URLSearchParams("procura=pedal+clip"))).toMatchObject({ tipo: "busca", termo: "pedal clip" });
    expect(lerCaminhoClimba("/procura/capacete-giro")).toMatchObject({ tipo: "busca", termo: "capacete giro" });
    expect(lerCaminhoClimba("/t/1000-lumens")).toEqual({ tipo: "tag", slugs: ["1000-lumens"] });
    expect(resolverEndereco(lerCaminhoClimba("/t/1000-lumens")!, {}, idx())).toMatchObject({ destino: "/busca?q=1000%20lumens", status: 301 });
  });

  it("não confunde com os endereços da loja nova", () => {
    for (const c of ["/p/pedal-shimano", "/c/pecas", "/busca", "/quem-somos", "/", "/admin/catalogo", "/conta/trocas"]) {
      expect(ehEnderecoClimba(c)).toBe(false);
      expect(lerCaminhoClimba(c)).toBeNull();
    }
    expect(ehEnderecoClimba("/Pedal-Shimano/p/12")).toBe(true);
  });

  it("normaliza: sem domínio, query, barra final e com minúsculas", () => {
    expect(normalizarCaminho("https://www.shopbike.com.br/Pecas/c/560/?x=1#a")).toBe("/pecas/c/560");
    expect(normalizarCaminho("quem-somos/")).toBe("/quem-somos");
    expect(lerPaginaClimba("/pages/SEGURO")).toEqual({ tipo: "pagina", slugs: ["seguro"], emPages: true });
    expect(ehEnderecoClimba("/pages/SEGURO")).toBe(true);
    expect(resolverEndereco(lerCaminhoClimba("/pages/seguro")!, {}, idx({ paginas: new Set(["seguro"]) }))).toMatchObject({ destino: "/seguro", status: 301 });
  });

  it("lê o sitemap só do domínio da loja, sem repetir e sem a home", () => {
    const xml = `<urlset><url><loc>https://www.shopbike.com.br/</loc></url>
      <url><loc> https://www.shopbike.com.br/pecas/c/560 </loc></url><url><loc>https://www.shopbike.com.br/pecas/c/560/</loc></url>
      <url><loc>https://outro.com/x/p/1</loc></url><url><loc>lixo</loc></url><url><loc>https://shopbike.com.br/a/p/2</loc></url></urlset>`;
    expect(lerSitemap(xml)).toEqual(["/pecas/c/560", "/a/p/2"]);
  });

  it("produto: vínculo da exportação vence o slug; sem nada, busca provisória", () => {
    const i = idx({ produtoPorId: new Map([["u1", "pedal-m520"]]), produtoPorSlug: new Map([["pedal-shimano-m520-clip", "pedal-shimano-m520-clip"]]) });
    const e = lerCaminhoClimba("/pedal-shimano-m520-clip/p/2366")!;
    expect(resolverEndereco(e, { produtoId: "u1" }, i)).toMatchObject({ destino: "/p/pedal-m520", status: 301, como: "vinculo" });
    expect(resolverEndereco(e, {}, i)).toMatchObject({ destino: "/p/pedal-shimano-m520-clip", status: 301, como: "slug" });
    // vínculo para produto que saiu do ar: cai no slug, depois na busca
    expect(resolverEndereco(e, { produtoId: "sumiu" }, idx())).toMatchObject({ destino: "/busca?q=pedal%20shimano%20m520%20clip", status: 302, situacao: "provisorio" });
  });

  it("categoria: própria, depois a mãe (provisório), depois a home", () => {
    const e = lerCaminhoClimba("/pecas/suspensao/c/673")!;
    expect(resolverEndereco(e, {}, idx({ categoriaPorSlug: new Map([["suspensao", "suspensoes"]]) }))).toMatchObject({ destino: "/c/suspensoes", status: 301 });
    expect(resolverEndereco(e, {}, idx({ categoriaPorSlug: new Map([["pecas", "pecas"]]) }))).toMatchObject({ destino: "/c/pecas", status: 302, como: "categoria_mae" });
    expect(resolverEndereco(e, {}, idx())).toMatchObject({ destino: "/", status: 302 });
  });

  it("marca: página do editor, categoria, ou busca pelo nome; o sufixo -2 da Climba sai", () => {
    const e = lerCaminhoClimba("/marcas/shimano-2")!;
    expect(resolverEndereco(e, {}, idx({ marcaPorSlug: new Map([["shimano", "Shimano"]]) }))).toMatchObject({ destino: "/busca?q=Shimano", status: 301 });
    expect(resolverEndereco(e, {}, idx({ paginas: new Set(["shimano"]) }))).toMatchObject({ destino: "/shimano", status: 301 });
    expect(resolverEndereco(e, {}, idx())).toMatchObject({ destino: "/busca?q=shimano", status: 302 });
  });

  it("manual vence tudo; página institucional depende do editor", () => {
    const e = lerCaminhoClimba("/pecas/c/560")!;
    expect(resolverEndereco(e, { destinoManual: "/c/componentes" }, idx())).toMatchObject({ destino: "/c/componentes", status: 301, como: "manual" });
    const p = lerPaginaClimba("/quem-somos")!;
    expect(resolverEndereco(p, {}, idx({ paginas: new Set(["quem-somos"]) }))).toMatchObject({ situacao: "certo", destino: null });
    expect(resolverEndereco(p, {}, idx())).toMatchObject({ situacao: "faltando", status: 404 });
  });

  it("destino manual só interno", () => {
    expect(destinoValido(" /c/pecas ")).toBe("/c/pecas");
    for (const d of ["https://golpe.com", "//golpe.com", "c/pecas", "/a b", "/\\golpe.com"]) expect(destinoValido(d)).toBeNull();
  });

  it("leva utm e gclid, sem repetir o termo da busca antiga", () => {
    expect(comQuery("/p/x", new URLSearchParams("utm_source=google&gclid=1"))).toBe("/p/x?utm_source=google&gclid=1");
    expect(comQuery("/busca?q=pedal", new URLSearchParams("procura=pedal&utm_medium=cpc"))).toBe("/busca?q=pedal&utm_medium=cpc");
    expect(comQuery("/c/x", new URLSearchParams())).toBe("/c/x");
  });
});
