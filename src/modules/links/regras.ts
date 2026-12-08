/*
 * Link de pagamento do vendedor (Passo 25, ESPECIFICACAO §5.15). Regras puras: valores, desconto do
 * perfil, parcelas, validade e status. Dinheiro em centavos; desconto em centésimos de % (50 = 0,5%).
 */
import { ratear, type StatusPedido } from "@/modules/pedidos/regras";
import { parcelasPermitidas, precoAVista } from "@/modules/precos/parcelamento";

export const MODOS_LINK = ["valor", "produtos"] as const;
export type ModoLink = (typeof MODOS_LINK)[number];

export const ENTREGAS_LINK = ["retirada", "envio"] as const;
export type EntregaLink = (typeof ENTREGAS_LINK)[number];

export const VALIDADES = [
  { chave: "24h", horas: 24, rotulo: "24 horas" },
  { chave: "48h", horas: 48, rotulo: "48 horas" },
  { chave: "7d", horas: 168, rotulo: "7 dias" },
] as const;
export type Validade = (typeof VALIDADES)[number]["chave"];
export const VALIDADE_PADRAO: Validade = "48h";
export const horasDaValidade = (v: Validade) => VALIDADES.find((x) => x.chave === v)!.horas;

/** O vendedor ajusta o desconto de 0,5 em 0,5 ponto. */
export const PASSO_DESCONTO_BP = 50;
/** "Só o valor" a partir de R$ 1,00 */
export const VALOR_MINIMO_CENTAVOS = 100;
export const VALOR_MAXIMO_CENTAVOS = 10_000_000_00;

/** O que o painel mostra: "em_uso" = o cliente já confirmou e o pedido aguarda pagamento ou análise. */
export const STATUS_LINK = ["ativo", "em_uso", "pago", "expirado", "cancelado"] as const;
export type StatusLink = (typeof STATUS_LINK)[number];
export const ROTULO_STATUS_LINK: Record<StatusLink, string> = {
  ativo: "Ativo",
  em_uso: "Pagamento em andamento",
  pago: "Pago",
  expirado: "Expirado",
  cancelado: "Cancelado",
};

const VENDIDOS: StatusPedido[] = ["pago", "em_separacao", "faturado", "autorizado", "enviado", "entregue"];

/**
 * Status de verdade do link. Sem pedido, vale o gravado (e "ativo" vencido já conta como expirado,
 * antes de a rotina passar). Com pedido, quem manda é o pedido: o link foi usado.
 */
export function statusDoLink(l: { status: string; validoAte: Date; pedidoStatus: StatusPedido | null }, agora: Date): StatusLink {
  if (l.pedidoStatus) {
    if (VENDIDOS.includes(l.pedidoStatus)) return "pago";
    if (l.pedidoStatus === "aguardando_pagamento" || l.pedidoStatus === "em_analise") return "em_uso";
    return "cancelado";
  }
  if (l.status === "ativo" && l.validoAte.getTime() <= agora.getTime()) return "expirado";
  return l.status === "cancelado" || l.status === "expirado" ? l.status : "ativo";
}

/** Desconto pedido x limite do perfil (em %, inteiro; null = sem limite). Devolve o erro ou null. */
export function conferirDesconto(descontoBp: number, limitePct: number | null): string | null {
  if (!Number.isInteger(descontoBp) || descontoBp < 0) return "Desconto inválido.";
  if (descontoBp % PASSO_DESCONTO_BP !== 0) return "O desconto vai de 0,5 em 0,5%.";
  if (descontoBp >= 10_000) return "O desconto não pode zerar o pedido.";
  if (limitePct !== null && descontoBp > limitePct * 100) return `Seu perfil permite até ${limitePct}% de desconto.`;
  return null;
}

/** Subtotal e desconto do vendedor; no modo produtos, o desconto rateado por linha (vai para o pedido). */
export function valoresDoLink(p: { modo: ModoLink; valorCentavos: number; itens: { precoCentavos: number; qtd: number }[]; descontoBp: number }) {
  if (p.modo === "valor") return { subtotal: p.valorCentavos, desconto: 0, descontoPorItem: [] as number[] };
  const linhas = p.itens.map((i) => i.precoCentavos * i.qtd);
  const subtotal = linhas.reduce((s, v) => s + v, 0);
  const desconto = Math.round((subtotal * p.descontoBp) / 10_000);
  return { subtotal, desconto, descontoPorItem: ratear(linhas, desconto) };
}

/** Total na hora de pagar: Pix leva o desconto da loja só se o vendedor deixou. Cartão é o total, sem juros. */
export function totaisDoLink(l: { subtotal: number; desconto: number; frete: number; descontoPix: boolean }, forma: "pix" | "cartao", pctPix: number) {
  const base = l.subtotal - l.desconto;
  const descontoPagamento = forma === "pix" && l.descontoPix && pctPix > 0 ? base - precoAVista(base, pctPix) : 0;
  return { descontoPagamento, total: base - descontoPagamento + l.frete, descontoPagamentoPct: descontoPagamento > 0 ? pctPix : 0 };
}

/** Parcelas que o cliente pode escolher: o menor entre o do link, o da loja e o que respeita a parcela mínima. */
export function parcelasDoLink(totalCartao: number, parcelasMax: number, limiteLoja: number, parcelaMinimaCentavos: number) {
  return parcelasPermitidas(totalCartao, parcelasMax, { limiteLoja, parcelaMinimaCentavos });
}

/** Junta linhas repetidas da mesma variação (o vendedor clicou duas vezes). */
export function juntarItens<T extends { variacaoId: string; qtd: number }>(itens: T[]): T[] {
  const m = new Map<string, T>();
  for (const i of itens) {
    const j = m.get(i.variacaoId);
    m.set(i.variacaoId, j ? { ...j, qtd: j.qtd + i.qtd } : { ...i });
  }
  return [...m.values()];
}

/** wa.me com o texto pronto (abre o WhatsApp do vendedor; a API oficial entra no Passo 24). */
export function linkWhatsapp(whatsapp: string, texto: string) {
  const d = whatsapp.replace(/\D/g, "");
  const numero = d.length === 10 || d.length === 11 ? `55${d}` : d;
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}

export function mensagemDoLink(p: { clienteNome: string; vendedorNome: string; url: string; totalTexto: string; validade: string }) {
  const nome = p.clienteNome.trim().split(/\s+/)[0];
  return `Olá, ${nome}! Aqui é ${p.vendedorNome.trim().split(/\s+/)[0]}, da ShopBike. Seu pedido de ${p.totalTexto} está pronto para pagamento com segurança: ${p.url} (válido até ${p.validade}).`;
}
