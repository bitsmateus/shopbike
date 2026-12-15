import { describe, expect, it } from "vitest";
import { lerPaginaClimba } from "@/modules/climba";
import { incluirInstitucionais, institucionaisFaltando, lerSecoes, PAGINAS_INSTITUCIONAIS, partirTexto, situacaoInstitucionais } from "./institucionais";
import { lerLinkRodape, paginaPorSlug } from "./operacoes";
import { sitePadrao } from "./padrao";
import { siteSchema } from "./validacao";

/** As 22 páginas que a Climba tem hoje sem par na loja nova (sitemap de 08/12/2026, menos /quem-somos e a de testes). */
const CLIMBA = [
  "/como-comprar",
  "/contato",
  "/destaques",
  "/entenda-o-prazo",
  "/fale-conosco",
  "/forma-pagamento",
  "/lancamentos",
  "/localizacao",
  "/pages/condicoes-para-o-bom-uso-e-manutencao-de-sua-bicicleta",
  "/pages/desconto-a-vista",
  "/pages/dia-dos-namorados",
  "/pages/fale-com-especialista",
  "/pages/parcelamento-e-pagamento",
  "/pages/seguro",
  "/pages/shopbike-e-confiavel",
  "/politica-de-entrega",
  "/politica-de-privacidade",
  "/promocoes",
  "/regulamento-frete-gratis",
  "/regulamento-lista-de-presentes",
  "/termos-e-condicoes",
  "/troca-devolucao-garantia",
];

describe("páginas institucionais", () => {
  it("cobre os 22 endereços da Climba, um por página", () => {
    const slugs = PAGINAS_INSTITUCIONAIS.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(22);
    for (const c of CLIMBA) {
      const e = lerPaginaClimba(c);
      expect(e?.tipo, c).toBe("pagina");
      expect(slugs, c).toContain(`/${e!.slugs[0]}`);
    }
  });

  it("inclui só as que faltam, publicadas, e o site continua válido", () => {
    const base = sitePadrao();
    const { site, incluidas } = incluirInstitucionais(base);
    expect(incluidas).toHaveLength(22);
    expect(institucionaisFaltando(site)).toHaveLength(0);
    expect(siteSchema.safeParse(site).success).toBe(true);
    expect(paginaPorSlug(site, "politica-de-privacidade")?.status).toBe("publicada");
    expect(site.paginas["quem-somos"]).toEqual(base.paginas["quem-somos"]); // a que já existia fica como está
    expect(base.paginas["politica-de-privacidade"]).toBeUndefined(); // não muda o original
    // segunda vez não faz nada
    expect(incluirInstitucionais(site).incluidas).toEqual([]);
  });

  it("não sobrescreve página que já existe com o mesmo endereço", () => {
    const base = sitePadrao();
    base.paginas.minha = { ...base.paginas.inicial, nome: "Minha política", slug: "/politica-de-entrega", blocos: [] };
    const { site, incluidas } = incluirInstitucionais(base);
    expect(incluidas).not.toContain("/politica-de-entrega");
    expect(site.paginas.minha.nome).toBe("Minha política");
    expect(Object.values(site.paginas).filter((p) => p.slug === "/politica-de-entrega")).toHaveLength(1);
  });

  it("liga os links do rodapé que eram só texto e mantém os que já têm destino", () => {
    const base = sitePadrao();
    base.rodape.colunas[0].links = "Quem Somos | /sobre\nPolítica de Privacidade\nOutra coisa";
    const { site, linksLigados } = incluirInstitucionais(base);
    expect(site.rodape.colunas[0].links.split("\n")).toEqual(["Quem Somos | /sobre", "Política de Privacidade | /politica-de-privacidade", "Outra coisa"]);
    expect(linksLigados).toBeGreaterThan(0);
  });

  it("não promete parcelas acima de 12x nem boleto", () => {
    const { site } = incluirInstitucionais(sitePadrao());
    const texto = JSON.stringify(PAGINAS_INSTITUCIONAIS.map((d) => site.paginas[d.slug.slice(1)]));
    expect(texto).not.toMatch(/\b(1[3-9]|2\d)\s?(x|vezes)\b/i);
    expect(texto).not.toMatch(/boleto/i);
  });
});

describe("texto em blocos", () => {
  it("lê seções por ##", () => {
    expect(lerSecoes("Intro\n\n## Um\nA\n\n## Dois\nB")).toEqual([
      { titulo: "", corpo: "Intro" },
      { titulo: "Um", corpo: "A" },
      { titulo: "Dois", corpo: "B" },
    ]);
  });

  it("parte texto grande sem cortar parágrafo", () => {
    const p = "x".repeat(3000);
    const partes = partirTexto(`${p}\n\n${p}\n\n${p}`, 4800);
    expect(partes).toHaveLength(3);
    expect(partes.every((x) => x.length <= 4800)).toBe(true);
    expect(partirTexto("y".repeat(10), 4)).toEqual(["yyyy", "yyyy", "yy"]);
  });

  it("link do rodapé", () => {
    expect(lerLinkRodape("Como comprar | /como-comprar")).toEqual({ texto: "Como comprar", link: "/como-comprar" });
    expect(lerLinkRodape("Só texto")).toEqual({ texto: "Só texto", link: "" });
  });
});

describe("situação das páginas institucionais (tela Conteúdo)", () => {
  it("separa no ar, fora do ar, só no rascunho e faltando", () => {
    const publicado = sitePadrao();
    const { site: rascunho } = incluirInstitucionais(sitePadrao());
    // publicada e no ar
    const comoComprar = Object.entries(rascunho.paginas).find(([, p]) => p.slug === "/como-comprar")!;
    publicado.paginas[comoComprar[0]] = { ...comoComprar[1], status: "publicada" };
    // publicada, mas como rascunho (fora do ar)
    const contato = Object.entries(rascunho.paginas).find(([, p]) => p.slug === "/contato")!;
    publicado.paginas[contato[0]] = { ...contato[1], status: "rascunho" };
    // tirada do ar por data
    const destaques = Object.entries(rascunho.paginas).find(([, p]) => p.slug === "/destaques")!;
    publicado.paginas[destaques[0]] = { ...destaques[1], status: "publicada", tirarEm: "2026-01-01T00:00" };
    // some do rascunho
    const ultima = PAGINAS_INSTITUCIONAIS.at(-1)!.slug;
    const chaveUltima = Object.entries(rascunho.paginas).find(([, p]) => p.slug === ultima)![0];
    delete rascunho.paginas[chaveUltima];

    const r = situacaoInstitucionais(rascunho, publicado, new Date("2026-12-15T12:00:00"));
    const de = (slug: string) => r.find((x) => x.slug === slug)!;
    expect(r).toHaveLength(PAGINAS_INSTITUCIONAIS.length);
    expect(de("/como-comprar")).toMatchObject({ situacao: "no_ar", chave: comoComprar[0] });
    expect(de("/contato").situacao).toBe("fora_do_ar");
    expect(de("/destaques").situacao).toBe("fora_do_ar");
    expect(de(ultima)).toMatchObject({ situacao: "faltando", chave: null });
    expect(r.filter((x) => x.situacao === "so_rascunho").length).toBe(PAGINAS_INSTITUCIONAIS.length - 4);
  });
});
