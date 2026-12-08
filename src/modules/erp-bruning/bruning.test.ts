import { describe, expect, it } from "vitest";
import { centavos, lerItem, nomeDaGrade, planejar, quantidade, type ItemErp } from "./produtos";
import { dataHoraLoja, lerRespostaEnvio, lerVendas, montarVenda, proximaTentativa, type PedidoParaErp } from "./venda";

// os dois produtos do exemplo da documentação da Bruning
const EXEMPLO = [
  { id: 10, nome: "Produto Demostração", descricao_completa: "Descrição completa do produto", id_grupo: 1, grupo: "Alimentos", id_subgrupo: 5, subgrupo: "Alimenticios", id_marca: 10, ativo: 1, marca: "JCV", quantidade: 20, custo_total: 55, referencia: "T25", unidade: "UN", tamanho: "60", cor: "Verde", altura: 0, largura: 0, peso: 0, preco1: "124,80", preco2: 0, preco3: 0, preco4: 0, comprimento: 0, grade_agrupa: 1, id_grade_cor: 5 },
  { id: 20, nome: "Produto Demostração 2", descricao_completa: "Descrição completa do produto", id_grupo: 1, grupo: "Alimentos", id_subgrupo: 5, subgrupo: "Alimenticios", id_marca: 10, marca: "JCV", ativo: 1, quantidade: 10, custo_total: 5.5, referencia: "T25", unidade: "UN", tamanho: "58", cor: "Azul", altura: 0, largura: 0, peso: 0, preco1: "124,80", preco2: 0, preco3: 0, preco4: 0, comprimento: 0, grade_agrupa: 1, id_grade_cor: 10 },
];
const ler = (x: unknown) => {
  const r = lerItem(x);
  if (!r.ok) throw new Error(r.erro);
  return r.item;
};

describe("valores da Bruning", () => {
  it("preço em texto com vírgula, número ou milhar vira centavos; zero e lixo viram null", () => {
    expect(centavos("124,80")).toBe(12480);
    expect(centavos("1.234,56")).toBe(123456);
    expect(centavos("124.80")).toBe(12480);
    expect(centavos("1.234")).toBe(123400);
    expect(centavos(5.5)).toBe(550);
    expect(centavos(0.1 + 0.2)).toBe(30);
    expect(centavos(0)).toBeNull();
    expect(centavos("")).toBeNull();
    expect(centavos("abc")).toBeNull();
    expect(centavos(-3)).toBeNull();
    expect(centavos(null)).toBeNull();
  });

  it("estoque é inteiro e nunca negativo", () => {
    expect(quantidade(20)).toBe(20);
    expect(quantidade("3,7")).toBe(3);
    expect(quantidade(-2)).toBe(0);
    expect(quantidade("x")).toBe(0);
  });

  it("lê o exemplo da documentação: grade, preço, custo e medidas não informadas", () => {
    const [a, b] = EXEMPLO.map(ler);
    expect(a).toMatchObject({ id: "10", chave: "G1", nome: "Produto Demostração", descricao: "Descrição completa do produto", grupo: "Alimentos", subgrupo: "Alimenticios", marca: "JCV", ativo: true, quantidade: 20, custoCentavos: 5500, tamanho: "60", cor: "Verde", pesoGramas: null, alturaCm: null });
    expect(a.precos).toEqual([12480, null, null, null]);
    expect(b).toMatchObject({ id: "20", chave: "G1", custoCentavos: 550 });
  });

  it("sem grade, o produto é o próprio item; ativo 0 desliga; sem id é recusado", () => {
    expect(ler({ ...EXEMPLO[0], grade_agrupa: 0 }).chave).toBe("10");
    expect(ler({ ...EXEMPLO[0], grade_agrupa: "" }).chave).toBe("10");
    expect(ler({ ...EXEMPLO[0], ativo: 0 }).ativo).toBe(false);
    expect(ler({ ...EXEMPLO[0], ativo: "N" }).ativo).toBe(false);
    expect(ler({ ...EXEMPLO[0], peso: 1.25, altura: 12 })).toMatchObject({ pesoGramas: 1250, alturaCm: 12 });
    expect(lerItem({ nome: "sem id" })).toMatchObject({ ok: false });
    expect(lerItem("x")).toMatchObject({ ok: false });
  });

  it("nome da grade tira a cor e o tamanho do fim", () => {
    const i = (nome: string, cor: string, tamanho: string) => ({ ...ler(EXEMPLO[0]), nome, cor, tamanho });
    expect(nomeDaGrade([i("CAMISA ROUPA X AZUL M", "AZUL", "M"), i("CAMISA ROUPA X AZUL G", "AZUL", "G")])).toBe("CAMISA ROUPA X");
    expect(nomeDaGrade([i("BIKE ARO 29", "", "")])).toBe("BIKE ARO 29");
    // catálogo real: tamanho e referência no meio do nome
    expect(nomeDaGrade([i("SAPATILHA SPECIALIZED RECON 2.0 PRETO 39 EU (61524-1036)", "PRETO", "39 EU"), i("SAPATILHA SPECIALIZED RECON 2.0 PRETO 40 EU (61524-1040)", "PRETO", "40 EU")])).toBe("SAPATILHA SPECIALIZED RECON 2.0");
  });
});

