/*
 * Parcelamento e desconto à vista. Valores sempre em centavos; percentuais inteiros (sem float).
 * Mesma regra do sbplace (lib/installments.js): o número de parcelas é o menor entre o limite
 * da loja, o limite da regra (produto → marca → categoria) e o que respeita a parcela mínima.
 * À vista (1x) sempre pode. Parcelas sem juros.
 *
 * Os padrões abaixo valem para a loja do protótipo (Etapa 0). O painel e, a partir do Passo 14,
 * a loja usam a configuração gravada no banco (src/modules/precos/repositorio.ts).
 */

export const LIMITE_GLOBAL_PARCELAS = 21;
/** Acima disso só depois de a Rede confirmar no PV da ShopBike (CLAUDE.md). */
export const LIMITE_SEM_CONFIRMACAO_REDE = 12;
export const PARCELA_MINIMA_CENTAVOS = 5_000; // R$ 50,00
export const DESCONTO_A_VISTA_PCT = 10; // Pix ou cartão 1x

export type ConfigPrecos = {
  /** limite de parcelas da loja (1 a 21) */
  limiteParcelas: number;
  parcelaMinimaCentavos: number;
  /** desconto à vista em %, inteiro */
  descontoPix: number;
  descontoCartao1x: number;
};

export const CONFIG_PADRAO: ConfigPrecos = {
  limiteParcelas: LIMITE_GLOBAL_PARCELAS,
  parcelaMinimaCentavos: PARCELA_MINIMA_CENTAVOS,
  descontoPix: DESCONTO_A_VISTA_PCT,
  descontoCartao1x: DESCONTO_A_VISTA_PCT,
};

/** Limite que vale de fato: o da loja, travado em 12x enquanto a Rede não confirmar 13x a 21x. */
export function limiteDaLoja(cfg: Pick<ConfigPrecos, "limiteParcelas">, redeAcimaDe12x: boolean): number {
  const l = Math.min(LIMITE_GLOBAL_PARCELAS, Math.max(1, Math.round(cfg.limiteParcelas)));
  return redeAcimaDe12x ? l : Math.min(l, LIMITE_SEM_CONFIRMACAO_REDE);
}

export function parcelasPermitidas(
  totalCentavos: number,
  limiteRegra: number = LIMITE_GLOBAL_PARCELAS,
  opcoes: { limiteLoja?: number; parcelaMinimaCentavos?: number } = {},
): number {
  // valor zero ou negativo: só à vista (antes oferecia 21x de R$ 0,00)
  if (!(totalCentavos > 0)) return 1;
  const limiteLoja = opcoes.limiteLoja ?? LIMITE_GLOBAL_PARCELAS;
  const minima = opcoes.parcelaMinimaCentavos ?? PARCELA_MINIMA_CENTAVOS;
  let max = Math.min(limiteLoja, LIMITE_GLOBAL_PARCELAS, Math.max(1, Math.round(limiteRegra)));
  if (minima > 0) max = Math.min(max, Math.floor(totalCentavos / minima));
  return Math.max(1, max);
}

/** Valor de cada parcela, sem juros, arredondando para cima o centavo. */
export function valorParcela(totalCentavos: number, parcelas: number): number {
  return Math.ceil(totalCentavos / Math.max(1, parcelas));
}

/** Preço com desconto à vista (percentual inteiro, conta só com inteiros). */
export function precoAVista(totalCentavos: number, descontoPct: number = DESCONTO_A_VISTA_PCT): number {
  const pct = Math.min(100, Math.max(0, Math.round(descontoPct)));
  return Math.round((totalCentavos * (100 - pct)) / 100);
}

export function tabelaParcelas(totalCentavos: number, limiteRegra?: number, opcoes?: Parameters<typeof parcelasPermitidas>[2]) {
  const n = parcelasPermitidas(totalCentavos, limiteRegra, opcoes);
  return Array.from({ length: n }, (_, i) => ({ parcelas: i + 1, valor: valorParcela(totalCentavos, i + 1) }));
}

/* ---------------------------------------------------------------- regras por categoria, marca e produto */

export type RegraParcelamento = {
  id: string;
  tipo: "categoria" | "marca";
  alvoId: string;
  maxParcelas: number;
  /** null = a parcela mínima da loja */
  parcelaMinimaCentavos: number | null;
  ativo: boolean;
};

export type OrigemRegra = { tipo: "produto" | "marca" | "categoria" | "loja"; alvoId: string | null; regraId: string | null };
export type RegraResolvida = { maxParcelas: number; parcelaMinimaCentavos: number; origem: OrigemRegra };

/**
 * Regra que vale para um produto: a mais específica ganha.
 * produto (limite no cadastro) → marca → categoria principal → categorias acima dela → loja.
 * `categorias` vem da principal para a raiz (ex.: [Mountain bike, Bicicletas]).
 */
export function regraDoProduto(
  p: { limiteParcelas: number | null; marcaId: string | null; categorias: string[] },
  regras: RegraParcelamento[],
  cfg: Pick<ConfigPrecos, "limiteParcelas" | "parcelaMinimaCentavos">,
  redeAcimaDe12x: boolean,
): RegraResolvida {
  const loja = limiteDaLoja(cfg, redeAcimaDe12x);
  const minimaLoja = cfg.parcelaMinimaCentavos;
  const ativas = regras.filter((r) => r.ativo);
  if (p.limiteParcelas) return { maxParcelas: Math.min(p.limiteParcelas, loja), parcelaMinimaCentavos: minimaLoja, origem: { tipo: "produto", alvoId: null, regraId: null } };
  const daMarca = p.marcaId ? ativas.find((r) => r.tipo === "marca" && r.alvoId === p.marcaId) : undefined;
  const daCategoria = p.categorias.map((c) => ativas.find((r) => r.tipo === "categoria" && r.alvoId === c)).find(Boolean);
  const r = daMarca ?? daCategoria;
  if (r) return { maxParcelas: Math.min(r.maxParcelas, loja), parcelaMinimaCentavos: r.parcelaMinimaCentavos ?? minimaLoja, origem: { tipo: r.tipo, alvoId: r.alvoId, regraId: r.id } };
  return { maxParcelas: loja, parcelaMinimaCentavos: minimaLoja, origem: { tipo: "loja", alvoId: null, regraId: null } };
}

/** Carrinho com vários produtos: vale a regra mais restritiva (menor máximo, maior parcela mínima). */
export function regraDoCarrinho(itens: RegraResolvida[], cfg: Pick<ConfigPrecos, "limiteParcelas" | "parcelaMinimaCentavos">, redeAcimaDe12x: boolean) {
  if (!itens.length) return { maxParcelas: limiteDaLoja(cfg, redeAcimaDe12x), parcelaMinimaCentavos: cfg.parcelaMinimaCentavos };
  return { maxParcelas: Math.min(...itens.map((i) => i.maxParcelas)), parcelaMinimaCentavos: Math.max(...itens.map((i) => i.parcelaMinimaCentavos)) };
}

/** "em até 10x de R$ 449,99" a partir da regra resolvida. */
export function parcelamentoDe(totalCentavos: number, regra: Pick<RegraResolvida, "maxParcelas" | "parcelaMinimaCentavos">) {
  const n = parcelasPermitidas(totalCentavos, regra.maxParcelas, { limiteLoja: regra.maxParcelas, parcelaMinimaCentavos: regra.parcelaMinimaCentavos });
  return { parcelas: n, valor: valorParcela(totalCentavos, n) };
}
