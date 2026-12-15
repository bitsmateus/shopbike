/*
 * Pedido: regras puras do carrinho, do frete, do cupom e dos totais (Passo 16).
 * Tudo em centavos (inteiro). Sem acesso ao banco: o repositório monta os dados e chama daqui,
 * e o navegador nunca calcula preço, frete ou desconto (CLAUDE.md).
 */
import { precoAVista } from "@/modules/precos/parcelamento";

/** Pedido sem pagamento devolve o estoque reservado depois disso: 30 min, o mesmo do Pix (decisão de 10/12/2026). */
export const EXPIRA_MINUTOS = 30;
/**
 * "Pagar na retirada" segura o estoque até o cliente ir à loja.
 * TODO(confirmar): 48 h com a ShopBike (o cliente recebe o aviso de que a reserva acaba depois disso).
 */
export const EXPIRA_RETIRADA_HORAS = 48;
/** Motivo gravado no histórico quando a rotina cancela por falta de pagamento (o aviso ao cliente procura por ele). */
export const MOTIVO_EXPIRADO = "Pagamento não recebido no prazo";
/** Quando a reserva do pedido acaba, conforme a forma de pagamento. */
export const expiraEm = (forma: FormaPagamento, agora = Date.now()) => new Date(agora + (forma === "retirada" ? EXPIRA_RETIRADA_HORAS * 3_600_000 : EXPIRA_MINUTOS * 60_000));
/** Produto sem peso no cadastro conta como 1 kg no frete (e aparece na revisão do cadastro). */
export const PESO_PADRAO_GRAMAS = 1_000;
export const MAX_LINHAS_CARRINHO = 30;
export const MAX_QTD_ITEM = 20;
/** Anti-abuso: reservas em aberto por CPF e pedidos por IP por hora (o estoque não fica preso por robô). */
export const MAX_PENDENTES_POR_DOCUMENTO = 3;
export const MAX_PEDIDOS_POR_IP_HORA = 10;

/* ---------------------------------------------------------------- documentos e CEP */

export const soDigitos = (s: string) => (s ?? "").replace(/\D/g, "");

