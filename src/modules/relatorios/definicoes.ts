/*
 * Os relatórios do painel (ESPECIFICACAO §5.19): cada um sabe calcular colunas,
 * linhas e indicadores para um período. O executor aplica comparação com o
 * período anterior, ordenação e filtro de texto, iguais na tela e na exportação.
 */
import { dataBr, estoqueTotal, partes, SEM_GRUPO, valida, type Base, type ProdutoR, type VendaR } from "./dados";
import { noIntervalo, resolverPeriodo, type Intervalo, type Periodo } from "./periodo";

export type TipoValor = "texto" | "inteiro" | "reais" | "pct" | "classe" | "dias" | "decimal";
export type Coluna = { id: string; rotulo: string; tipo: TipoValor };
export type Linha = Record<string, string | number | null>;
export type Kpi = { rotulo: string; valor: number; tipo: TipoValor; anterior?: number; menorMelhor?: boolean };
export type Extra = { mes?: number; agrupar?: string };

type Calculo = { colunas: Coluna[]; linhas: Linha[]; kpis: Kpi[]; nota?: string };

export type Definicao = {
  slug: string;
  titulo: string;
  grupo: "Vendas" | "Curva ABC" | "Comportamento" | "Cadastros" | "Clientes" | "Logs";
  descricao: string;
  /** Relatório que não depende de período (foto de agora). */
  semPeriodo?: boolean;
  /** Coluna que identifica a linha (para comparar com o período anterior). */
  chave?: string;
  /** Coluna principal: vira o gráfico e a variação contra o período anterior. */
  principal?: string;
  /** Gráfico em colunas na ordem das linhas (séries no tempo). */
  serie?: boolean;
  ordem?: { coluna: string; desc: boolean };
  calcular: (b: Base, i: Intervalo, extra: Extra) => Calculo;
};

/* ---------- auxiliares ---------- */

/** Índices da base (produto por id, nome da categoria por slug), calculados uma vez por base. */
const indices = new WeakMap<Base, { produto: Record<string, ProdutoR>; categoria: Record<string, string> }>();
function ix(b: Base) {
  let i = indices.get(b);
  if (!i) {
    i = { produto: Object.fromEntries(b.produtos.map((p) => [p.id, p])), categoria: Object.fromEntries(b.categorias.map((c) => [c.slug, c.nome])) };
    indices.set(b, i);
  }
  return i;
}
/** Produtos à venda hoje (os relatórios de interesse não listam rascunho). */
const ativos = (b: Base) => b.produtos.filter((p) => p.ativo);
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const vendasNo = (b: Base, i: Intervalo) => b.vendas.filter((v) => noIntervalo(v.dia, i) && valida(v));
const pedidosNo = (b: Base, i: Intervalo) => b.vendas.filter((v) => noIntervalo(v.dia, i));
const soma = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
const div = (a: number, b: number) => (b ? a / b : 0);
const C = (id: string, rotulo: string, tipo: TipoValor = "texto"): Coluna => ({ id, rotulo, tipo });

function agrupar(vendas: VendaR[], chave: (v: VendaR) => string) {
  const m = new Map<string, { pedidos: number; vendas: number; novos: number; clientes: Set<string>; ultima: number; amostra: VendaR }>();
  for (const v of vendas) {
    const k = chave(v);
    const g = m.get(k) ?? { pedidos: 0, vendas: 0, novos: 0, clientes: new Set<string>(), ultima: 0, amostra: v };
    g.pedidos++;
    g.vendas += v.total;
    if (v.clienteNovo) g.novos++;
    g.clientes.add(v.cliente.id);
    g.ultima = Math.max(g.ultima, v.dia);
    m.set(k, g);
  }
  return m;
}

function agruparItens(vendas: VendaR[], chave: (it: VendaR["itens"][number]) => string) {
  const m = new Map<string, { qtd: number; vendas: number; pedidos: Set<string> }>();
  for (const v of vendas)
    for (const it of v.itens) {
      const k = chave(it);
      const g = m.get(k) ?? { qtd: 0, vendas: 0, pedidos: new Set<string>() };
      g.qtd += it.qtd;
      g.vendas += it.preco * it.qtd;
      g.pedidos.add(v.numero);
      m.set(k, g);
    }
  return m;
}

function kpisVenda(vs: VendaR[]): Kpi[] {
  const total = soma(vs, (v) => v.total);
  return [
    { rotulo: "Vendas", valor: total, tipo: "reais" },
    { rotulo: "Pedidos", valor: vs.length, tipo: "inteiro" },
    { rotulo: "Ticket médio", valor: Math.round(div(total, vs.length)), tipo: "reais" },
    { rotulo: "Clientes novos", valor: vs.filter((v) => v.clienteNovo).length, tipo: "inteiro" },
  ];
}

/** Tabela padrão "por X": pedidos, vendas, ticket e participação. */
function porDimensao(vs: VendaR[], rotulo: string, chave: (v: VendaR) => string, extras: Coluna[] = [], extra?: (k: string, g: ReturnType<typeof agrupar> extends Map<string, infer G> ? G : never) => Linha): Calculo {
  const m = agrupar(vs, chave);
  const total = soma(vs, (v) => v.total);
  const linhas = [...m].map(([k, g]) => ({ item: k, ...(extra ? extra(k, g) : {}), pedidos: g.pedidos, vendas: g.vendas, ticket: Math.round(div(g.vendas, g.pedidos)), part: div(g.vendas, total) * 100 }));
  return { colunas: [C("item", rotulo), ...extras, C("pedidos", "Pedidos", "inteiro"), C("vendas", "Vendas", "reais"), C("ticket", "Ticket médio", "reais"), C("part", "% do total", "pct")], linhas, kpis: kpisVenda(vs) };
}

function curvaAbc(b: Base, i: Intervalo, por: "qtd" | "vendas"): Calculo {
  const vs = vendasNo(b, i);
  const m = agruparItens(vs, (it) => it.produtoId);
  const { produto: PRODUTO, categoria: NOME_CATEGORIA } = ix(b);
  const linhas = [...m].map(([id, g]) => ({ item: PRODUTO[id]?.nome ?? id, categoria: NOME_CATEGORIA[PRODUTO[id]?.categoria] ?? "—", qtd: g.qtd, vendas: g.vendas })).sort((a, b) => b[por] - a[por]);
  const total = soma(linhas, (l) => l[por]);
  let acc = 0;
  const comClasse = linhas.map((l) => {
    acc += l[por];
    const ac = div(acc, total);
    // classe pela posição acumulada antes do item: o primeiro item é sempre A
    const antes = div(acc - l[por], total);
    return { ...l, part: div(l[por], total) * 100, acumulado: ac * 100, classe: antes < 0.8 ? "A" : antes < 0.95 ? "B" : "C" };
  });
  const cont = (c: string) => comClasse.filter((l) => l.classe === c).length;
  return {
    colunas: [C("item", "Produto"), C("categoria", "Categoria"), por === "qtd" ? C("qtd", "Quantidade", "inteiro") : C("vendas", "Vendas", "reais"), por === "qtd" ? C("vendas", "Vendas", "reais") : C("qtd", "Quantidade", "inteiro"), C("part", "% do total", "pct"), C("acumulado", "% acumulado", "pct"), C("classe", "Classe", "classe")],
    linhas: comClasse,
    kpis: [
      { rotulo: "Produtos vendidos", valor: comClasse.length, tipo: "inteiro" },
      { rotulo: "Classe A", valor: cont("A"), tipo: "inteiro" },
      { rotulo: "Classe B", valor: cont("B"), tipo: "inteiro" },
      { rotulo: "Classe C", valor: cont("C"), tipo: "inteiro" },
    ],
    nota: "Classe A: produtos que somam os primeiros 80% do total; B: até 95%; C: o restante.",
  };
}

