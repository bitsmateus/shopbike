import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { schema } from "@/db";
import { adicionarItem, confirmarPagamento, criarCarrinho, criarPedido } from "@/modules/pedidos/repositorio";
import { auditoriaDe, db } from "@/test/apoio";
import { bruningFalsa } from "@/test/bruning-falsa";
import { admin, ctx, entrada, estoqueDe, formaTabela, ipUnico, novoProduto } from "@/test/loja";
import { consultarSituacoes, consultarVendaTeste, enfileirarVendas, enviarVenda, enviarVendaTeste, enviarVendasPendentes, painelBruning, prepararVendaTeste, reprocessarVenda, sincronizarAgora, sincronizarProdutos, vendaErpDoPedido } from "./repositorio";
import { OBS_VENDA_TESTE, type DadosVendaTeste } from "./venda";

const TOKEN = `tok${Date.now()}segredo`;
const falsa = bruningFalsa(TOKEN);

// ids únicos por execução: o banco de teste guarda tudo entre uma execução e outra
const base = Number(String(Date.now()).slice(-7)) * 10;
const grade = `${base}`;
const item = (id: number, o: Record<string, unknown> = {}) => ({
  id,
  nome: `Camisa Ciclismo Pro ${grade} ${o.cor ?? "Azul"} ${o.tamanho ?? "M"}`,
  descricao_completa: "Camisa de ciclismo com tecido respirável",
  id_grupo: 3,
  grupo: "Vestuário",
  id_subgrupo: 7,
  subgrupo: "Camisas",
  id_marca: 4,
  marca: `Marca Teste ${grade}`,
  ativo: 1,
  quantidade: 8,
  custo_total: 90.5,
  referencia: "CMP-01",
  unidade: "UN",
  tamanho: "M",
  cor: "Azul",
  altura: 5,
  largura: 30,
  comprimento: 40,
  peso: 0.3,
  preco1: "199,90",
  preco2: 0,
  preco3: 0,
  preco4: 0,
  grade_agrupa: grade,
  id_grade_cor: 1,
  ...o,
});

beforeAll(async () => {
  await falsa.iniciar();
  process.env.BRUNING_TOKEN = TOKEN;
  process.env.BRUNING_URL_PRODUTOS = `${falsa.url}/v1/produtos`;
  process.env.BRUNING_URL_VENDAS = `${falsa.url}/v1/vendas`;
  process.env.BRUNING_ID_REPRESENTANTE = "12";
  delete process.env.BRUNING_ENVIAR_PEDIDOS;
});
afterAll(async () => {
  await falsa.parar();
  for (const k of ["BRUNING_TOKEN", "BRUNING_URL_PRODUTOS", "BRUNING_URL_VENDAS", "BRUNING_ID_REPRESENTANTE", "BRUNING_ENVIAR_PEDIDOS"]) delete process.env[k];
});

const variacoesDaGrade = () =>
  db()
    .select({ id: schema.variacao.id, codigoErp: schema.variacao.codigoErp, sku: schema.variacao.sku, estoque: schema.variacao.estoque, reservado: schema.variacao.reservado, ativo: schema.variacao.ativo, custo: schema.variacao.custoCentavos, cor: schema.variacao.cor, tamanho: schema.variacao.tamanho, produtoId: schema.variacao.produtoId })
    .from(schema.variacao)
    .where(inArray(schema.variacao.codigoErp, [String(base + 1), String(base + 2), String(base + 3)]));
const produtoDaGrade = async () => (await db().select().from(schema.produto).where(eq(schema.produto.codigoErp, `G${grade}`)))[0];
const ultimoLog = async (operacao: string) => (await db().select().from(schema.integracaoLog).where(eq(schema.integracaoLog.operacao, operacao)).orderBy(desc(schema.integracaoLog.criadoEm)).limit(1))[0];

async function pedidoPago(variacaoId: string, qtd = 1) {
  const u = await admin();
  const formaId = await formaTabela(u);
  const car = await criarCarrinho();
  const a = await adicionarItem(car, variacaoId, qtd);
  if (!a.ok) throw new Error(a.erro);
  const r = await criarPedido(car, await entrada(car, formaId), { ip: ipUnico() });
  if (!r.ok) throw new Error(r.erro);
  const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.numero, r.numero));
  expect(await confirmarPagamento(p.id, "Pix recebido", { tipo: "sistema" })).toEqual({ ok: true, status: "pago" });
  return p;
}