export function cpfValido(v: string) {
  const d = soDigitos(v);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

export function cnpjValido(v: string) {
  const d = soDigitos(v);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const dv = (n: number) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = pesos.reduce((a, p, i) => a + p * Number(d[i]), 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
}

/** "pf", "pj" ou null (inválido). */
export function tipoDocumento(v: string): "pf" | "pj" | null {
  if (cpfValido(v)) return "pf";
  if (cnpjValido(v)) return "pj";
  return null;
}

export function cepValido(v: string) {
  const d = soDigitos(v);
  return d.length === 8 && d !== "00000000";
}
export const cepNumero = (v: string) => Number(soDigitos(v));
export const formatarCep = (v: string | number) => String(v).padStart(8, "0").replace(/^(\d{5})(\d{3})$/, "$1-$2");

/** WhatsApp brasileiro: DDD + 8 ou 9 dígitos (com ou sem 55 na frente). */
export function telefoneValido(v: string) {
  const d = soDigitos(v).replace(/^55(?=\d{10,11}$)/, "");
  return /^[1-9]{2}9?\d{8}$/.test(d);
}

/* ---------------------------------------------------------------- status */

export const STATUS_PEDIDO = ["aguardando_pagamento", "em_analise", "pago", "em_separacao", "faturado", "enviado", "entregue", "cancelado", "bloqueado"] as const;
export type StatusPedido = (typeof STATUS_PEDIDO)[number];

/** Os mesmos nomes do painel (e da Climba). "Autorizado" da Climba saiu (decisão de 10/12/2026): NF autorizada = faturado. */
export const ROTULO_STATUS: Record<StatusPedido, string> = {
  aguardando_pagamento: "Aguardando pagamento",
  em_analise: "Em análise",
  pago: "Pago",
  em_separacao: "Em separação",
  faturado: "Faturado",
  enviado: "Enviado",
  entregue: "Entregue",
  cancelado: "Cancelado",
  bloqueado: "Bloqueado",
};

/** Enquanto está num destes, o pedido segura estoque como "reservado". */
export const STATUS_COM_RESERVA: StatusPedido[] = ["aguardando_pagamento", "em_analise"];
/** Pagos (estoque já baixado): contam como venda. */
export const STATUS_VENDIDOS: StatusPedido[] = ["pago", "em_separacao", "faturado", "enviado", "entregue"];
/** Cancelar devolve a reserva. Depois de pago, o cancelamento passa pelo estorno (Passos 17 e 22). */
export const podeCancelar = (s: StatusPedido) => STATUS_COM_RESERVA.includes(s);

/*
 * Simulação da homologação: enquanto Rede, Pix e Correios não estão ligados (Passos 17, 18 e 22), a equipe
 * avança o pedido à mão para testar antifraude, trocas e avaliações. Nunca na produção.
 */
export type Simulacao = "pagamento" | "envio" | "entrega";

export const simulacaoLiberada = (env: Record<string, string | undefined>) => (env.APP_AMBIENTE || "local") !== "producao";

/** Qual simulação vale para o status (o pagamento passa pelo antifraude como o de verdade). */
export function simulacaoDoStatus(s: StatusPedido): Simulacao | null {
  if (s === "aguardando_pagamento") return "pagamento";
  if (s === "pago" || s === "em_separacao" || s === "faturado") return "envio";
  if (s === "enviado") return "entrega";
  return null;
}

export const ROTULO_SIMULACAO: Record<Simulacao, string> = { pagamento: "Simular pagamento", envio: "Simular envio", entrega: "Simular entrega" };

/**
 * Formas de pagamento. Online: Pix e cartão (Rede). Manual: só "pagar na retirada" (decisão de 10/12/2026:
 * sem boleto, depósito ou financiamento), e só com a entrega "retirada na loja".
 */
export const FORMAS_PAGAMENTO = ["pix", "cartao", "retirada"] as const;
export type FormaPagamento = (typeof FORMAS_PAGAMENTO)[number];
/** As que pagam pela internet (link de pagamento, IA no WhatsApp). */
export const FORMAS_ONLINE = ["pix", "cartao"] as const;
export const ROTULO_FORMA: Record<FormaPagamento, string> = { pix: "Pix", cartao: "Cartão de crédito", retirada: "Pagar na retirada" };
/** Vale ou cupom cobriu o pedido inteiro: não há cobrança, o pagamento é confirmado na hora. */
export const nadaAPagar = (totalCentavos: number) => totalCentavos <= 0;

/** A forma vale para esta entrega? "Pagar na retirada" só com retirada na loja. */
export const formaAceita = (forma: FormaPagamento, tipoFrete: "retirada" | "tabela" | null | undefined) => forma !== "retirada" || tipoFrete === "retirada";

/* ---------------------------------------------------------------- rateio */

/**
 * Divide um desconto entre as linhas na proporção do valor de cada uma, sem perder centavo:
 * a soma das partes é exatamente o desconto e nenhuma parte passa do valor da linha.
 */
export function ratear(valores: number[], total: number): number[] {
  const soma = valores.reduce((s, v) => s + v, 0);
  if (total <= 0 || soma <= 0) return valores.map(() => 0);
  const t = Math.min(total, soma);
  const partes = valores.map((v) => Math.floor((v * t) / soma));
  let resto = t - partes.reduce((s, v) => s + v, 0);
  // o centavo que sobra vai para as maiores linhas primeiro (cabe sempre: parte < valor)
  const ordem = valores.map((v, i) => i).sort((a, b) => valores[b] - valores[a] || a - b);
  for (let k = 0; resto > 0; k = (k + 1) % ordem.length) {
    const i = ordem[k];
    if (partes[i] < valores[i]) {
      partes[i]++;
      resto--;
    }
  }
  return partes;
}

/* ---------------------------------------------------------------- itens */

export type ItemCalculo = {
  produtoId: string;
  marcaId: string | null;
  /** categorias do produto e todas as de cima */
  categorias: string[];
  ehBike: boolean;
  precoCentavos: number;
  qtd: number;
  pesoGramas: number | null;
  manuseioDias: number;
};

export const totalLinha = (i: Pick<ItemCalculo, "precoCentavos" | "qtd">) => i.precoCentavos * i.qtd;
export const subtotalDe = (itens: Pick<ItemCalculo, "precoCentavos" | "qtd">[]) => itens.reduce((s, i) => s + totalLinha(i), 0);

/* ---------------------------------------------------------------- cupom */

export const TIPOS_CUPOM = ["percentual", "valor", "frete_gratis"] as const;
export type TipoCupom = (typeof TIPOS_CUPOM)[number];
export const ABRANGENCIAS = ["todos", "categoria", "marca", "produtos"] as const;
export type Abrangencia = (typeof ABRANGENCIAS)[number];

export type CupomRegra = {
  codigo: string;
  tipo: TipoCupom;
  /** % inteiro (percentual) ou centavos (valor) */
  valor: number;
  abrangencia: Abrangencia;
  alvoIds: string[];
  minimoCentavos: number;
  inicio: Date | null;
  fim: Date | null;
  ativo: boolean;
  limiteUsos: number | null;
  usos: number;
  usosPorDocumento: number | null;
  /** usos deste CPF/CNPJ; null = ainda não sabemos (carrinho sem dados) */
  usosDoDocumento: number | null;
  primeiraCompra: boolean;
  /** já tem pedido pago ou em aberto; null = ainda não sabemos */
  jaComprou: boolean | null;
  acumulaPix: boolean;
};

export type ResultadoCupom =
  | { ok: true; desconto: number; descontoPorItem: number[]; freteGratis: boolean; acumulaPix: boolean; aviso: string | null }
  | { ok: false; erro: string };

/** Normaliza o código digitado: maiúsculas, sem espaço. */
export const normalizarCodigo = (c: string) => (c ?? "").toUpperCase().replace(/\s+/g, "").slice(0, 30);

export function itemElegivel(c: Pick<CupomRegra, "abrangencia" | "alvoIds">, i: Pick<ItemCalculo, "produtoId" | "marcaId" | "categorias">) {
  switch (c.abrangencia) {
    case "todos":
      return true;
    case "produtos":
      return c.alvoIds.includes(i.produtoId);
    case "marca":
      return !!i.marcaId && c.alvoIds.includes(i.marcaId);
    case "categoria":
      return i.categorias.some((id) => c.alvoIds.includes(id));
  }
}

const reaisTxt = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function avaliarCupom(c: CupomRegra, itens: ItemCalculo[], agora: Date): ResultadoCupom {
  if (!c.ativo) return { ok: false, erro: "Cupom inválido ou encerrado." };
  if (c.inicio && agora < c.inicio) return { ok: false, erro: "Este cupom ainda não começou a valer." };
  if (c.fim && agora > c.fim) return { ok: false, erro: "Este cupom já expirou." };
  if (c.limiteUsos !== null && c.usos >= c.limiteUsos) return { ok: false, erro: "Este cupom esgotou." };
  if (c.usosPorDocumento !== null && c.usosDoDocumento !== null && c.usosDoDocumento >= c.usosPorDocumento) return { ok: false, erro: "Você já usou este cupom." };
  if (c.primeiraCompra && c.jaComprou === true) return { ok: false, erro: "Este cupom é só para a primeira compra." };
  const subtotal = subtotalDe(itens);
  if (subtotal < c.minimoCentavos) return { ok: false, erro: `Este cupom vale para compras a partir de ${reaisTxt(c.minimoCentavos)}.` };
  const elegiveis = itens.map((i) => itemElegivel(c, i));
  if (!elegiveis.some(Boolean)) return { ok: false, erro: "Este cupom não vale para os produtos do carrinho." };

  const aviso = c.primeiraCompra && c.jaComprou === null ? "Vale só na primeira compra: conferimos o CPF ao finalizar." : null;
  if (c.tipo === "frete_gratis") return { ok: true, desconto: 0, descontoPorItem: itens.map(() => 0), freteGratis: true, acumulaPix: true, aviso };

  const linhas = itens.map((i, k) => (elegiveis[k] ? totalLinha(i) : 0));
  const base = linhas.reduce((s, v) => s + v, 0);
  const desconto = c.tipo === "percentual" ? Math.round((base * Math.min(100, Math.max(0, c.valor))) / 100) : Math.min(Math.max(0, c.valor), base);
  return { ok: true, desconto, descontoPorItem: ratear(linhas, desconto), freteGratis: false, acumulaPix: c.acumulaPix, aviso };
}

/* ---------------------------------------------------------------- frete */

export type FaixaFrete = { cepInicio: number; cepFim: number; valorCentavos: number; pesoIncluidoGramas: number; adicionalPorKgCentavos: number; prazoDias: number };
export type FormaFrete = { id: string; nome: string; tipo: "retirada" | "tabela"; prazoTexto: string; faixas: FaixaFrete[] };
export type RegraFreteGratis = { formaId: string; cepInicio: number | null; cepFim: number | null; minimoCentavos: number; somenteBicicletas: boolean };
export type OpcaoFrete = {
  formaId: string;
  nome: string;
  tipo: "retirada" | "tabela";
  valorCentavos: number;
  /** antes do frete grátis */
  valorCheioCentavos: number;
  /** dias úteis (tabela) ou null (retirada usa o texto) */
  prazoDias: number | null;
  prazoTexto: string;
  gratisPor: "regra" | "cupom" | null;
};

export const pesoTotal = (itens: Pick<ItemCalculo, "pesoGramas" | "qtd">[]) => itens.reduce((s, i) => s + (i.pesoGramas && i.pesoGramas > 0 ? i.pesoGramas : PESO_PADRAO_GRAMAS) * i.qtd, 0);

/** A faixa de CEP mais estreita que contém o CEP (permite uma faixa geral e exceções dentro dela). */
export function faixaDoCep(faixas: FaixaFrete[], cep: number) {
  return faixas.filter((f) => cep >= f.cepInicio && cep <= f.cepFim).sort((a, b) => a.cepFim - a.cepInicio - (b.cepFim - b.cepInicio))[0] ?? null;
}

export function valorDaFaixa(f: FaixaFrete, pesoGramas: number) {
  const excedenteKg = Math.ceil(Math.max(0, pesoGramas - f.pesoIncluidoGramas) / 1000);
  return f.valorCentavos + excedenteKg * f.adicionalPorKgCentavos;
}

export function regraGratisVale(r: RegraFreteGratis, cep: number, subtotalCentavos: number, temBike: boolean) {
  if (r.cepInicio !== null && r.cepFim !== null && (cep < r.cepInicio || cep > r.cepFim)) return false;
  if (subtotalCentavos < r.minimoCentavos) return false;
  if (r.somenteBicicletas && !temBike) return false;
  return true;
}

/**
 * Opções de entrega para o CEP, na ordem das formas. Forma por tabela sem faixa para o CEP não aparece.
 * `subtotalCentavos` é o valor dos produtos depois do cupom (é ele que conta para o frete grátis).
 * Cupom de frete grátis zera a opção paga mais barata.
 */
export function opcoesDeFrete(p: { formas: FormaFrete[]; gratis: RegraFreteGratis[]; cep: number; itens: ItemCalculo[]; subtotalCentavos: number; cupomFreteGratis: boolean }): OpcaoFrete[] {
  const peso = pesoTotal(p.itens);
  const manuseio = Math.max(0, ...p.itens.map((i) => i.manuseioDias));
  const temBike = p.itens.some((i) => i.ehBike);
  const opcoes: OpcaoFrete[] = [];
  for (const f of p.formas) {
    if (f.tipo === "retirada") {
      opcoes.push({ formaId: f.id, nome: f.nome, tipo: "retirada", valorCentavos: 0, valorCheioCentavos: 0, prazoDias: null, prazoTexto: f.prazoTexto, gratisPor: null });
      continue;
    }
    const faixa = faixaDoCep(f.faixas, p.cep);
    if (!faixa) continue;
    const cheio = valorDaFaixa(faixa, peso);
    const prazo = faixa.prazoDias + manuseio;
    const porRegra = cheio > 0 && p.gratis.some((r) => r.formaId === f.id && regraGratisVale(r, p.cep, p.subtotalCentavos, temBike));
    opcoes.push({
      formaId: f.id,
      nome: f.nome,
      tipo: "tabela",
      valorCentavos: porRegra ? 0 : cheio,
      valorCheioCentavos: cheio,
      prazoDias: prazo,
      prazoTexto: prazo === 1 ? "1 dia útil" : `${prazo} dias úteis`,
      gratisPor: porRegra ? "regra" : null,
    });
  }
  if (p.cupomFreteGratis) {
    const pagas = opcoes.filter((o) => o.valorCentavos > 0).sort((a, b) => a.valorCentavos - b.valorCentavos);
    if (pagas[0]) Object.assign(pagas[0], { valorCentavos: 0, gratisPor: "cupom" as const });
  }
  return opcoes;
}

/* ---------------------------------------------------------------- totais */

export type Totais = {
  subtotal: number;
  descontoCupom: number;
  /** desconto à vista (Pix ou cartão 1x) */
  descontoPagamento: number;
  frete: number;
  total: number;
  /** false quando o cupom não acumula com o Pix e o desconto do Pix era maior */
  cupomAplicado: boolean;
  descontoPagamentoPct: number;
};

/**
 * Total do pedido. O desconto à vista vale sobre os produtos (depois do cupom), nunca sobre o frete.
 * Cupom que não acumula com o desconto à vista: vale o maior dos dois para o cliente.
 */
export function totaisDoPedido(p: {
  subtotal: number;
  descontoCupom: number;
  cupomAcumulaPix: boolean;
  forma: FormaPagamento;
  parcelas: number;
  descontoPix: number;
  descontoCartao1x: number;
  frete: number;
}): Totais {
  // pagar na retirada: sem desconto à vista (a loja recebe na hora, como no balcão)
  const pct = p.forma === "pix" ? p.descontoPix : p.forma === "cartao" && p.parcelas === 1 ? p.descontoCartao1x : 0;
  const aVista = (base: number) => (pct > 0 ? base - precoAVista(base, pct) : 0);
  let descontoCupom = Math.min(p.descontoCupom, p.subtotal);
  let descontoPagamento = aVista(p.subtotal - descontoCupom);
  let cupomAplicado = true;
  if (descontoCupom > 0 && pct > 0 && !p.cupomAcumulaPix) {
    const soPagamento = aVista(p.subtotal);
    if (soPagamento > descontoCupom) {
      descontoCupom = 0;
      descontoPagamento = soPagamento;
      cupomAplicado = false;
    } else descontoPagamento = 0;
  }
  return {
    subtotal: p.subtotal,
    descontoCupom,
    descontoPagamento,
    frete: p.frete,
    total: p.subtotal - descontoCupom - descontoPagamento + p.frete,
    cupomAplicado,
    descontoPagamentoPct: descontoPagamento > 0 ? pct : 0,
  };
}

/** Token público do pedido (link da tela de pedido concluído): não dá para adivinhar como o número. */
export function tokenValido(t: string) {
  return /^[A-Za-z0-9_-]{32}$/.test(t);
}