describe("plano de sincronização", () => {
  const itens = EXEMPLO.map(ler);

  it("grade nova vira um produto com as duas variações", () => {
    const p = planejar(itens, { variacoes: [], produtos: [] }, { tabela: 1 });
    expect(p.novosProdutos).toHaveLength(1);
    expect(p.novosProdutos[0]).toMatchObject({ chave: "G1", precoCentavos: 12480 });
    expect(p.novosProdutos[0].itens.map((i) => i.id)).toEqual(["10", "20"]);
    expect(p.avisos).toEqual([]);
  });

  it("produto existente: muda estoque, ativo, custo e preço; desconta o vendido que a Bruning ainda não recebeu", () => {
    const atual = {
      produtos: [{ id: "p1", codigoErp: "G1", nome: "Bike", precoCentavos: 10000 }],
      variacoes: [
        { id: "v10", codigoErp: "10", produtoId: "p1", estoque: 5, reservado: 1, ativo: true, custoCentavos: 5500 },
        { id: "v20", codigoErp: "20", produtoId: "p1", estoque: 10, reservado: 0, ativo: true, custoCentavos: 550 },
      ],
    };
    const p = planejar(itens, atual, { tabela: 1, vendidoForaDoErp: new Map([["v10", 2]]) });
    expect(p.precos).toEqual([{ produtoId: "p1", precoCentavos: 12480, antes: 10000 }]);
    // v10: 20 na Bruning − 2 vendidos ainda não lançados = 18; v20 não mudou
    expect(p.variacoes).toEqual([{ id: "v10", produtoId: "p1", estoque: 18, ativo: true, custoCentavos: 5500, antes: { estoque: 5, ativo: true } }]);
    expect(p.novosProdutos).toEqual([]);
    expect(p.novasVariacoes).toEqual([]);
  });

  it("cor nova numa grade existente vira variação nova; estoque abaixo do reservado gera aviso", () => {
    const atual = { produtos: [{ id: "p1", codigoErp: "G1", nome: "Bike", precoCentavos: 12480 }], variacoes: [{ id: "v10", codigoErp: "10", produtoId: "p1", estoque: 30, reservado: 25, ativo: true, custoCentavos: 5500 }] };
    const p = planejar(itens, atual, { tabela: 1 });
    expect(p.novasVariacoes.map((x) => [x.produtoId, x.item.id])).toEqual([["p1", "20"]]);
    expect(p.variacoes[0]).toMatchObject({ id: "v10", estoque: 20 });
    expect(p.avisos.join(" ")).toContain("menor que o reservado");
  });

  it("preços diferentes na grade: vale o maior, com aviso; sem preço na tabela não mexe no preço", () => {
    const caro = [itens[0], { ...itens[1], precos: [15000, null, null, null] as ItemErp["precos"] }];
    const p = planejar(caro, { variacoes: [], produtos: [] }, { tabela: 1 });
    expect(p.novosProdutos[0].precoCentavos).toBe(15000);
    expect(p.avisos[0]).toContain("preços diferentes");
    const semPreco = planejar(itens, { produtos: [{ id: "p1", codigoErp: "G1", nome: "Bike", precoCentavos: 9900 }], variacoes: [] }, { tabela: 2 });
    expect(semPreco.precos).toEqual([]);
    expect(semPreco.avisos[0]).toContain("sem preço na tabela 2");
  });

  it("variação já ligada fica no produto dela mesmo que a grade mude na Bruning", () => {
    const mudou = [{ ...itens[0], chave: "G99" }];
    const atual = { produtos: [{ id: "p1", codigoErp: "G1", nome: "Bike", precoCentavos: 12480 }], variacoes: [{ id: "v10", codigoErp: "10", produtoId: "p1", estoque: 20, reservado: 0, ativo: true, custoCentavos: 5500 }] };
    const p = planejar(mudou, atual, { tabela: 1 });
    expect(p.novosProdutos).toEqual([]);
    expect(p.variacoes).toEqual([]);
  });
});