describe("produtos da Bruning", () => {
  it("grade nova vira produto em rascunho com as variações, marca e dados do ERP; tudo no log e no histórico", async () => {
    falsa.estado.produtos = [item(base + 1), item(base + 2, { cor: "Vermelha", quantidade: 3 }), { nome: "sem id" }];
    const r = await sincronizarProdutos();
    expect(r).toMatchObject({ ok: true, criados: 1, invalidos: 1 });
    const p = await produtoDaGrade();
    expect(p).toMatchObject({ nome: `Camisa Ciclismo Pro ${grade}`, status: "rascunho", precoCentavos: 19990, codigo: `BRUNING-G${grade}`, pesoGramas: 300, alturaCm: 5, descricao: "Camisa de ciclismo com tecido respirável" });
    expect(p.erpDados).toEqual({ grupo: "Vestuário", subgrupo: "Camisas", marca: `Marca Teste ${grade}`, referencia: "CMP-01", unidade: "UN" });
    const [m] = await db().select().from(schema.marca).where(eq(schema.marca.id, p.marcaId!));
    expect(m.nome).toBe(`Marca Teste ${grade}`);
    const vs = await variacoesDaGrade();
    expect(vs.map((v) => [v.codigoErp, v.sku, v.cor, v.estoque, v.custo]).sort()).toEqual([
      [String(base + 1), `BR-${base + 1}`, "Azul", 8, 9050],
      [String(base + 2), `BR-${base + 2}`, "Vermelha", 3, 9050],
    ]);
    const log = await ultimoLog("produtos");
    expect(log).toMatchObject({ resultado: "aviso", quem: "sistema" });
    expect(log.mensagem).toContain("1 produtos novos");
    expect(log.mensagem).toContain("1 itens ignorados");
    const hist = await db().select().from(schema.auditoria).where(sql`${schema.auditoria.detalhe}->>'produtoId' = ${p.id}`);
    expect(hist.map((h) => h.acao)).toContain("produto.criado_erp");
    // o token vai na URL para a Bruning, mas nunca para o log
    expect(falsa.estado.urls.at(-1)).toContain(`token=${TOKEN}`);
    expect(JSON.stringify(await db().select().from(schema.integracaoLog))).not.toContain(TOKEN);
  });

  it("a próxima leitura aplica estoque, ativo, custo, preço e cor nova sem mexer no que a equipe editou", async () => {
    const p = await produtoDaGrade();
    await db().update(schema.produto).set({ nome: "Camisa Pro (nome da equipe)", descricao: "Texto da equipe" }).where(eq(schema.produto.id, p.id));
    falsa.estado.produtos = [item(base + 1, { quantidade: 5, preco1: "219,90", custo_total: 95 }), item(base + 2, { cor: "Vermelha", ativo: 0, quantidade: 3 }), item(base + 3, { cor: "Preta", quantidade: 2, preco1: "219,90" })];
    const r = await sincronizarProdutos();
    expect(r).toMatchObject({ ok: true, atualizados: 2, precos: 1, criados: 0, novasVariacoes: 1 });
    const depois = await produtoDaGrade();
    expect(depois).toMatchObject({ nome: "Camisa Pro (nome da equipe)", descricao: "Texto da equipe", precoCentavos: 21990 });
    const vs = new Map((await variacoesDaGrade()).map((v) => [v.codigoErp, v]));
    expect(vs.get(String(base + 1))).toMatchObject({ estoque: 5, custo: 9500, ativo: true });
    expect(vs.get(String(base + 2))).toMatchObject({ ativo: false });
    expect(vs.get(String(base + 3))).toMatchObject({ cor: "Preta", estoque: 2, produtoId: p.id });
    const hist = await db().select().from(schema.auditoria).where(sql`${schema.auditoria.detalhe}->>'produtoId' = ${p.id}`);
    expect(hist.some((h) => h.acao === "produto.preco_erp" && h.descricao.includes("219,90"))).toBe(true);

    // de novo, sem mudança na Bruning: nada a fazer
    expect(await sincronizarProdutos()).toMatchObject({ ok: true, atualizados: 0, precos: 0, criados: 0, novasVariacoes: 0 });
  });

  it("venda paga que a Bruning ainda não recebeu continua descontada do estoque", async () => {
    const p = await produtoDaGrade();
    await db().update(schema.produto).set({ status: "ativo" }).where(eq(schema.produto.id, p.id));
    const v = (await variacoesDaGrade()).find((x) => x.codigoErp === String(base + 1))!;
    await pedidoPago(v.id, 2);
    expect(await estoqueDe(v.id)).toEqual({ estoque: 3, reservado: 0 });
    // a Bruning ainda diz 5: a loja mantém 3 (5 − 2 vendidos que não chegaram lá)
    expect(await sincronizarProdutos()).toMatchObject({ ok: true, atualizados: 0 });
    expect(await estoqueDe(v.id)).toEqual({ estoque: 3, reservado: 0 });
  });

  it("Bruning fora do ar ou token errado: erro no log, sem token, e a loja segue como estava", async () => {
    const antes = await variacoesDaGrade();
    process.env.BRUNING_TOKEN = "outro";
    const r1 = await sincronizarProdutos();
    expect(r1).toMatchObject({ ok: false });
    if (!r1.ok) expect(r1.erro).toContain("401");
    process.env.BRUNING_TOKEN = TOKEN;
    const url = process.env.BRUNING_URL_PRODUTOS!;
    process.env.BRUNING_URL_PRODUTOS = "http://127.0.0.1:9/v1/produtos";
    const r2 = await sincronizarProdutos();
    process.env.BRUNING_URL_PRODUTOS = url;
    expect(r2).toMatchObject({ ok: false });
    if (!r2.ok) expect(r2.erro).toContain("Sem conexão com a Bruning");
    expect((await ultimoLog("produtos")).resultado).toBe("erro");
    expect(await variacoesDaGrade()).toEqual(antes);
    const painel = await painelBruning();
    expect(painel.erros24h).toBeGreaterThanOrEqual(2);
    expect(painel.config).toMatchObject({ configurado: true, tabela: 1, enviarPedidos: false });
  });

  it("lê todas as páginas; grade nova sem estoque espera; cod_barras vira EAN", async () => {
    const antes = falsa.estado.urls.length;
    falsa.estado.produtos = [
      item(base + 1, { quantidade: 5, preco1: "219,90", custo_total: 95 }),
      item(base + 2, { cor: "Vermelha", ativo: 0, quantidade: 3 }),
      item(base + 3, { cor: "Preta", quantidade: 2, preco1: "219,90" }),
      item(base + 4, { nome: `Luva ${grade}`, grade_agrupa: `${grade}9`, quantidade: 0 }),
      item(base + 5, { nome: `Bomba ${grade} P`, tamanho: "P", grade_agrupa: `${grade}8`, quantidade: 0 }),
      item(base + 6, { nome: `Bomba ${grade} G`, tamanho: "G", grade_agrupa: `${grade}8`, quantidade: 4, cod_barras: "7890000000017" }),
    ];
    falsa.estado.porPagina = 2;
    try {
      expect(await sincronizarProdutos()).toMatchObject({ ok: true, lidos: 6, criados: 1, semEstoque: 1 });
    } finally {
      falsa.estado.porPagina = 5000;
    }
    const paginas = falsa.estado.urls
      .slice(antes)
      .filter((u) => u.startsWith("/v1/produtos"))
      .map((u) => new URL(u, "http://x").searchParams.get("pagina"));
    expect(paginas).toEqual(["1", "2", "3", "4"]);
    expect(await db().select().from(schema.produto).where(eq(schema.produto.codigoErp, `G${grade}9`))).toEqual([]);
    const bomba = await db().select({ codigoErp: schema.variacao.codigoErp, ean: schema.variacao.ean, estoque: schema.variacao.estoque }).from(schema.variacao).where(inArray(schema.variacao.codigoErp, [String(base + 4), String(base + 5), String(base + 6)]));
    expect(bomba.sort((a, b) => a.codigoErp!.localeCompare(b.codigoErp!))).toEqual([
      { codigoErp: String(base + 5), ean: null, estoque: 0 },
      { codigoErp: String(base + 6), ean: "7890000000017", estoque: 4 },
    ]);
    expect((await ultimoLog("produtos")).mensagem).toContain("1 grades sem estoque aguardando");
  });

  it("sincronizar pelo painel é auditado", async () => {
    const u = await admin();
    expect(await sincronizarAgora(u, ctx)).toMatchObject({ ok: true });
    expect(await auditoriaDe(u.id)).toContain("integracao.sincronizar");
    expect((await ultimoLog("produtos")).quem).toBe(u.nome);
  });
});

