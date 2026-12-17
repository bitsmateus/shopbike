import { describe, expect, it } from "vitest";
import { centavos, lerItem, lerTabela, nomeDaGrade, planejar, precoDaTabela, quantidade, type ItemErp } from "./produtos";
import { dataHoraLoja, distribuirDesconto, montarVendaTeste, OBS_VENDA_TESTE, type DadosVendaTeste, lerRespostaEnvio, lerVendas, montarVenda, proximaTentativa, type PedidoParaErp } from "./venda";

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
  it("monta no formato combinado: desconto dentro dos itens, frete em outros_valores, entrega na obs", () => {
    const r = montarVenda(PEDIDO, { idRepresentante: "80" });
    if (!r.ok) throw new Error(r.erro);
    expect(r.venda).toMatchObject({
      dt_venda: "2026-12-08",
      hr_venda: "14:05:09",
      id_representante: "80",
      qtdade_itens: "2",
      qtdade_unidades: "3",
      sub_total: "2280.00",
      total_liquido: "2300.00",
      tipo_desc_acresc_geral: "D",
      id_venda_site: "100123",
      tipo_frete: "Correios PAC",
      forma_pagto_site: "PIX E DEPÓSITO BANCÁRIO",
      qtdade_parcelas_site: "1",
      outros_valores: 20,
    });
    expect(r.venda).not.toHaveProperty("vlr_desc_acresc_geral");
    expect(r.venda).not.toHaveProperty("id_origem");
    // 2.500,00 em itens, 2.280,00 pagos sem o frete: cada preço cai 8,8%
    expect(r.venda.itens[0]).toEqual({ id_produto: "10", descricao_produto: "Bike X · Tamanho 17 · Preto", unidade_produto: "UN", qtdade: "1", vlr_unitario: "1824.00", vlr_total_item: "1824.00" });
    expect(r.venda.itens[1]).toMatchObject({ qtdade: "2", vlr_unitario: "228.00", vlr_total_item: "456.00" });
    expect(r.venda.cliente[0]).toEqual({ descricao: "Ana Souza", fantasia: "Ana Souza", tipo: "F", cpf_cnpj: "52998224725", rg_num: "", endereco: "Rua Lauro Müller", cep: "88701000", bairro: "Centro", uf: "SC", cidade: "Tubarão", fone: "48999991234", complemento: "Ap 2", numero: "100" });
    expect(r.venda.obs).toBe(
      "Pedido #100123 do site · cupom BEMVINDO · desconto à vista R$ 120.00 · preços dos itens já com o desconto de R$ 220.00 · ENTREGA: Rua Lauro Müller, 100 Ap 2, Centro, Tubarão/SC, CEP 88701000",
    );
    // a conta fecha: soma dos itens = sub_total; sub_total + frete = total pago
    const soma = r.venda.itens.reduce((s, i) => s + Math.round(Number(i.vlr_total_item) * 100), 0);
    expect(soma).toBe(228000);
    expect(Math.round(Number(r.venda.total_liquido) * 100)).toBe(PEDIDO.totalCentavos);
  });

  it("CNPJ é pessoa jurídica; cartão leva o nome do JOB e as parcelas; quem recebe vai na entrega", () => {
    const cobranca = { ...PEDIDO.entrega!, logradouro: "Av. Getúlio Vargas", numero: "1965", complemento: "" };
    const entrega = { ...PEDIDO.entrega!, destinatario: "João Souza" };
    const r = montarVenda({ ...PEDIDO, contato: { ...PEDIDO.contato, documento: "13.140.533/0001-10" }, entrega, cobranca, formaPagamento: "cartao", parcelas: 10, cupomCodigo: null, descontoPagamentoCentavos: 0, descontoCupomCentavos: 0, totalCentavos: 252000 }, { idRepresentante: "80" });
    if (!r.ok) throw new Error(r.erro);
    expect(r.venda.cliente[0]).toMatchObject({ tipo: "J", cpf_cnpj: "13140533000110", endereco: "Av. Getúlio Vargas", numero: "1965" });
    expect(r.venda.obs).toBe("Pedido #100123 do site · ENTREGA: Rua Lauro Müller, 100 Ap 2, Centro, Tubarão/SC, CEP 88701000 (receber: João Souza)");
    expect(r.venda).toMatchObject({ forma_pagto_site: "CARTÃO DE CREDITO SITE", qtdade_parcelas_site: "10", sub_total: "2500.00", total_liquido: "2520.00" });
    expect(r.venda.itens[0]).toMatchObject({ vlr_unitario: "2000.00" });
  });

  it("forma do Pix vem da configuração", () => {
    const r = montarVenda(PEDIDO, { idRepresentante: "80", formas: { pix: "PIX (MERCADO PAGO) SITE", cartao: "X" } });
    expect(r.ok && r.venda.forma_pagto_site).toBe("PIX (MERCADO PAGO) SITE");
  });

  it("valores que não fecham não vão", () => {
    const r = montarVenda({ ...PEDIDO, totalCentavos: 900000 }, { idRepresentante: "80" });
    expect(r.ok).toBe(false);
  });

  it("item sem código da Bruning não vai", () => {
    const r = montarVenda({ ...PEDIDO, itens: [{ ...PEDIDO.itens[0], codigoErp: null }] }, { idRepresentante: "1" });
    expect(r).toEqual({ ok: false, erro: "Item sem código da Bruning: Bike X. Ligue o produto à Bruning e reenvie." });
  });

  it("data e hora seguem o horário de Brasília", () => {
    expect(dataHoraLoja(new Date("2026-12-09T02:30:00Z"))).toEqual({ data: "2026-12-08", hora: "23:30:00" });
  });
});