const PEDIDO: PedidoParaErp = {
  numero: 100123,
  pagoEm: new Date("2026-12-08T17:05:09Z"),
  contato: { nome: "Ana Souza", documento: "529.982.247-25", email: "ana@exemplo.com", whatsapp: "(48) 99999-1234" },
  entrega: { destinatario: "Ana Souza", cep: "88701-000", logradouro: "Rua Lauro Müller", numero: "100", complemento: "Ap 2", bairro: "Centro", cidade: "Tubarão", uf: "SC" },
  cobranca: null,
  freteNome: "Correios PAC",
  freteCentavos: 2000,
  subtotalCentavos: 250000,
  descontoCupomCentavos: 10000,
  descontoPagamentoCentavos: 12000,
  totalCentavos: 230000,
  cupomCodigo: "BEMVINDO",
  formaPagamento: "pix",
  parcelas: 1,
  itens: [
    { codigoErp: "10", nome: "Bike X", variacaoTexto: "Tamanho 17 · Preto", qtd: 1, precoUnitarioCentavos: 200000, unidade: "UN" },
    { codigoErp: "20", nome: "Capacete", variacaoTexto: "", qtd: 2, precoUnitarioCentavos: 25000, unidade: "UN" },
  ],
};

describe("venda para a Bruning", () => {
  it("monta no formato da documentação, com valores em texto e data no fuso da loja", () => {
    const r = montarVenda(PEDIDO, { idRepresentante: "7" });
    if (!r.ok) throw new Error(r.erro);
    expect(r.venda).toMatchObject({
      dt_venda: "2026-12-08",
      hr_venda: "14:05:09",
      id_representante: "7",
      qtdade_itens: "2",
      qtdade_unidades: "3",
      sub_total: "2500.00",
      total_liquido: "2300.00",
      tipo_desc_acresc_geral: "D",
      vlr_desc_acresc_geral: "220.00",
      id_venda_site: "100123",
      tipo_frete: "Correios PAC",
      forma_pagto_site: "Pix",
      qtdade_parcelas_site: "1",
      outros_valores: "20.00",
    });
    expect(r.venda.itens[0]).toEqual({ id_produto: "10", descricao_produto: "Bike X · Tamanho 17 · Preto", unidade_produto: "UN", qtdade: "1", vlr_unitario: "2000.00", vlr_total_item: "2000.00" });
    expect(r.venda.itens[1]).toMatchObject({ qtdade: "2", vlr_total_item: "500.00" });
    expect(r.venda.cliente[0]).toEqual({ descricao: "Ana Souza", fantasia: "Ana Souza", tipo: "F", cpf_cnpj: "52998224725", rg_num: "", endereco: "Rua Lauro Müller", cep: "88701000", bairro: "Centro", uf: "SC", cidade: "Tubarão", fone: "48999991234", complemento: "Ap 2", numero: "100" });
    expect(r.venda.obs).toBe("Pedido #100123 do site · cupom BEMVINDO · desconto à vista R$ 120.00");
    expect(r.venda).not.toHaveProperty("id_origem");
    // a conta fecha: subtotal − desconto + frete = total
    expect(Number(r.venda.sub_total) - Number(r.venda.vlr_desc_acresc_geral) + Number(r.venda.outros_valores)).toBeCloseTo(Number(r.venda.total_liquido));
  });

  it("CNPJ é pessoa jurídica; entrega em outro endereço vai na observação; cartão leva as parcelas", () => {
    const cobranca = { ...PEDIDO.entrega!, logradouro: "Av. Getúlio Vargas", numero: "1965", complemento: "" };
    const r = montarVenda({ ...PEDIDO, contato: { ...PEDIDO.contato, documento: "13.140.533/0001-10" }, cobranca, formaPagamento: "cartao", parcelas: 10, cupomCodigo: null, descontoPagamentoCentavos: 0, descontoCupomCentavos: 0, totalCentavos: 252000 }, { idRepresentante: "1", idOrigem: "3" });
    if (!r.ok) throw new Error(r.erro);
    expect(r.venda.cliente[0]).toMatchObject({ tipo: "J", cpf_cnpj: "13140533000110", endereco: "Av. Getúlio Vargas", numero: "1965" });
    expect(r.venda.obs).toContain("Entregar a Ana Souza: Rua Lauro Müller, 100 Ap 2, Centro, Tubarão/SC");
    expect(r.venda).toMatchObject({ forma_pagto_site: "Cartão de crédito", qtdade_parcelas_site: "10", vlr_desc_acresc_geral: "0.00", id_origem: "3" });
  });

  it("item sem código da Bruning não vai", () => {
    const r = montarVenda({ ...PEDIDO, itens: [{ ...PEDIDO.itens[0], codigoErp: null }] }, { idRepresentante: "1" });
    expect(r).toEqual({ ok: false, erro: "Item sem código da Bruning: Bike X. Ligue o produto à Bruning e reenvie." });
  });

  it("data e hora seguem o horário de Brasília", () => {
    expect(dataHoraLoja(new Date("2026-12-09T02:30:00Z"))).toEqual({ data: "2026-12-08", hora: "23:30:00" });
  });
});