describe("vendas para a Bruning", () => {
  it("pedido pago vai para a Bruning uma vez só e vira Faturado quando a venda é finalizada lá", async () => {
    const v = (await variacoesDaGrade()).find((x) => x.codigoErp === String(base + 3))!;
    const p = await pedidoPago(v.id);
    await enfileirarVendas();
    expect(await vendaErpDoPedido(p.id)).toMatchObject({ situacao: "pendente" });

    // desligado no ambiente: a rotina não envia nada
    expect(await enviarVendasPendentes()).toEqual({ enviados: 0, erros: 0 });

    const postsAntes = falsa.estado.posts;
    expect(await enviarVenda(p.id)).toEqual({ ok: true, situacao: "enviado" });
    expect(falsa.estado.posts).toBe(postsAntes + 1);
    const recebida = falsa.estado.vendas.get(String(p.numero))!.corpo;
    expect(recebida).toMatchObject({ id_venda_site: String(p.numero), id_representante: "12", qtdade_itens: "1", qtdade_unidades: "1", forma_pagto_site: "PIX E DEPÓSITO BANCÁRIO", total_liquido: (p.totalCentavos / 100).toFixed(2) });
    expect((recebida.itens as { id_produto: string }[])[0].id_produto).toBe(String(base + 3));
    expect((recebida.cliente as { cpf_cnpj: string }[])[0].cpf_cnpj).toBe(p.contato.documento.replace(/\D/g, ""));
    expect(await enviarVenda(p.id)).toEqual({ ok: true, situacao: "enviado" });
    expect(falsa.estado.posts).toBe(postsAntes + 1);

    // enviada e ainda aberta: a Bruning só baixa ao finalizar, então ainda diz 2 e a loja continua descontando
    await sincronizarProdutos();
    expect(await estoqueDe(v.id)).toEqual({ estoque: 1, reservado: 0 });

    // ainda aberta: continua esperando
    await consultarSituacoes({ pedidoId: p.id });
    expect(await vendaErpDoPedido(p.id)).toMatchObject({ situacao: "enviado", idVenda: String(falsa.estado.vendas.get(String(p.numero))!.idVenda) });
    falsa.estado.vendas.get(String(p.numero))!.situacao = "EMITIDA";
    expect(await consultarSituacoes({ pedidoId: p.id })).toEqual({ consultados: 1, emitidas: 1 });
    expect(await vendaErpDoPedido(p.id)).toMatchObject({ situacao: "emitida" });
    // finalizada: o estoque da Bruning já conta a venda e a loja não desconta mais
    falsa.estado.produtos = falsa.estado.produtos.map((x) => (x.id === base + 3 ? { ...x, quantidade: 1 } : x));
    await sincronizarProdutos();
    expect(await estoqueDe(v.id)).toEqual({ estoque: 1, reservado: 0 });
    const [depois] = await db().select().from(schema.pedido).where(eq(schema.pedido.id, p.id));
    expect(depois.status).toBe("faturado");
    const hist = await db().select().from(schema.pedidoHistorico).where(eq(schema.pedidoHistorico.pedidoId, p.id));
    expect(hist.some((h) => h.para === "faturado" && h.quem === "Bruning")).toBe(true);
    // nenhum dado pessoal no log da integração
    const logs = await db().select().from(schema.integracaoLog).where(eq(schema.integracaoLog.pedidoId, p.id));
    expect(logs.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(logs)).not.toContain(p.contato.documento);
    expect(JSON.stringify(logs)).not.toContain("Ana Souza");
  });

  it("recusa da Bruning: erro com nova tentativa marcada; reenviar pelo painel funciona e é auditado", async () => {
    const u = await admin();
    const v = (await variacoesDaGrade()).find((x) => x.codigoErp === String(base + 1))!;
    await db().update(schema.variacao).set({ estoque: 5 }).where(eq(schema.variacao.id, v.id));
    const p = await pedidoPago(v.id);
    await enfileirarVendas();
    falsa.estado.recusar = 1;
    expect(await enviarVenda(p.id)).toMatchObject({ ok: false, erro: expect.stringContaining("produto 999 não encontrado") });
    const fila = await vendaErpDoPedido(p.id);
    expect(fila).toMatchObject({ situacao: "erro", tentativas: 1 });
    expect(fila!.proximaTentativa).not.toBeNull();
    expect((await painelBruning()).comErro.some((c) => c.pedidoId === p.id)).toBe(true);

    expect(await reprocessarVenda(p.id, u, ctx)).toEqual({ ok: true, situacao: "enviado" });
    expect(await auditoriaDe(u.id)).toContain("integracao.reenviar");
    expect(await reprocessarVenda(p.id, u, ctx)).toMatchObject({ ok: false });
  });

  it("venda que já chegou na Bruning (envio caiu no meio) não é mandada de novo", async () => {
    const v = (await variacoesDaGrade()).find((x) => x.codigoErp === String(base + 1))!;
    const p = await pedidoPago(v.id);
    await enfileirarVendas();
    falsa.estado.vendas.set(String(p.numero), { idVenda: 9001, situacao: "ABERTA", corpo: { id_venda_site: String(p.numero), total_liquido: "1" } });
    const posts = falsa.estado.posts;
    expect(await enviarVenda(p.id)).toEqual({ ok: true, situacao: "enviado" });
    expect(falsa.estado.posts).toBe(posts);
    expect(await vendaErpDoPedido(p.id)).toMatchObject({ situacao: "enviado", idVenda: "9001" });
    expect((await ultimoLog("venda")).mensagem).toContain("já estava na Bruning");
  });

  it("produto sem código da Bruning: erro que espera alguém ligar o produto (sem nova tentativa sozinha)", async () => {
    const u = await admin();
    const solto = await novoProduto(u);
    const p = await pedidoPago(solto.variacaoId);
    await enfileirarVendas();
    const r = await enviarVenda(p.id);
    expect(r).toMatchObject({ ok: false, erro: expect.stringContaining("Item sem código da Bruning") });
    expect(await vendaErpDoPedido(p.id)).toMatchObject({ situacao: "erro", proximaTentativa: null });
  });

  it("pedido que não foi pago não entra na fila", async () => {
    const v = (await variacoesDaGrade()).find((x) => x.codigoErp === String(base + 1))!;
    const u = await admin();
    const car = await criarCarrinho();
    await adicionarItem(car, v.id, 1);
    const r = await criarPedido(car, await entrada(car, await formaTabela(u)), { ip: ipUnico() });
    if (!r.ok) throw new Error(r.erro);
    const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.numero, r.numero));
    await enfileirarVendas();
    expect(await vendaErpDoPedido(p.id)).toBeNull();
  });
});

