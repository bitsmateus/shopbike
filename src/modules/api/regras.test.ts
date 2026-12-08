import { describe, expect, it } from "vitest";
import { slugCor } from "@/modules/loja/regras";
import { ConsultaPedido, FiltroProdutos, filtrarCards, freteParaIa, idDoLink, lerBearer, lerIdProduto, linhasDoFeed, precoParaIa, statusParaCliente, tipoParaIa, TokenEntrada, type ProdutoParaFeed } from "./regras";
import type { CardLoja } from "@/modules/loja/regras";

const card = (o: Partial<CardLoja> = {}): CardLoja => ({
  id: "1",
  slug: "bike-x",
  nome: "Bike X",
  marca: "Marca",
  tipo: "Mountain Bike",
  categoriaSlug: "mountain-bike",
  ehBike: true,
  arte: "mtb",
  preco: 300_000,
  precoDe: null,
  emPromocao: false,
  sobConsulta: false,
  selos: [],
  cores: [{ nome: "Azul", hex: "#00f" }],
  tamanhos: ["M", "17"],
  aros: ['29"'],
  capa: null,
  parcelas: { maxParcelas: 10, parcelaMinimaCentavos: 5_000 },
  descontoPix: 5,
  disponivel: 2,
  criadoEm: "2026-01-01T00:00:00Z",
  ...o,
});

describe("token", () => {
  it("lê só Bearer sb_live_ com tamanho certo", () => {
    const t = "sb_live_" + "a".repeat(43);
    expect(lerBearer(`Bearer ${t}`)).toBe(t);
    expect(lerBearer(`bearer ${t} `)).toBe(t);
    expect(lerBearer(t)).toBeNull();
    expect(lerBearer("Bearer sb_live_curto")).toBeNull();
    expect(lerBearer("Bearer outro_" + "a".repeat(43))).toBeNull();
    expect(lerBearer(null)).toBeNull();
  });

  it("entrada: nome, ao menos um acesso, limite 1–600", () => {
    expect(TokenEntrada.parse({ nome: "IA Bia", escopos: ["catalogo", "catalogo"], limitePorMinuto: "120" })).toEqual({ nome: "IA Bia", escopos: ["catalogo"], limitePorMinuto: 120 });
    expect(TokenEntrada.parse({ nome: "IA", escopos: ["pedidos"] }).limitePorMinuto).toBe(60);
    expect(TokenEntrada.safeParse({ nome: "IA", escopos: [] }).success).toBe(false);
    expect(TokenEntrada.safeParse({ nome: "IA", escopos: ["tudo"] }).success).toBe(false);
    expect(TokenEntrada.safeParse({ nome: "IA", escopos: ["catalogo"], limitePorMinuto: 601 }).success).toBe(false);
  });
});

describe("busca da IA", () => {
  it("filtro: preço em reais vira centavos; padrão só disponíveis, 10 itens", () => {
    expect(FiltroProdutos.parse({ q: " mtb ", max: "3500.5" })).toMatchObject({ q: "mtb", maxCentavos: 350_050, soDisponiveis: true, limite: 10 });
    expect(FiltroProdutos.parse({ disponivel: "0", limite: "3" })).toMatchObject({ soDisponiveis: false, limite: 3 });
    expect(FiltroProdutos.safeParse({ limite: "50" }).success).toBe(false);
    expect(FiltroProdutos.safeParse({ categoria: "Mountain Bike" }).success).toBe(false);
  });

  it("filtra preço, aro (29 casa com 29\"), tamanho e estoque", () => {
    const f = FiltroProdutos.parse({});
    const cs = [card(), card({ id: "2", preco: 500_000 }), card({ id: "3", disponivel: 0 }), card({ id: "4", aros: ["26"] }), card({ id: "5", sobConsulta: true })];
    expect(filtrarCards(cs, { ...f, maxCentavos: 400_000 }).map((c) => c.id)).toEqual(["1", "4"]);
    expect(filtrarCards(cs, { ...f, aro: "aro 29" }).map((c) => c.id)).toEqual(["1", "2", "5"]);
    expect(filtrarCards(cs, { ...f, tamanho: "m" }).map((c) => c.id)).toEqual(["1", "2", "4", "5"]);
    expect(filtrarCards(cs, { ...f, soDisponiveis: false, limite: 2 })).toHaveLength(2);
  });

  it("preço: Pix pelo desconto da loja e parcela pela regra do produto", () => {
    const p = precoParaIa(card());
    expect(p).toMatchObject({ centavos: 300_000, texto: "R$ 3.000,00", pix: { centavos: 285_000, texto: "R$ 2.850,00 no Pix" }, parcelas: { vezes: 10, valorCentavos: 30_000 } });
    expect(precoParaIa(card({ sobConsulta: true }))).toMatchObject({ centavos: null, texto: "Sob consulta", parcelas: null, pix: null });
    expect(precoParaIa(card({ descontoPix: 0 })).pix).toBeNull();
  });
});

