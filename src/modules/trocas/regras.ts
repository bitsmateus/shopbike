/*
 * Trocas e devoluções (Passo 23): regras puras.
 * Fluxo: solicitada → aprovada → recebida → concluída (troca, vale ou estorno); recusada a qualquer
 * momento antes de concluir.
 */

export const STATUS_TROCA = ["solicitada", "aprovada", "recebida", "concluida", "recusada"] as const;
export type StatusTroca = (typeof STATUS_TROCA)[number];
export const FLUXO: StatusTroca[] = ["solicitada", "aprovada", "recebida", "concluida"];

export const ROTULO_STATUS_TROCA: Record<StatusTroca, string> = {
  solicitada: "Solicitada",
  aprovada: "Aprovada",
  recebida: "Recebida",
  concluida: "Concluída",
  recusada: "Recusada",
};

export type TipoTroca = "troca" | "devolucao";
export const ROTULO_TIPO: Record<TipoTroca, string> = { troca: "Troca", devolucao: "Devolução" };

export type Resolucao = "troca" | "vale" | "estorno";
export const ROTULO_RESOLUCAO: Record<Resolucao, string> = { troca: "Troca por outra peça", vale: "Vale-compra", estorno: "Estorno" };

/*
 * Política da ShopBike (decisão de 10/12/2026): não faz troca de produtos. Só devolução (arrependimento)
 * e garantia (defeito), resolvidas com estorno ou vale-compra. "troca" fica nos tipos só para ler histórico.
 */
export const TIPOS_ABERTOS = ["devolucao"] as const;
export const RESOLUCOES_ATIVAS = ["estorno", "vale"] as const satisfies readonly Resolucao[];

const PROXIMO: Record<StatusTroca, StatusTroca[]> = {
  solicitada: ["aprovada", "recusada"],
  aprovada: ["recebida", "recusada"],
  recebida: ["concluida", "recusada"],
  concluida: [],
  recusada: [],
};
export const podeMudar = (de: StatusTroca, para: StatusTroca) => PROXIMO[de].includes(para);
export const aberta = (s: StatusTroca) => s !== "concluida" && s !== "recusada";

/** Pedidos em que o cliente pode pedir troca: a peça já saiu da loja. */
export const STATUS_PEDIDO_TROCAVEL = ["enviado", "entregue"] as const;

/**
 * Prazos (decisão de 10/12/2026): arrependimento em 7 dias (CDC, art. 49) e garantia em até 90 dias
 * da compra (vício em bem durável, CDC art. 26).
 * Fora do prazo a loja ainda pode abrir pelo painel; a tela só avisa.
 */
export const ARREPENDIMENTO_DIAS = 7;
export const PRAZO_TROCA_DIAS = 90;

export function avisosDePrazo(motivo: string, diasDesdeCompra: number): string[] {
  const avisos: string[] = [];
  if (/arrependimento/i.test(motivo) && diasDesdeCompra > ARREPENDIMENTO_DIAS) avisos.push(`Arrependimento vale por ${ARREPENDIMENTO_DIAS} dias e a compra foi há ${diasDesdeCompra} dias.`);
  if (diasDesdeCompra > PRAZO_TROCA_DIAS) avisos.push(`Compra feita há ${diasDesdeCompra} dias (prazo de ${PRAZO_TROCA_DIAS}).`);
  return avisos;
}

/** O cliente pode pedir pela área? (o painel pode abrir mesmo fora do prazo) */
export const clientePodePedir = (statusPedido: string, diasDesdeCompra: number) => (STATUS_PEDIDO_TROCAVEL as readonly string[]).includes(statusPedido) && diasDesdeCompra <= PRAZO_TROCA_DIAS;

export type PedidoValores = { subtotalCentavos: number; freteCentavos: number; totalCentavos: number };
export type ItemValores = { precoUnitarioCentavos: number; qtd: number; descontoCentavos: number };

/**
 * Quanto o cliente pagou por `devolver` unidades do item, sem o frete: o valor da linha
 * (preço menos desconto do item) proporcional ao que o pedido cobrou pelos produtos
 * (cupom e desconto do Pix entram; juros do parcelamento também, porque foram pagos).
 */
export function valorDevolvido(p: PedidoValores, item: ItemValores, devolver: number): number {
  if (devolver <= 0 || item.qtd <= 0) return 0;
  const linha = item.precoUnitarioCentavos * item.qtd - item.descontoCentavos;
  const pagoProdutos = Math.max(0, p.totalCentavos - p.freteCentavos);
  const fator = p.subtotalCentavos > 0 ? pagoProdutos / p.subtotalCentavos : 0;
  return Math.max(0, Math.round(((linha * Math.min(devolver, item.qtd)) / item.qtd) * fator));
}

/** Quantas unidades do item ainda podem entrar numa troca (as de trocas não recusadas já contam). */
export const qtdDisponivel = (comprado: number, emOutrasTrocas: number) => Math.max(0, comprado - emOutrasTrocas);

export const numeroTroca = (n: number) => `T-${n}`;

/** Código do vale-compra: legível e sem letras que confundem (0/O, 1/I). */
export function codigoVale(aleatorio: () => number = Math.random): string {
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 8; i++) s += letras[Math.floor(aleatorio() * letras.length)];
  return `VALE-${s}`;
}

/** Validade do vale (decisão de 10/12/2026): 365 dias; o que sobrar de uma compra menor vira um vale novo com o saldo. */
export const VALE_VALIDADE_DIAS = 365;

/** Quanto sobra do vale depois da compra (o desconto nunca passa do valor do vale). */
export const saldoDoVale = (valorVale: number, descontoUsado: number) => Math.max(0, Math.round(valorVale) - Math.max(0, Math.round(descontoUsado)));