/* ---------- catálogo de relatórios ---------- */

export const RELATORIOS: Definicao[] = [
  {
    slug: "vendas-por-periodo",
    titulo: "Vendas por período",
    grupo: "Vendas",
    descricao: "Vendas, pedidos e ticket por dia, semana ou mês, conforme o tamanho do período.",
    principal: "vendas",
    serie: true,
    calcular: (b, i) => {
      const vs = vendasNo(b, i);
      const n = i.ate - i.de + 1;
      const passo = n <= 45 ? "dia" : n <= 200 ? "semana" : "mes";
      const chave = (d: number) => {
        if (passo === "dia") return d;
        if (passo === "semana") return i.de + Math.floor((d - i.de) / 7) * 7;
        const p = partes(d);
        return p.ano * 100 + p.mes;
      };
      const rotulo = (k: number) => {
        if (passo === "dia") return dataBr(k).slice(0, 5);
        if (passo === "semana") return `${dataBr(k).slice(0, 5)} a ${dataBr(Math.min(k + 6, i.ate)).slice(0, 5)}`;
        return `${MESES[(k % 100) - 1].slice(0, 3)}/${String(Math.floor(k / 100)).slice(2)}`;
      };
      const chaves: number[] = [];
      for (let d = i.de; d <= i.ate; d++) if (!chaves.includes(chave(d))) chaves.push(chave(d));
      const linhas = chaves.map((k) => {
        const g = vs.filter((v) => chave(v.dia) === k);
        const t = soma(g, (v) => v.total);
        return { item: rotulo(k), _ordem: k, pedidos: g.length, vendas: t, ticket: Math.round(div(t, g.length)), novos: g.filter((v) => v.clienteNovo).length };
      });
      return { colunas: [C("item", passo === "dia" ? "Dia" : passo === "semana" ? "Semana" : "Mês"), C("pedidos", "Pedidos", "inteiro"), C("vendas", "Vendas", "reais"), C("ticket", "Ticket médio", "reais"), C("novos", "Clientes novos", "inteiro")], linhas, kpis: kpisVenda(vs) };
    },
    ordem: { coluna: "_ordem", desc: false },
  },
  {
    slug: "vendas-por-cliente",
    titulo: "Vendas por cliente",
    grupo: "Vendas",
    descricao: "Quem mais comprou no período, com cidade, grupo e última compra.",
    chave: "item",
    principal: "vendas",
    calcular: (b, i) => {
      const vs = vendasNo(b, i);
      const m = agrupar(vs, (v) => v.cliente.id);
      const total = soma(vs, (v) => v.total);
      const linhas = [...m].map(([, g]) => ({ item: g.amostra.cliente.nome, grupo: g.amostra.cliente.grupo, local: `${g.amostra.cliente.cidade}/${g.amostra.cliente.uf}`, pedidos: g.pedidos, vendas: g.vendas, ticket: Math.round(div(g.vendas, g.pedidos)), ultima: dataBr(g.ultima), part: div(g.vendas, total) * 100 }));
      const recompra = [...m.values()].filter((g) => g.pedidos > 1).length;
      return {
        colunas: [C("item", "Cliente"), C("grupo", "Grupo"), C("local", "Cidade"), C("pedidos", "Pedidos", "inteiro"), C("vendas", "Vendas", "reais"), C("ticket", "Ticket médio", "reais"), C("ultima", "Última compra"), C("part", "% do total", "pct")],
        linhas,
        kpis: [
          { rotulo: "Clientes que compraram", valor: m.size, tipo: "inteiro" },
          { rotulo: "Vendas", valor: total, tipo: "reais" },
          { rotulo: "Compraram mais de uma vez", valor: div(recompra, m.size) * 100, tipo: "pct" },
          { rotulo: "Clientes novos", valor: new Set(vs.filter((v) => v.clienteNovo).map((v) => v.cliente.id)).size, tipo: "inteiro" },
        ],
      };
    },
  },
  {
    slug: "vendas-por-estado",
    titulo: "Vendas por estado",
    grupo: "Vendas",
    descricao: "Para onde a loja vende: pedidos, vendas e participação de cada estado.",
    chave: "item",
    principal: "vendas",
    calcular: (b, i) => {
      const vs = vendasNo(b, i);
      const r = porDimensao(vs, "Estado", (v) => v.cliente.uf, [C("clientes", "Clientes", "inteiro")], (_, g) => ({ clientes: g.clientes.size }));
      const fora = soma(vs.filter((v) => v.cliente.uf !== "SC"), (v) => v.total);
      r.kpis = [r.kpis[0], r.kpis[1], { rotulo: "Estados atendidos", valor: new Set(vs.map((v) => v.cliente.uf)).size, tipo: "inteiro" }, { rotulo: "Vendas fora de SC", valor: div(fora, soma(vs, (v) => v.total)) * 100, tipo: "pct" }];
      return r;
    },
  },
  {
    slug: "vendas-por-cidade",
    titulo: "Vendas por cidade",
    grupo: "Vendas",
    descricao: "Cidades que mais compram, com estado e ticket médio.",
    chave: "item",
    principal: "vendas",
    calcular: (b, i) => {
      const vs = vendasNo(b, i);
      const r = porDimensao(vs, "Cidade", (v) => `${v.cliente.cidade}/${v.cliente.uf}`);
      const perto = soma(vs.filter((v) => ["Tubarão", "Capivari de Baixo", "Gravatal", "Laguna", "Braço do Norte", "Jaguaruna", "Imbituba"].includes(v.cliente.cidade)), (v) => v.total);
      r.kpis = [r.kpis[0], r.kpis[1], { rotulo: "Cidades atendidas", valor: new Set(vs.map((v) => v.cliente.cidade + v.cliente.uf)).size, tipo: "inteiro" }, { rotulo: "Vendas na região de Tubarão", valor: div(perto, soma(vs, (v) => v.total)) * 100, tipo: "pct" }];
      return r;
    },
  },
  {
    slug: "faturamento-por-origem",
    titulo: "Faturamento por origem do pedido",
    grupo: "Vendas",
    descricao: "De onde veio cada venda: Google, Meta Ads, acesso direto, link do vendedor ou IA no WhatsApp.",
    chave: "item",
    principal: "vendas",
    calcular: (b, i) => {
      const vs = vendasNo(b, i);
      const r = porDimensao(vs, "Origem", (v) => v.origem, [C("novos", "Clientes novos", "inteiro")], (_, g) => ({ novos: g.novos }));
      const pago = soma(vs.filter((v) => v.origem === "Google Ads" || v.origem === "Meta Ads"), (v) => v.total);
      r.kpis = [r.kpis[0], r.kpis[1], { rotulo: "Vindo de anúncios", valor: div(pago, soma(vs, (v) => v.total)) * 100, tipo: "pct" }, { rotulo: "Vindo da IA e dos vendedores", valor: div(soma(vs.filter((v) => v.canal !== "Site"), (v) => v.total), soma(vs, (v) => v.total)) * 100, tipo: "pct" }];
      return r;
    },
  },
  {
    slug: "taxa-de-conversao",
    titulo: "Taxa de conversão",
    grupo: "Vendas",
    descricao: "Visitas, carrinhos e pedidos por dispositivo, e quanto de cada etapa vira compra.",
    chave: "item",
    principal: "conversao",
    calcular: (b, i) => {
      const vs = vendasNo(b, i);
      const linhas = (["Celular", "Computador", "Tablet"] as const).map((d) => {
        const vis = soma(b.visitas.filter((x) => x.dispositivo === d && noIntervalo(x.dia, i)), (x) => x.visitas);
        const car = soma(b.visitas.filter((x) => x.dispositivo === d && noIntervalo(x.dia, i)), (x) => x.carrinhos);
        const ped = vs.filter((v) => v.dispositivo === d).length;
        return { item: d, visitas: vis, carrinhos: car, pedidos: ped, taxaCarrinho: div(car, vis) * 100, conversao: div(ped, vis) * 100 };
      });
      const vis = soma(linhas, (l) => l.visitas);
      const car = soma(linhas, (l) => l.carrinhos);
      return {
        colunas: [C("item", "Dispositivo"), C("visitas", "Visitas", "inteiro"), C("carrinhos", "Carrinhos", "inteiro"), C("pedidos", "Pedidos", "inteiro"), C("taxaCarrinho", "Visitas que viram carrinho", "pct"), C("conversao", "Conversão", "pct")],
        linhas,
        kpis: [
          { rotulo: "Visitas", valor: vis, tipo: "inteiro" },
          { rotulo: "Pedidos", valor: vs.length, tipo: "inteiro" },
          { rotulo: "Conversão", valor: div(vs.length, vis) * 100, tipo: "pct" },
          { rotulo: "Carrinhos abandonados", valor: car ? (1 - div(vs.length, car)) * 100 : 0, tipo: "pct", menorMelhor: true },
        ],
      };
    },
  },
  {
    slug: "desempenho-de-produtos",
    titulo: "Desempenho de produtos",
    grupo: "Vendas",
    descricao: "Visualizações, carrinhos, unidades vendidas e conversão de cada produto.",
    chave: "item",
    principal: "vendas",
    calcular: (b, i) => {
      const vs = vendasNo(b, i);
      const m = agruparItens(vs, (it) => it.produtoId);
      const linhas = ativos(b).map((p) => {
        const vz = b.visualizacoes.filter((x) => x.produtoId === p.id && noIntervalo(x.dia, i));
        const views = soma(vz, (x) => x.visualizacoes);
        const g = m.get(p.id);
        return { item: p.nome, marca: p.marca, visualizacoes: views, carrinhos: soma(vz, (x) => x.carrinhos), qtd: g?.qtd ?? 0, vendas: g?.vendas ?? 0, conversao: div(g?.pedidos.size ?? 0, views) * 100, estoque: estoqueTotal(p) };
      });
      return {
        colunas: [C("item", "Produto"), C("marca", "Marca"), C("visualizacoes", "Visualizações", "inteiro"), C("carrinhos", "Carrinhos", "inteiro"), C("qtd", "Unidades vendidas", "inteiro"), C("vendas", "Vendas", "reais"), C("conversao", "Conversão", "pct"), C("estoque", "Estoque hoje", "inteiro")],
        linhas,
        kpis: [
          { rotulo: "Visualizações", valor: soma(linhas, (l) => l.visualizacoes), tipo: "inteiro" },
          { rotulo: "Unidades vendidas", valor: soma(linhas, (l) => l.qtd), tipo: "inteiro" },
          { rotulo: "Vendas de produtos", valor: soma(linhas, (l) => l.vendas), tipo: "reais" },
          { rotulo: "Produtos sem venda", valor: linhas.filter((l) => l.qtd === 0).length, tipo: "inteiro", menorMelhor: true },
        ],
      };
    },
  },
  {
    slug: "relatorio-de-pedidos",
    titulo: "Relatório de pedidos",
    grupo: "Vendas",
    descricao: "Todos os pedidos do período por situação, inclusive cancelados, bloqueados e aguardando pagamento.",
    chave: "item",
    principal: "valor",
    calcular: (b, i) => {
      const ps = pedidosNo(b, i);
      const ordemStatus = ["Aguardando pagamento", "Em análise", "Pago", "Em separação", "Faturado", "Enviado", "Entregue", "Cancelado", "Bloqueado"];
      const linhas = ordemStatus
        .map((s) => {
          const g = ps.filter((p) => p.status === s);
          return { item: s, pedidos: g.length, valor: soma(g, (p) => p.total), part: div(g.length, ps.length) * 100 };
        })
        .filter((l) => l.pedidos > 0);
      const canc = ps.filter((p) => p.status === "Cancelado").length;
      return {
        colunas: [C("item", "Situação"), C("pedidos", "Pedidos", "inteiro"), C("valor", "Valor", "reais"), C("part", "% dos pedidos", "pct")],
        linhas,
        kpis: [
          { rotulo: "Pedidos feitos", valor: ps.length, tipo: "inteiro" },
          { rotulo: "Valor total", valor: soma(ps, (p) => p.total), tipo: "reais" },
          { rotulo: "Cancelados", valor: div(canc, ps.length) * 100, tipo: "pct", menorMelhor: true },
          { rotulo: "Bloqueados no antifraude", valor: ps.filter((p) => p.status === "Bloqueado").length, tipo: "inteiro", menorMelhor: true },
        ],
      };
    },
    ordem: { coluna: "_nenhuma", desc: false },
  },
  { slug: "curva-abc-quantidade", titulo: "Curva ABC por quantidade", grupo: "Curva ABC", descricao: "Produtos classificados pelas unidades vendidas.", chave: "item", principal: "qtd", calcular: (b, i) => curvaAbc(b, i, "qtd"), ordem: { coluna: "qtd", desc: true } },
  { slug: "curva-abc-valor", titulo: "Curva ABC por valor", grupo: "Curva ABC", descricao: "Produtos classificados pelo valor vendido.", chave: "item", principal: "vendas", calcular: (b, i) => curvaAbc(b, i, "vendas"), ordem: { coluna: "vendas", desc: true } },
  {
    slug: "top-produtos",
    titulo: "Top produtos",
    grupo: "Curva ABC",
    descricao: "Os 10 produtos que mais venderam em valor.",
    chave: "item",
    principal: "vendas",
    calcular: (b, i) => {
      const m = agruparItens(vendasNo(b, i), (it) => it.produtoId);
      const total = soma([...m.values()], (g) => g.vendas);
      const PRODUTO = ix(b).produto;
      const linhas = [...m]
        .map(([id, g]) => ({ item: PRODUTO[id]?.nome ?? id, marca: PRODUTO[id]?.marca ?? "—", qtd: g.qtd, vendas: g.vendas, pedidos: g.pedidos.size, part: div(g.vendas, total) * 100 }))
        .sort((a, b) => b.vendas - a.vendas)
        .slice(0, 10)
        .map((l, k) => ({ posicao: k + 1, ...l }));
      return {
        colunas: [C("posicao", "#", "inteiro"), C("item", "Produto"), C("marca", "Marca"), C("qtd", "Unidades", "inteiro"), C("pedidos", "Pedidos", "inteiro"), C("vendas", "Vendas", "reais"), C("part", "% do total", "pct")],
        linhas,
        kpis: [
          { rotulo: "Vendas do top 10", valor: soma(linhas, (l) => l.vendas), tipo: "reais" },
          { rotulo: "Participação do top 10", valor: soma(linhas, (l) => l.part), tipo: "pct" },
          { rotulo: "Unidades do top 10", valor: soma(linhas, (l) => l.qtd), tipo: "inteiro" },
          { rotulo: "1º lugar", valor: linhas[0]?.vendas ?? 0, tipo: "reais" },
        ],
      };
    },
    ordem: { coluna: "posicao", desc: false },
  },
  {
    slug: "categorias-mais-vendidas",
    titulo: "Categorias mais vendidas",
    grupo: "Curva ABC",
    descricao: "Vendas e unidades por categoria do catálogo.",
    chave: "item",
    principal: "vendas",
    calcular: (b, i) => {
      const m = agruparItens(vendasNo(b, i), (it) => ix(b).categoria[it.categoria] ?? (it.categoria || "Sem categoria"));
      const total = soma([...m.values()], (g) => g.vendas);
      const linhas = [...m].map(([k, g]) => ({ item: k, qtd: g.qtd, pedidos: g.pedidos.size, vendas: g.vendas, part: div(g.vendas, total) * 100 }));
      const top = [...linhas].sort((a, b) => b.vendas - a.vendas)[0];
      return {
        colunas: [C("item", "Categoria"), C("qtd", "Unidades", "inteiro"), C("pedidos", "Pedidos", "inteiro"), C("vendas", "Vendas", "reais"), C("part", "% do total", "pct")],
        linhas,
        kpis: [
          { rotulo: "Vendas de produtos", valor: total, tipo: "reais" },
          { rotulo: "Unidades", valor: soma(linhas, (l) => l.qtd), tipo: "inteiro" },
          { rotulo: "Categorias com venda", valor: linhas.length, tipo: "inteiro" },
          { rotulo: `Maior: ${top?.item ?? "—"}`, valor: top?.part ?? 0, tipo: "pct" },
        ],
      };
    },
  },
  {
    slug: "marcas-mais-vendidas",
    titulo: "Marcas mais vendidas",
    grupo: "Curva ABC",
    descricao: "Vendas e unidades por marca.",
    chave: "item",
    principal: "vendas",
    calcular: (b, i) => {
      const m = agruparItens(vendasNo(b, i), (it) => it.marca);
      const total = soma([...m.values()], (g) => g.vendas);
      const linhas = [...m].map(([k, g]) => ({ item: k, qtd: g.qtd, pedidos: g.pedidos.size, vendas: g.vendas, part: div(g.vendas, total) * 100 }));
      const top = [...linhas].sort((a, b) => b.vendas - a.vendas)[0];
      return {
        colunas: [C("item", "Marca"), C("qtd", "Unidades", "inteiro"), C("pedidos", "Pedidos", "inteiro"), C("vendas", "Vendas", "reais"), C("part", "% do total", "pct")],
        linhas,
        kpis: [
          { rotulo: "Vendas de produtos", valor: total, tipo: "reais" },
          { rotulo: "Unidades", valor: soma(linhas, (l) => l.qtd), tipo: "inteiro" },
          { rotulo: "Marcas com venda", valor: linhas.length, tipo: "inteiro" },
          { rotulo: `Maior: ${top?.item ?? "—"}`, valor: top?.part ?? 0, tipo: "pct" },
        ],
      };
    },
  },
  {
    slug: "analise-de-canal",
    titulo: "Análise de canal",
    grupo: "Comportamento",
    descricao: "Site, link do vendedor e IA no WhatsApp: vendas, ticket, clientes novos e cancelamentos.",
    chave: "item",
    principal: "vendas",
    calcular: (b, i) => {
      const vs = vendasNo(b, i);
      const ps = pedidosNo(b, i);
      const r = porDimensao(vs, "Canal", (v) => v.canal, [C("novos", "Clientes novos", "pct"), C("cancelados", "Cancelados", "pct")], (k, g) => {
        const todos = ps.filter((p) => p.canal === k);
        return { novos: div(g.novos, g.pedidos) * 100, cancelados: div(todos.filter((p) => p.status === "Cancelado" || p.status === "Bloqueado").length, todos.length) * 100 };
      });
      const porVendedor = agrupar(vs.filter((v) => v.vendedor), (v) => v.vendedor!);
      const melhor = [...porVendedor].sort((a, b) => b[1].vendas - a[1].vendas)[0];
      r.kpis = [r.kpis[0], r.kpis[1], { rotulo: "Fora do site (link e IA)", valor: div(soma(vs.filter((v) => v.canal !== "Site"), (v) => v.total), soma(vs, (v) => v.total)) * 100, tipo: "pct" }, { rotulo: `Vendedor destaque: ${melhor?.[0] ?? "—"}`, valor: melhor?.[1].vendas ?? 0, tipo: "reais" }];
      return r;
    },
  },
  {
    slug: "formas-de-pagamento",
    titulo: "Formas de pagamento",
    grupo: "Comportamento",
    descricao: "Pix, cartão à vista, parcelado e combinações: pedidos, valor e parcelas médias.",
    chave: "item",
    principal: "vendas",
    calcular: (b, i) => {
      const vs = vendasNo(b, i);
      const r = porDimensao(vs, "Forma", (v) => v.pagamento, [C("parcelas", "Parcelas médias", "decimal")], (k) => {
        const g = vs.filter((v) => v.pagamento === k);
        return { parcelas: Math.round(div(soma(g, (v) => v.parcelas), g.length) * 10) / 10 };
      });
      const cartao = vs.filter((v) => v.pagamento.startsWith("Cartão"));
      r.kpis = [
        r.kpis[0],
        { rotulo: "Pagos no Pix", valor: div(vs.filter((v) => v.pagamento === "Pix").length, vs.length) * 100, tipo: "pct" },
        { rotulo: "Parcelas médias no cartão", valor: Math.round(div(soma(cartao, (v) => v.parcelas), cartao.length) * 10) / 10, tipo: "decimal" },
        { rotulo: "Acima de 12x", valor: vs.filter((v) => v.parcelas > 12).length, tipo: "inteiro" },
      ];
      return r;
    },
  },
  {
    slug: "tipo-de-frete",
    titulo: "Tipo de frete",
    grupo: "Comportamento",
    descricao: "Serviço escolhido no checkout: pedidos, frete cobrado, frete médio e prazo.",
    chave: "item",
    principal: "pedidos",
    calcular: (b, i) => {
      const vs = vendasNo(b, i);
      const servicos = [...new Set(vs.map((v) => v.frete.servico))];
      const linhas = servicos.map((s) => {
        const g = vs.filter((v) => v.frete.servico === s);
        const cobrado = soma(g, (v) => (v.cupom === "FRETESUL" ? 0 : v.frete.valor));
        return { item: s, pedidos: g.length, part: div(g.length, vs.length) * 100, cobrado, medio: Math.round(div(cobrado, g.length)), prazo: Math.round(div(soma(g, (v) => v.frete.prazo), g.length) * 10) / 10 };
      });
      const gratis = vs.filter((v) => v.cupom === "FRETESUL" || v.frete.valor === 0).length;
      return {
        colunas: [C("item", "Serviço"), C("pedidos", "Pedidos", "inteiro"), C("part", "% dos pedidos", "pct"), C("cobrado", "Frete cobrado", "reais"), C("medio", "Frete médio", "reais"), C("prazo", "Prazo médio", "dias")],
        linhas,
        kpis: [
          { rotulo: "Pedidos", valor: vs.length, tipo: "inteiro" },
          { rotulo: "Frete cobrado", valor: soma(linhas, (l) => l.cobrado), tipo: "reais" },
          { rotulo: "Com frete grátis ou retirada", valor: div(gratis, vs.length) * 100, tipo: "pct" },
          { rotulo: "Retirada na loja", valor: vs.filter((v) => v.frete.servico === "Retirada na loja").length, tipo: "inteiro" },
        ],
      };
    },
  },
  {
    slug: "cupons",
    titulo: "Cupons",
    grupo: "Comportamento",
    descricao: "Uso de cada cupom: pedidos, desconto concedido e vendas que ele trouxe.",
    chave: "item",
    principal: "usos",
    calcular: (b, i) => {
      const vs = vendasNo(b, i);
      const com = vs.filter((v) => v.cupom);
      const m = agrupar(com, (v) => v.cupom!);
      const linhas = [...m].map(([k, g]) => {
        const desc = soma(com.filter((v) => v.cupom === k), (v) => v.desconto);
        return { item: k, usos: g.pedidos, desconto: desc, vendas: g.vendas, ticket: Math.round(div(g.vendas, g.pedidos)), novos: div(g.novos, g.pedidos) * 100 };
      });
      return {
        colunas: [C("item", "Cupom"), C("usos", "Usos", "inteiro"), C("desconto", "Desconto concedido", "reais"), C("vendas", "Vendas com o cupom", "reais"), C("ticket", "Ticket médio", "reais"), C("novos", "Clientes novos", "pct")],
        linhas,
        kpis: [
          { rotulo: "Pedidos com cupom", valor: div(com.length, vs.length) * 100, tipo: "pct" },
          { rotulo: "Usos", valor: com.length, tipo: "inteiro" },
          { rotulo: "Desconto concedido", valor: soma(linhas, (l) => l.desconto), tipo: "reais", menorMelhor: true },
          { rotulo: "Vendas com cupom", valor: soma(linhas, (l) => l.vendas), tipo: "reais" },
        ],
        nota: "FRETESUL é o frete grátis automático do Sul: o desconto é o valor do frete que deixou de ser cobrado.",
      };
    },
  },
  {
    slug: "tentativa-sem-estoque",
    titulo: "Tentativa de compra sem estoque",
    grupo: "Comportamento",
    descricao: "Variações esgotadas que clientes tentaram comprar, e quantos pediram aviso de chegada.",
    chave: "chave",
    principal: "tentativas",
    calcular: (b, i) => {
      const ev = b.semEstoque.filter((x) => noIntervalo(x.dia, i));
      const m = new Map<string, { produtoId: string; variacao: string; sku: string; tentativas: number; aviseMe: number }>();
      for (const e of ev) {
        const g = m.get(e.sku) ?? { produtoId: e.produtoId, variacao: e.variacao, sku: e.sku, tentativas: 0, aviseMe: 0 };
        g.tentativas += e.tentativas;
        g.aviseMe += e.aviseMe;
        m.set(e.sku, g);
      }
      const PRODUTO = ix(b).produto;
      const linhas = [...m.values()].map((g) => ({ chave: g.sku, item: PRODUTO[g.produtoId]?.nome ?? g.produtoId, variacao: g.variacao, sku: g.sku, tentativas: g.tentativas, aviseMe: g.aviseMe, valor: g.tentativas * (PRODUTO[g.produtoId]?.preco ?? 0) }));
      return {
        colunas: [C("item", "Produto"), C("variacao", "Variação"), C("sku", "SKU"), C("tentativas", "Tentativas", "inteiro"), C("aviseMe", "Pediram aviso", "inteiro"), C("valor", "Valor das tentativas", "reais")],
        linhas,
        kpis: [
          { rotulo: "Tentativas", valor: soma(linhas, (l) => l.tentativas), tipo: "inteiro", menorMelhor: true },
          { rotulo: "Variações esgotadas procuradas", valor: linhas.length, tipo: "inteiro", menorMelhor: true },
          { rotulo: "Pediram aviso de chegada", valor: soma(linhas, (l) => l.aviseMe), tipo: "inteiro" },
          { rotulo: "Valor das tentativas", valor: soma(linhas, (l) => l.valor), tipo: "reais", menorMelhor: true },
        ],
        nota: "Use para priorizar a reposição com a Bruning: quem pediu aviso recebe WhatsApp quando o estoque voltar.",
      };
    },
  },
  {
    slug: "relatorio-de-frete",
    titulo: "Relatório de frete",
    grupo: "Comportamento",
    descricao: "Frete por região do Brasil: quanto foi cobrado, quanto saiu grátis e o prazo médio.",
    chave: "item",
    principal: "cobrado",
    calcular: (b, i) => {
      const vs = vendasNo(b, i);
      const regioes = [...new Set(vs.map((v) => v.cliente.regiao))];
      const linhas = regioes.map((r) => {
        const g = vs.filter((v) => v.cliente.regiao === r);
        const cobrado = soma(g, (v) => (v.cupom === "FRETESUL" ? 0 : v.frete.valor));
        const gratis = g.filter((v) => v.cupom === "FRETESUL").length;
        return { item: r, pedidos: g.length, cobrado, medio: Math.round(div(cobrado, g.length)), gratis, subsidio: soma(g.filter((v) => v.cupom === "FRETESUL"), (v) => v.desconto), prazo: Math.round(div(soma(g, (v) => v.frete.prazo), g.length) * 10) / 10 };
      });
      return {
        colunas: [C("item", "Região"), C("pedidos", "Pedidos", "inteiro"), C("cobrado", "Frete cobrado", "reais"), C("medio", "Frete médio", "reais"), C("gratis", "Com frete grátis", "inteiro"), C("subsidio", "Frete pago pela loja", "reais"), C("prazo", "Prazo médio", "dias")],
        linhas,
        kpis: [
          { rotulo: "Frete cobrado", valor: soma(linhas, (l) => l.cobrado), tipo: "reais" },
          { rotulo: "Frete pago pela loja", valor: soma(linhas, (l) => l.subsidio), tipo: "reais", menorMelhor: true },
          { rotulo: "Frete médio", valor: Math.round(div(soma(linhas, (l) => l.cobrado), vs.length)), tipo: "reais", menorMelhor: true },
          { rotulo: "Prazo médio", valor: Math.round(div(soma(vs, (v) => v.frete.prazo), vs.length) * 10) / 10, tipo: "dias", menorMelhor: true },
        ],
      };
    },
  },
  {
    slug: "interesse-em-produtos",
    titulo: "Interesse em produtos",
    grupo: "Comportamento",
    descricao: "Produtos mais vistos, adicionados ao carrinho e favoritados, comparados com o que vendeu.",
    chave: "item",
    principal: "visualizacoes",
    calcular: (b, i) => {
      const m = agruparItens(vendasNo(b, i), (it) => it.produtoId);
      const linhas = ativos(b).map((p) => {
        const vz = b.visualizacoes.filter((x) => x.produtoId === p.id && noIntervalo(x.dia, i));
        const views = soma(vz, (x) => x.visualizacoes);
        const car = soma(vz, (x) => x.carrinhos);
        return { item: p.nome, visualizacoes: views, carrinhos: car, favoritos: soma(vz, (x) => x.favoritos), vendidos: m.get(p.id)?.qtd ?? 0, taxaCarrinho: div(car, views) * 100 };
      });
      const top = [...linhas].sort((a, b) => b.visualizacoes - a.visualizacoes)[0];
      return {
        colunas: [C("item", "Produto"), C("visualizacoes", "Visualizações", "inteiro"), C("carrinhos", "Carrinhos", "inteiro"), C("favoritos", "Favoritos", "inteiro"), C("vendidos", "Unidades vendidas", "inteiro"), C("taxaCarrinho", "Visitas que viram carrinho", "pct")],
        linhas,
        kpis: [
          { rotulo: "Visualizações", valor: soma(linhas, (l) => l.visualizacoes), tipo: "inteiro" },
          { rotulo: "Adições ao carrinho", valor: soma(linhas, (l) => l.carrinhos), tipo: "inteiro" },
          { rotulo: "Favoritos", valor: soma(linhas, (l) => l.favoritos), tipo: "inteiro" },
          { rotulo: `Mais visto: ${top?.item ?? "—"}`, valor: top?.visualizacoes ?? 0, tipo: "inteiro" },
        ],
      };
    },
  },
  {
    slug: "trocas-por-produto",
    titulo: "Trocas por produto",
    grupo: "Comportamento",
    descricao: "Trocas e devoluções abertas no período, taxa sobre o que foi vendido e o motivo mais comum.",
    chave: "item",
    principal: "trocas",
    calcular: (b, i) => {
      const ts = b.trocas.filter((t) => noIntervalo(t.dia, i));
      const vendidos = agruparItens(vendasNo(b, i), (it) => it.produtoId);
      const ids = [...new Set(ts.map((t) => t.produtoId))];
      const PRODUTO = ix(b).produto;
      const linhas = ids.map((id) => {
        const g = ts.filter((t) => t.produtoId === id);
        const motivos = new Map<string, number>();
        g.forEach((t) => motivos.set(t.motivo, (motivos.get(t.motivo) ?? 0) + 1));
        const qtdVendida = vendidos.get(id)?.qtd ?? 0;
        return { item: PRODUTO[id]?.nome ?? id, vendidos: qtdVendida, trocas: g.filter((t) => t.tipo === "Troca").length, devolucoes: g.filter((t) => t.tipo === "Devolução").length, taxa: div(g.length, qtdVendida) * 100, motivo: [...motivos].sort((a, b) => b[1] - a[1])[0][0] };
      });
      const motivos = new Map<string, number>();
      ts.forEach((t) => motivos.set(t.motivo, (motivos.get(t.motivo) ?? 0) + 1));
      const principal = [...motivos].sort((a, b) => b[1] - a[1])[0];
      return {
        colunas: [C("item", "Produto"), C("vendidos", "Vendidos no período", "inteiro"), C("trocas", "Trocas", "inteiro"), C("devolucoes", "Devoluções", "inteiro"), C("taxa", "Taxa", "pct"), C("motivo", "Motivo mais comum")],
        linhas,
        kpis: [
          { rotulo: "Solicitações", valor: ts.length, tipo: "inteiro", menorMelhor: true },
          { rotulo: "Devoluções (estorno)", valor: ts.filter((t) => t.tipo === "Devolução").length, tipo: "inteiro", menorMelhor: true },
          { rotulo: "Valor envolvido", valor: soma(ts, (t) => t.valor), tipo: "reais", menorMelhor: true },
          { rotulo: `Motivo nº 1: ${principal?.[0] ?? "—"}`, valor: principal?.[1] ?? 0, tipo: "inteiro" },
        ],
      };
    },
  },
  {
    slug: "listas-de-favoritos",
    titulo: "Listas de favoritos",
    grupo: "Comportamento",
    descricao: "Produtos que mais entraram em listas de favoritos, com preço e estoque de hoje.",
    chave: "item",
    principal: "favoritos",
    calcular: (b, i) => {
      const m = agruparItens(vendasNo(b, i), (it) => it.produtoId);
      const linhas = ativos(b).map((p) => ({ item: p.nome, favoritos: soma(b.visualizacoes.filter((x) => x.produtoId === p.id && noIntervalo(x.dia, i)), (x) => x.favoritos), vendidos: m.get(p.id)?.qtd ?? 0, preco: p.preco, emPromocao: p.precoDe && p.precoDe > p.preco ? "Sim" : "Não", estoque: estoqueTotal(p) }));
      const semEstoque = linhas.filter((l) => l.estoque === 0);
      return {
        colunas: [C("item", "Produto"), C("favoritos", "Favoritado", "inteiro"), C("vendidos", "Unidades vendidas", "inteiro"), C("preco", "Preço hoje", "reais"), C("emPromocao", "Em promoção"), C("estoque", "Estoque hoje", "inteiro")],
        linhas,
        kpis: [
          { rotulo: "Favoritos", valor: soma(linhas, (l) => l.favoritos), tipo: "inteiro" },
          { rotulo: "Produtos favoritados", valor: linhas.filter((l) => l.favoritos > 0).length, tipo: "inteiro" },
          { rotulo: "Favoritados sem estoque", valor: semEstoque.length, tipo: "inteiro", menorMelhor: true },
          { rotulo: "Favoritos em promoção", valor: soma(linhas.filter((l) => l.emPromocao === "Sim"), (l) => l.favoritos), tipo: "inteiro" },
        ],
        nota: "Dica: produto muito favoritado e pouco vendido é bom candidato a campanha de WhatsApp ou cupom.",
      };
    },
  },
  {
    slug: "estatisticas-de-cadastro",
    titulo: "Estatísticas de cadastro",
    grupo: "Cadastros",
    descricao: "Situação do catálogo por categoria: produtos, SKUs, estoque e nota de qualidade do cadastro.",
    semPeriodo: true,
    chave: "item",
    principal: "produtos",
    calcular: (b) => {
      const linhas = b.categorias
        .map((c) => {
          const ps = b.produtos.filter((p) => p.categoria === c.slug);
          const notas = ps.map((p) => p.nota);
          return { item: c.nome, produtos: ps.length, skus: soma(ps, (p) => p.variacoes.length), comEstoque: ps.filter((p) => estoqueTotal(p) > 0).length, skusZerados: soma(ps, (p) => p.variacoes.filter((v) => v.estoque === 0).length), nota: Math.round(div(soma(notas, (n) => n), notas.length)), fracos: notas.filter((n) => n < 80).length };
        })
        .filter((l) => l.produtos > 0);
      return {
        colunas: [C("item", "Categoria"), C("produtos", "Produtos", "inteiro"), C("skus", "SKUs", "inteiro"), C("comEstoque", "Com estoque", "inteiro"), C("skusZerados", "SKUs zerados", "inteiro"), C("nota", "Nota média do cadastro", "inteiro"), C("fracos", "Cadastros abaixo de 80", "inteiro")],
        linhas,
        kpis: [
          { rotulo: "Produtos", valor: soma(linhas, (l) => l.produtos), tipo: "inteiro" },
          { rotulo: "SKUs", valor: soma(linhas, (l) => l.skus), tipo: "inteiro" },
          { rotulo: "SKUs zerados", valor: soma(linhas, (l) => l.skusZerados), tipo: "inteiro", menorMelhor: true },
          { rotulo: "Cadastros abaixo de 80", valor: soma(linhas, (l) => l.fracos), tipo: "inteiro", menorMelhor: true },
        ],
        nota: "A nota usa a mesma regra da tela Catálogo: fotos (mín. 5), vídeo, descrição, ficha técnica e descrição de SEO.",
      };
    },
  },
  {
    slug: "estoque-agrupado",
    titulo: "Estoque agrupado",
    grupo: "Cadastros",
    descricao: "Unidades e valor em estoque por marca ou por categoria.",
    semPeriodo: true,
    chave: "item",
    principal: "valor",
    calcular: (b, _i, extra) => {
      const porCategoria = extra.agrupar === "categoria";
      const chaves = porCategoria ? b.categorias.map((c) => c.slug) : [...new Set(b.produtos.map((p) => p.marca))];
      const linhas = chaves
        .map((k) => {
          const ps = b.produtos.filter((p) => (porCategoria ? p.categoria === k : p.marca === k));
          return { item: porCategoria ? ix(b).categoria[k] : k, produtos: ps.length, skus: soma(ps, (p) => p.variacoes.length), unidades: soma(ps, (p) => estoqueTotal(p)), valor: soma(ps, (p) => estoqueTotal(p) * p.preco), zerados: soma(ps, (p) => p.variacoes.filter((v) => v.estoque === 0).length) };
        })
        .filter((l) => l.produtos > 0);
      return {
        colunas: [C("item", porCategoria ? "Categoria" : "Marca"), C("produtos", "Produtos", "inteiro"), C("skus", "SKUs", "inteiro"), C("unidades", "Unidades", "inteiro"), C("valor", "Valor em estoque (preço de venda)", "reais"), C("zerados", "SKUs zerados", "inteiro")],
        linhas,
        kpis: [
          { rotulo: "Unidades em estoque", valor: soma(linhas, (l) => l.unidades), tipo: "inteiro" },
          { rotulo: "Valor em estoque", valor: soma(linhas, (l) => l.valor), tipo: "reais" },
          { rotulo: "SKUs", valor: soma(linhas, (l) => l.skus), tipo: "inteiro" },
          { rotulo: "SKUs zerados", valor: soma(linhas, (l) => l.zerados), tipo: "inteiro", menorMelhor: true },
        ],
        nota: "Valor calculado pelo preço de venda atual. O custo entra quando a integração com a Bruning trouxer o preço de custo.",
      };
    },
  },
  {
    slug: "relatorio-de-clientes",
    titulo: "Relatório de clientes",
    grupo: "Clientes",
    descricao: "Clientes por grupo: base cadastrada, novos no período, quem comprou e quanto.",
    chave: "item",
    principal: "vendas",
    calcular: (b, i) => {
      const vs = vendasNo(b, i);
      const grupos = [...b.grupos, SEM_GRUPO];
      const base = b.clientes.filter((c) => c.desde <= i.ate);
      const linhas = grupos.map((g) => {
        const cs = base.filter((c) => c.grupo === g);
        const compras = vs.filter((v) => v.cliente.grupo === g);
        const total = soma(compras, (v) => v.total);
        return { item: g, clientes: cs.length, novos: cs.filter((c) => c.desde >= i.de).length, compraram: new Set(compras.map((v) => v.cliente.id)).size, vendas: total, ticket: Math.round(div(total, compras.length)), marketing: div(cs.filter((c) => c.marketing).length, cs.length) * 100 };
      });
      return {
        colunas: [C("item", "Grupo"), C("clientes", "Clientes cadastrados", "inteiro"), C("novos", "Novos no período", "inteiro"), C("compraram", "Compraram no período", "inteiro"), C("vendas", "Vendas", "reais"), C("ticket", "Ticket médio", "reais"), C("marketing", "Aceitam marketing", "pct")],
        linhas,
        kpis: [
          { rotulo: "Clientes cadastrados", valor: base.length, tipo: "inteiro" },
          { rotulo: "Novos no período", valor: soma(linhas, (l) => l.novos), tipo: "inteiro" },
          { rotulo: "Compraram no período", valor: soma(linhas, (l) => l.compraram), tipo: "inteiro" },
          { rotulo: "Aceitam marketing", valor: div(base.filter((c) => c.marketing).length, base.length) * 100, tipo: "pct" },
        ],
      };
    },
  },
  {
    slug: "aniversariantes",
    titulo: "Aniversariantes",
    grupo: "Clientes",
    descricao: "Clientes que fazem aniversário no mês escolhido, para mandar cupom ou mensagem.",
    semPeriodo: true,
    chave: "item",
    ordem: { coluna: "_dia", desc: false },
    calcular: (b, _i, extra) => {
      const mes = extra.mes && extra.mes >= 1 && extra.mes <= 12 ? extra.mes : partes(b.hoje).mes;
      const compras = agrupar(b.vendas.filter(valida), (v) => v.cliente.id);
      const linhas = b.clientes
        .filter((c) => c.nascimento && Number(c.nascimento.slice(3, 5)) === mes)
        .map((c) => ({ item: c.nome, _dia: Number(c.nascimento.slice(0, 2)), aniversario: c.nascimento, local: `${c.cidade}/${c.uf}`, telefone: c.telefone || "Sem telefone", marketing: c.marketing ? "Sim" : "Não", pedidos: compras.get(c.id)?.pedidos ?? 0, gasto: compras.get(c.id)?.vendas ?? 0 }));
      return {
        colunas: [C("item", "Cliente"), C("aniversario", "Aniversário"), C("local", "Cidade"), C("telefone", "Telefone"), C("marketing", "Aceita marketing"), C("pedidos", "Pedidos", "inteiro"), C("gasto", "Total gasto", "reais")],
        linhas,
        kpis: [
          { rotulo: `Aniversariantes de ${MESES[mes - 1]}`, valor: linhas.length, tipo: "inteiro" },
          { rotulo: "Aceitam marketing", valor: linhas.filter((l) => l.marketing === "Sim").length, tipo: "inteiro" },
          { rotulo: "Já compraram", valor: linhas.filter((l) => l.pedidos > 0).length, tipo: "inteiro" },
          { rotulo: "Sem telefone", valor: linhas.filter((l) => l.telefone === "Sem telefone").length, tipo: "inteiro", menorMelhor: true },
        ],
        nota: "Mensagem de aniversário só para quem aceita marketing (LGPD).",
      };
    },
  },
  {
    slug: "cadastros-incompletos",
    titulo: "Cadastros com dados incompletos",
    grupo: "Clientes",
    descricao: "Clientes sem telefone, data de nascimento ou endereço, para completar no próximo contato.",
    semPeriodo: true,
    chave: "item",
    ordem: { coluna: "gasto", desc: true },
    calcular: (b) => {
      const compras = agrupar(b.vendas.filter(valida), (v) => v.cliente.id);
      const linhas = b.clientes
        .map((c) => ({ c, falta: [!c.telefone && "telefone", c.tipo === "PF" && !c.nascimento && "data de nascimento", !c.temEndereco && "endereço"].filter(Boolean) as string[] }))
        .filter((x) => x.falta.length)
        .map(({ c, falta }) => ({ item: c.nome, falta: falta.join(", "), email: c.email, local: `${c.cidade}/${c.uf}`, ultima: compras.get(c.id) ? dataBr(compras.get(c.id)!.ultima) : "Nunca comprou", pedidos: compras.get(c.id)?.pedidos ?? 0, gasto: compras.get(c.id)?.vendas ?? 0 }));
      return {
        colunas: [C("item", "Cliente"), C("falta", "Falta"), C("email", "E-mail"), C("local", "Cidade"), C("ultima", "Última compra"), C("pedidos", "Pedidos", "inteiro"), C("gasto", "Total gasto", "reais")],
        linhas,
        kpis: [
          { rotulo: "Cadastros incompletos", valor: linhas.length, tipo: "inteiro", menorMelhor: true },
          { rotulo: "Sem telefone", valor: linhas.filter((l) => l.falta.includes("telefone")).length, tipo: "inteiro", menorMelhor: true },
          { rotulo: "Sem data de nascimento", valor: linhas.filter((l) => l.falta.includes("nascimento")).length, tipo: "inteiro", menorMelhor: true },
          { rotulo: "Sem endereço", valor: linhas.filter((l) => l.falta.includes("endereço")).length, tipo: "inteiro", menorMelhor: true },
        ],
      };
    },
  },
  {
    slug: "pesquisas",
    titulo: "Pesquisas na loja",
    grupo: "Logs",
    descricao: "O que os clientes buscaram, quantos produtos a busca encontrou e quantas buscas viraram venda.",
    chave: "item",
    principal: "buscas",
    calcular: (b, i) => {
      const ev = b.buscas.filter((x) => noIntervalo(x.dia, i));
      const m = new Map<string, { buscas: number; resultados: number; vendas: number }>();
      for (const e of ev) {
        const g = m.get(e.termo) ?? { buscas: 0, resultados: e.resultados, vendas: 0 };
        g.buscas += e.buscas;
        g.vendas += e.vendas;
        m.set(e.termo, g);
      }
      const linhas = [...m].map(([t, g]) => ({ item: t, buscas: g.buscas, resultados: g.resultados, vendas: g.vendas, conversao: div(g.vendas, g.buscas) * 100 }));
      const total = soma(linhas, (l) => l.buscas);
      const sem = soma(linhas.filter((l) => l.resultados === 0), (l) => l.buscas);
      return {
        colunas: [C("item", "Termo buscado"), C("buscas", "Buscas", "inteiro"), C("resultados", "Produtos encontrados", "inteiro"), C("vendas", "Viraram venda", "inteiro"), C("conversao", "Conversão", "pct")],
        linhas,
        kpis: [
          { rotulo: "Buscas", valor: total, tipo: "inteiro" },
          { rotulo: "Termos diferentes", valor: linhas.length, tipo: "inteiro" },
          { rotulo: "Buscas sem resultado", valor: div(sem, total) * 100, tipo: "pct", menorMelhor: true },
          { rotulo: "Buscas que viraram venda", valor: div(soma(linhas, (l) => l.vendas), total) * 100, tipo: "pct" },
        ],
        nota: "\"Produtos encontrados\" usa a busca real do catálogo. Termo com 0 vira sinônimo ou produto fixado na curadoria da busca.",
      };
    },
  },
];