describe("feed do catálogo", () => {
  const base: ProdutoParaFeed = {
    slug: "bike-x",
    nome: "Bike X",
    marca: "Oggi",
    precoCentavos: 300_000,
    precoDeCentavos: 350_000,
    emPromocao: true,
    descontoPix: 5,
    ehBike: true,
    seminova: false,
    trilha: [
      { nome: "Bicicletas", slug: "bicicletas" },
      { nome: "Mountain Bike", slug: "mountain-bike" },
    ],
    descricao: "Bike  de trilha\n leve",
    variacoes: [
      { sku: "A17", tamanho: "17", cor: "Azul Petróleo", aro: "29", disponivel: 2 },
      { sku: "A19", tamanho: "19", cor: "Azul Petróleo", aro: "29", disponivel: 0 },
      { sku: "P17", tamanho: "15.5", cor: "Preto", aro: "29", disponivel: 1 },
    ],
  };

  it("uma linha por cor com estoque, link na cor e nome com a cor", () => {
    const ls = linhasDoFeed(base, "https://loja.test", slugCor);
    expect(ls.map((l) => [l.produtoId, l.nome, l.permalink, l.estoque])).toEqual([
      ["bike-x~azul-petroleo", "Bike X Azul Petróleo", "https://loja.test/p/bike-x?cor=azul-petroleo", 2],
      ["bike-x~preto", "Bike X Preto", "https://loja.test/p/bike-x?cor=preto", 1],
    ]);
    expect(ls[0]).toMatchObject({
      tipo: "bike",
      precoCentavos: 300_000,
      precoDeCentavos: 350_000,
      precoPixCentavos: 285_000,
      quadros: ["17"],
      aros: ["29"],
      categorias: "Bicicletas > Mountain Bike",
      categoriaLink: "https://loja.test/c/mountain-bike",
      descricao: "Bike de trilha leve",
      variantes: [{ sku: "A17", attr: "Quadro: 17, Cor: Azul Petróleo, Aro: 29", qtd: 2 }],
    });
    expect(ls[1].quadros).toEqual(["15,5"]);
    expect(ls[0].busca).toContain("azul petroleo");
  });

  it("uma cor só: id e link sem cor; sem estoque: nada", () => {
    const uma = linhasDoFeed({ ...base, variacoes: [base.variacoes[0]] }, "https://l", slugCor);
    expect(uma).toEqual([expect.objectContaining({ produtoId: "bike-x", nome: "Bike X", permalink: "https://l/p/bike-x" })]);
    expect(linhasDoFeed({ ...base, variacoes: [base.variacoes[1]] }, "https://l", slugCor)).toEqual([]);
    expect(linhasDoFeed({ ...base, precoDeCentavos: 200_000, variacoes: [base.variacoes[0]] }, "https://l", slugCor)[0].precoDeCentavos).toBeNull();
  });

  it("tipo pela trilha e pelo nome", () => {
    const t = (trilha: string[], o: Partial<{ ehBike: boolean; seminova: boolean; nome: string }> = {}) => tipoParaIa({ trilha, ehBike: false, seminova: false, nome: "X", ...o });
    expect(t(["Bicicletas", "Mountain Bike"], { ehBike: true })).toBe("bike");
    expect(t(["Bicicletas", "E-Bikes"], { ehBike: true })).toBe("ebike");
    expect(t(["Bicicletas", "Urbana"], { ehBike: true, nome: "Bicicleta Elétrica Konnan" })).toBe("ebike");
    expect(t(["Bicicletas"], { ehBike: true, seminova: true })).toBe("seminova");
    expect(t(["Bicicleta Seminova"])).toBe("seminova");
    expect(t(["Peças", "Pneus"])).toBe("peca");
    expect(t(["Vestuário", "Luvas"])).toBe("vestuario");
    expect(t(["Acessórios", "Capacete"])).toBe("acessorio");
    expect(t([])).toBe("outro");
  });

  it("id do produto: slug, slug~cor e link da loja", () => {
    expect(lerIdProduto("bike-x~preto")).toEqual({ slug: "bike-x", cor: "preto" });
    expect(lerIdProduto("bike-x")).toEqual({ slug: "bike-x", cor: null });
    expect(lerIdProduto("../etc")).toBeNull();
    expect(idDoLink("https://www.shopbike.com.br/p/bike-x?cor=preto")).toBe("bike-x~preto");
    expect(idDoLink("https://www.shopbike.com.br/p/bike-x")).toBe("bike-x");
    expect(idDoLink("bike-x~preto")).toBe("bike-x~preto");
    expect(idDoLink("https://outro.site/qualquer")).toBeNull();
  });
});