describe("respostas da Bruning", () => {
  it("envio aceito e recusado", () => {
    expect(lerRespostaEnvio(200, JSON.stringify({ statusCode: 200, headers: { "Access-Control-Allow-Origin": "*" }, body: "Venda inserida com sucesso!" }))).toEqual({ ok: true, mensagem: "Venda inserida com sucesso!" });
    expect(lerRespostaEnvio(200, "Venda inserida com sucesso!")).toMatchObject({ ok: true });
    expect(lerRespostaEnvio(200, JSON.stringify({ statusCode: 400, body: "Token inválido" }))).toEqual({ ok: false, mensagem: "Token inválido" });
    expect(lerRespostaEnvio(200, JSON.stringify({ statusCode: 200, body: "Erro ao inserir venda" }))).toMatchObject({ ok: false });
    expect(lerRespostaEnvio(502, "Bad Gateway")).toMatchObject({ ok: false, mensagem: "Bad Gateway" });
    expect(lerRespostaEnvio(500, "")).toEqual({ ok: false, mensagem: "HTTP 500" });
  });

  it("consulta: lê o formato embrulhado em Venda_<id>", () => {
    const json = [{ Venda_180: { id_venda: 180, situacao: "EMITIDA", total_liquido: 180, itens: [] } }, { Venda_181: { id_venda: 181, situacao: "aberta", total_liquido: 99.9 } }];
    expect(lerVendas(json)).toEqual([
      { idVenda: "180", situacao: "EMITIDA", totalCentavos: 18000 },
      { idVenda: "181", situacao: "ABERTA", totalCentavos: 9990 },
    ]);
    expect(lerVendas({ id_venda: 5, situacao: "CANCELADA" })).toEqual([{ idVenda: "5", situacao: "CANCELADA", totalCentavos: null }]);
    expect(lerVendas([])).toEqual([]);
    expect(lerVendas("x")).toEqual([]);
  });

  it("espera entre tentativas cresce até 1 hora e para depois de 5", () => {
    const t0 = new Date("2026-12-08T12:00:00Z");
    expect(proximaTentativa(1, t0)?.toISOString()).toBe("2026-12-08T12:02:00.000Z");
    expect(proximaTentativa(4, t0)?.toISOString()).toBe("2026-12-08T12:16:00.000Z");
    expect(proximaTentativa(5, t0)).toBeNull();
  });
});