describe("desconto dentro dos itens", () => {
  const total = (ls: { qtd: number; precoUnitarioCentavos: number }[]) => ls.reduce((s, l) => s + l.qtd * l.precoUnitarioCentavos, 0);

  it("sem desconto, nada muda", () => {
    expect(distribuirDesconto([{ qtd: 2, precoUnitarioCentavos: 1000 }], 2000)).toEqual([{ indice: 0, qtd: 2, precoUnitarioCentavos: 1000 }]);
  });

  it("o centavo que sobra vai para o item de quantidade 1", () => {
    const ls = distribuirDesconto(
      [
        { qtd: 3, precoUnitarioCentavos: 3333 },
        { qtd: 1, precoUnitarioCentavos: 1001 },
      ],
      10000,
    )!;
    expect(total(ls)).toBe(10000);
    expect(ls).toHaveLength(2);
  });

  it("sem item de quantidade 1, divide uma linha em duas e a soma fecha no centavo", () => {
    const ls = distribuirDesconto([{ qtd: 3, precoUnitarioCentavos: 1000 }], 2999)!;
    expect(total(ls)).toBe(2999);
    expect(ls).toEqual([
      { indice: 0, qtd: 1, precoUnitarioCentavos: 999 },
      { indice: 0, qtd: 2, precoUnitarioCentavos: 1000 },
    ]);
  });

  it("fecha sempre, em muitos casos, sem passar do preço original nem ficar negativo", () => {
    let semente = 7;
    const aleatorio = (n: number) => ((semente = (semente * 1103515245 + 12345) % 2147483648), semente % n);
    for (let t = 0; t < 500; t++) {
      const itens = Array.from({ length: 1 + aleatorio(4) }, () => ({ qtd: 1 + aleatorio(5), precoUnitarioCentavos: 1 + aleatorio(300000) }));
      const soma = total(itens);
      const alvo = soma - aleatorio(Math.max(1, Math.floor(soma / 3)));
      const ls = distribuirDesconto(itens, alvo)!;
      expect(total(ls)).toBe(alvo);
      for (const l of ls) {
        expect(l.precoUnitarioCentavos).toBeGreaterThanOrEqual(0);
        expect(l.precoUnitarioCentavos).toBeLessThanOrEqual(itens[l.indice].precoUnitarioCentavos);
      }
      // cada item continua com a mesma quantidade total
      itens.forEach((i, k) => expect(ls.filter((l) => l.indice === k).reduce((s, l) => s + l.qtd, 0)).toBe(i.qtd));
    }
  });

  it("alvo maior que os itens ou negativo é recusado", () => {
    expect(distribuirDesconto([{ qtd: 1, precoUnitarioCentavos: 100 }], 101)).toBeNull();
    expect(distribuirDesconto([{ qtd: 1, precoUnitarioCentavos: 100 }], -1)).toBeNull();
  });
});

describe("tabela de preço", () => {
  it("2ou1: o preço 2 quando tiver, senão o 1", () => {
    expect(precoDaTabela([12480, 11000, null, null], "2ou1")).toBe(11000);
    expect(precoDaTabela([12480, null, null, null], "2ou1")).toBe(12480);
    expect(precoDaTabela([12480, 11000, null, null], 1)).toBe(12480);
    expect(lerTabela("2ou1")).toBe("2ou1");
    expect(lerTabela("3")).toBe(3);
    expect(lerTabela("")).toBe(1);
    expect(lerTabela("9")).toBe(1);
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

describe("venda de teste", () => {
  const dados: DadosVendaTeste = {
    numero: 999000001,
    codigoErp: "55",
    qtd: 2,
    cliente: { nome: "CLIENTE TESTE INTEGRACAO", documento: "13140533000110", fone: "48 3622-0000" },
    endereco: { cep: "88701000", logradouro: "Rua Teste", numero: "10", complemento: "", bairro: "Centro", cidade: "Tubarão", uf: "SC" },
    formaPagamento: "pix",
  };
  const item = { nome: "Câmara de ar 29", variacaoTexto: "", precoUnitarioCentavos: 2990, unidade: "UN" };

  it("sai igual a uma venda real, com a observação de teste na frente e sem frete", () => {
    const r = montarVendaTeste(dados, item, { idRepresentante: "80", agora: new Date("2026-12-18T13:00:00Z") });
    if (!r.ok) throw new Error(r.erro);
    expect(r.venda).toMatchObject({ id_venda_site: "999000001", id_representante: "80", sub_total: "59.80", total_liquido: "59.80", outros_valores: 0, forma_pagto_site: "PIX E DEPÓSITO BANCÁRIO", qtdade_parcelas_site: "1" });
    expect(r.venda.itens).toEqual([{ id_produto: "55", descricao_produto: "Câmara de ar 29", unidade_produto: "UN", qtdade: "2", vlr_unitario: "29.90", vlr_total_item: "59.80" }]);
    expect(r.venda.obs).toBe(`${OBS_VENDA_TESTE} · Venda de teste 999000001 · ENTREGA: Rua Teste, 10, Centro, Tubarão/SC, CEP 88701000`);
    expect(r.venda.cliente[0]).toMatchObject({ tipo: "J", cpf_cnpj: "13140533000110" });
  });

  it("número fora da faixa de teste ou produto sem preço não vão", () => {
    expect(montarVendaTeste({ ...dados, numero: 100123 }, item, { idRepresentante: "80", agora: new Date() }).ok).toBe(false);
    expect(montarVendaTeste(dados, { ...item, precoUnitarioCentavos: 0 }, { idRepresentante: "80", agora: new Date() }).ok).toBe(false);
  });
});