describe("frete e pedido", () => {
  it("frete: valor em texto, grátis e retirada sem custo", () => {
    const r = freteParaIa(
      [
        { nome: "Retirada na loja", tipo: "retirada", valorCentavos: 0, prazoTexto: "Pronto em 1 dia útil" },
        { nome: "Transportadora", tipo: "tabela", valorCentavos: 6_737, prazoTexto: "3 dias úteis" },
        { nome: "Frete grátis", tipo: "tabela", valorCentavos: 0, prazoTexto: "5 dias úteis" },
      ],
      "88701000",
    );
    expect(r).toEqual({
      ok: true,
      cep: "88701-000",
      opcoes: [
        { tipo: "Retirada na loja", retirada: true, valorCentavos: 0, valor: "sem custo (retirada na loja)", prazo: "Pronto em 1 dia útil" },
        { tipo: "Transportadora", retirada: false, valorCentavos: 6_737, valor: "R$ 67,37", prazo: "3 dias úteis" },
        { tipo: "Frete grátis", retirada: false, valorCentavos: 0, valor: "grátis", prazo: "5 dias úteis" },
      ],
    });
    expect(freteParaIa([], "88701000").ok).toBe(false);
  });

  it("consulta: CPF com máscara vira dígitos; CNPJ aceito", () => {
    expect(ConsultaPedido.parse({ numero: "1234", cpf: "123.456.789-09" })).toEqual({ numero: 1234, cpf: "12345678909" });
    expect(ConsultaPedido.safeParse({ numero: 1, cpf: "12.345.678/0001-90" }).success).toBe(true);
    expect(ConsultaPedido.safeParse({ numero: 1, cpf: "123" }).success).toBe(false);
    expect(ConsultaPedido.safeParse({ numero: 0, cpf: "12345678909" }).success).toBe(false);
  });

  it("status em palavras de cliente: antifraude não aparece", () => {
    expect(statusParaCliente("em_analise", false)).toEqual({ codigo: "em_conferencia", texto: "Pagamento recebido, em conferência" });
    expect(statusParaCliente("bloqueado", false).codigo).toBe("nao_concluido");
    expect(statusParaCliente("enviado", true)).toEqual({ codigo: "pronto_para_retirar", texto: "Pronto para retirar na loja" });
    expect(statusParaCliente("autorizado", false).codigo).toBe("faturado");
  });
});
