/*
 * Tradução do pedido do banco para a linguagem dos relatórios (Passo 26). Funções puras, com teste.
 */
import type { CanalR, StatusR } from "./dados";

const STATUS: Record<string, StatusR> = {
  aguardando_pagamento: "Aguardando pagamento",
  em_analise: "Em análise",
  pago: "Pago",
  em_separacao: "Em separação",
  faturado: "Faturado",
  // "autorizado" saiu dos status (10/12/2026); fica aqui para o histórico importado da Climba
  autorizado: "Faturado",
  enviado: "Enviado",
  entregue: "Entregue",
  cancelado: "Cancelado",
  bloqueado: "Bloqueado",
};
export const statusRelatorio = (s: string): StatusR => STATUS[s] ?? "Aguardando pagamento";

export const nomeCanal = (c: string): CanalR => (c === "link" ? "Link do vendedor" : c === "ia" ? "IA no WhatsApp" : "Site");

/** Faixa de pagamento dos relatórios: "Pix", "Cartão 1x", "Cartão 2x a 12x" ou "Cartão 13x a 21x". */
export function faixaPagamento(forma: string, parcelas: number): string {
  if (forma === "pix") return "Pix";
  if (parcelas <= 1) return "Cartão 1x";
  return parcelas <= 12 ? "Cartão 2x a 12x" : "Cartão 13x a 21x";
}

/** Prazo do frete em dias a partir do texto mostrado no checkout ("Até 5 dias úteis", "3 a 7 dias"): o maior número. */
export function prazoEmDias(texto: string): number {
  const ns = (texto.match(/\d+/g) ?? []).map(Number).filter((n) => n < 120);
  return ns.length ? Math.max(...ns) : 0;
}