describe("venda de teste da Bruning", () => {
  const numero = 999000000 + (base % 999999);
  const dados = (o: Partial<DadosVendaTeste> = {}): DadosVendaTeste => ({
    numero,
    codigoErp: String(base + 1),
    qtd: 1,
    cliente: { nome: "CLIENTE TESTE INTEGRACAO", documento: "13140533000110", fone: "" },
    endereco: { cep: "88701000", logradouro: "Rua Teste", numero: "1", complemento: "", bairro: "Centro", cidade: "Tubarão", uf: "SC" },
    formaPagamento: "pix",
    ...o,
  });

  it("confere sem enviar, envia uma vez só, consulta e audita, sem dado do cliente no log", async () => {
    const u = await admin();
    expect(await prepararVendaTeste(dados({ codigoErp: "nao-existe" }))).toMatchObject({ ok: false, erro: expect.stringContaining("nao-existe") });
    expect(await consultarVendaTeste(numero)).toEqual({ ok: true, venda: null });

    const posts = falsa.estado.posts;
    const previa = await prepararVendaTeste(dados());
    if (!previa.ok) throw new Error(previa.erro);
    expect(previa.venda.obs.startsWith(OBS_VENDA_TESTE)).toBe(true);
    expect(falsa.estado.posts).toBe(posts);

    expect(await enviarVendaTeste(dados(), u, ctx)).toMatchObject({ ok: true });
    expect(falsa.estado.posts).toBe(posts + 1);
    const corpo = falsa.estado.vendas.get(String(numero))!.corpo;
    expect(corpo).toMatchObject({ id_venda_site: String(numero), id_representante: "12", forma_pagto_site: "PIX E DEPÓSITO BANCÁRIO", qtdade_itens: "1" });
    expect(String(corpo.obs)).toContain(`${OBS_VENDA_TESTE} · Venda de teste ${numero}`);

    // o mesmo número não vai de novo
    expect(await enviarVendaTeste(dados(), u, ctx)).toMatchObject({ ok: false, erro: expect.stringContaining("já está na Bruning") });
    expect(falsa.estado.posts).toBe(posts + 1);

    expect(await consultarVendaTeste(numero)).toMatchObject({ ok: true, venda: { situacao: expect.any(String) } });
    expect(await auditoriaDe(u.id)).toContain("integracao.venda_teste");
    const log = await ultimoLog("venda");
    expect(log.mensagem).toContain(`Venda de teste ${numero}`);
    expect(JSON.stringify(log)).not.toContain("13140533000110");
  });
});