describe("plano: catálogo real da Bruning", () => {
  it("cod_barras vira EAN; vazio fica sem", () => {
    expect(ler({ ...EXEMPLO[0], cod_barras: "7891234567895" }).ean).toBe("7891234567895");
    expect(ler({ ...EXEMPLO[0], cod_barras: "" }).ean).toBeNull();
    expect(ler(EXEMPLO[0]).ean).toBeNull();
  });

  it("grade nova sem estoque em nenhuma cor não vira produto (só conta); com uma cor em estoque entra inteira", () => {
    const zerados = EXEMPLO.map((x) => ler({ ...x, quantidade: 0 }));
    const p = planejar(zerados, { variacoes: [], produtos: [] }, { tabela: 1 });
    expect(p.novosProdutos).toEqual([]);
    expect(p.semEstoque).toBe(1);
    expect(p.avisos).toEqual([]);
    expect(planejar(zerados, { variacoes: [], produtos: [] }, { tabela: 1, criarSemEstoque: true }).novosProdutos).toHaveLength(1);
    const umaCor = [zerados[0], ler(EXEMPLO[1])];
    const q = planejar(umaCor, { variacoes: [], produtos: [] }, { tabela: 1 });
    expect(q.novosProdutos[0].itens.map((i) => i.id)).toEqual(["10", "20"]);
    expect(q.semEstoque).toBe(0);
  });

  it("produto já ligado continua sendo atualizado mesmo com o estoque zerado", () => {
    const zerados = EXEMPLO.map((x) => ler({ ...x, quantidade: 0 }));
    const atual = { produtos: [{ id: "p1", codigoErp: "G1", nome: "Bike", precoCentavos: 12480 }], variacoes: [{ id: "v10", codigoErp: "10", produtoId: "p1", estoque: 4, reservado: 0, ativo: true, custoCentavos: 5500 }] };
    const p = planejar(zerados, atual, { tabela: 1 });
    expect(p.variacoes).toEqual([{ id: "v10", produtoId: "p1", estoque: 0, ativo: true, custoCentavos: 5500, antes: { estoque: 4, ativo: true } }]);
    expect(p.novasVariacoes.map((x) => x.item.id)).toEqual(["20"]);
    expect(p.semEstoque).toBe(0);
  });
});

describe("plano: grade existente com cor nova", () => {
  it("o preço do produto entra uma vez só, mesmo com variação ligada e variação nova na mesma grade", () => {
    const itens = EXEMPLO.map(ler).map((i) => ({ ...i, precos: [13000, null, null, null] as ItemErp["precos"] }));
    const atual = { produtos: [{ id: "p1", codigoErp: "G1", nome: "Bike", precoCentavos: 12480 }], variacoes: [{ id: "v10", codigoErp: "10", produtoId: "p1", estoque: 20, reservado: 0, ativo: true, custoCentavos: 5500 }] };
    const p = planejar(itens, atual, { tabela: 1 });
    expect(p.precos).toEqual([{ produtoId: "p1", precoCentavos: 13000, antes: 12480 }]);
    expect(p.novasVariacoes.map((x) => x.item.id)).toEqual(["20"]);
  });
});