export const GRUPOS_RELATORIO = ["Vendas", "Curva ABC", "Comportamento", "Cadastros", "Clientes"] as const;
export const relatorioPorSlug = (slug: string) => RELATORIOS.find((r) => r.slug === slug);

/* ---------- executor ---------- */

export type Parametros = { periodo?: string; de?: string; ate?: string; comparar?: string; ordem?: string; dir?: string; q?: string; mes?: string; agrupar?: string };

export type Execucao = {
  def: Definicao;
  periodo: Periodo;
  comparar: boolean;
  /** Pediu comparação, mas o período anterior começa antes do histórico. */
  semBaseAnterior: boolean;
  colunas: Coluna[];
  linhas: Linha[];
  kpis: Kpi[];
  nota?: string;
  ordem: { coluna: string; desc: boolean };
  hoje: number;
  inicio: number;
};

/** Executa sobre uma base já carregada (do banco: `baseDoBanco` em repositorio.ts; nos testes, montada à mão). */
export function executarRelatorio(def: Definicao, p: Parametros, base: Base): Execucao {
  const periodo = resolverPeriodo(p, base.hoje, base.inicio);
  const pediuComparar = !def.semPeriodo && p.comparar !== "0";
  // o histórico começa em base.inicio: sem período anterior completo, não há comparação justa
  const semBase = pediuComparar && periodo.anterior.de < base.inicio;
  const comparar = pediuComparar && !semBase;
  const extra: Extra = { mes: p.mes ? Number(p.mes) : undefined, agrupar: p.agrupar };
  const atual = def.calcular(base, periodo, extra);
  let colunas = atual.colunas;
  let linhas = atual.linhas;
  let kpis = atual.kpis;

  if (comparar) {
    const ant = def.calcular(base, periodo.anterior, extra);
    kpis = kpis.map((k, n) => ({ ...k, anterior: ant.kpis[n] && ant.kpis[n].tipo === k.tipo ? ant.kpis[n].valor : undefined }));
    if (def.chave && def.principal) {
      const mapa = new Map(ant.linhas.map((l) => [String(l[def.chave!]), Number(l[def.principal!] ?? 0)]));
      linhas = linhas.map((l) => {
        const antes = mapa.get(String(l[def.chave!]));
        const agora = Number(l[def.principal!] ?? 0);
        return { ...l, _variacao: antes ? ((agora - antes) / antes) * 100 : null };
      });
      const rot = colunas.find((c) => c.id === def.principal)?.rotulo ?? "";
      colunas = [...colunas, { id: "_variacao", rotulo: `${rot} vs. anterior`, tipo: "pct" }];
    }
  }

  // filtro de texto na primeira coluna
  const q = (p.q ?? "").trim().toLowerCase();
  if (q) linhas = linhas.filter((l) => Object.values(l).some((v) => typeof v === "string" && v.toLowerCase().includes(q)));

  // ordenação
  const padrao = def.ordem ?? { coluna: def.principal ?? colunas[1]?.id ?? "item", desc: true };
  const coluna = p.ordem && (colunas.some((c) => c.id === p.ordem) || p.ordem.startsWith("_")) ? p.ordem : padrao.coluna;
  const desc = p.ordem ? p.dir !== "asc" : padrao.desc;
  if (coluna !== "_nenhuma") {
    linhas = [...linhas].sort((a, b) => {
      const x = a[coluna] ?? (desc ? -Infinity : Infinity);
      const y = b[coluna] ?? (desc ? -Infinity : Infinity);
      const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "pt-BR", { numeric: true });
      return desc ? -r : r;
    });
  }

  return { def, periodo, comparar, semBaseAnterior: semBase, colunas, linhas, kpis, nota: atual.nota, ordem: { coluna, desc }, hoje: base.hoje, inicio: base.inicio };
}
