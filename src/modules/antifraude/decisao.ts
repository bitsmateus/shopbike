/*
 * Decisões da fila do antifraude (Passo 21): regras puras, sem banco.
 * O efeito no pedido (estoque, status, estorno) fica em pedidos/repositorio.ts.
 */
import type { StatusPedido } from "@/modules/pedidos";

export const ACOES_RISCO = ["aprovar", "pedir_documento", "recusar", "recusar_bloquear"] as const;
export type AcaoRisco = (typeof ACOES_RISCO)[number];

export const ROTULO_ACAO: Record<AcaoRisco, string> = {
  aprovar: "Aprovar",
  pedir_documento: "Pedir documento",
  recusar: "Recusar",
  recusar_bloquear: "Recusar e bloquear",
};

/** Como a decisão aparece no histórico e na auditoria. */
export const ROTULO_ACAO_FEITA: Record<AcaoRisco, string> = {
  aprovar: "Aprovou",
  pedir_documento: "Pediu documento",
  recusar: "Recusou",
  recusar_bloquear: "Recusou e bloqueou os dados",
};

/**
 * O que se pode decidir em cada status:
 * - Em análise (pago e retido): tudo. Aprovar baixa o estoque; recusar devolve e marca o estorno.
 * - Aguardando pagamento com nota alta: aprovar libera o pagamento (não volta para a fila se a nota
 *   não subir); recusar cancela e devolve a reserva.
 * - Bloqueado no checkout: o pedido já não segura nada; dá para confirmar a fraude e bloquear os dados.
 */
export function acoesPermitidas(status: StatusPedido): AcaoRisco[] {
  if (status === "em_analise" || status === "aguardando_pagamento") return [...ACOES_RISCO];
  if (status === "bloqueado") return ["recusar_bloquear"];
  return [];
}

export const exigeMotivo = (a: AcaoRisco) => a === "recusar" || a === "recusar_bloquear";

/** Motivo: obrigatório (mín. 3 letras) para recusar; opcional nas outras; até 300. */
export function conferirMotivo(a: AcaoRisco, motivo: string): string | null {
  const m = motivo.trim();
  if (m.length > 300) return "O motivo pode ter até 300 caracteres.";
  if (exigeMotivo(a) && m.length < 3) return "Escreva o motivo da recusa (fica no histórico e na auditoria).";
  return null;
}

/** Aprovado antes de pagar: no pagamento, passa direto se a nota não subiu além da que foi aprovada. */
export const liberadoNoPagamento = (notaNova: number, liberadoAte: number | null) => liberadoAte !== null && notaNova <= liberadoAte;

/** Minutos que o pedido esperou na fila (desde que entrou até a decisão), nunca negativo. */
export const minutosDeEspera = (desde: Date, agora: Date) => Math.max(0, Math.round((agora.getTime() - desde.getTime()) / 60_000));

/* ---------------------------------------------------------------- documento com selfie */

/** Validade do link do documento. TODO(confirmar): prazo com a loja. */
export const HORAS_LINK_DOCUMENTO = 72;
/** Fotos apagadas este tempo depois da decisão (LGPD: só o necessário). TODO(confirmar): prazo com a loja/jurídico. */
export const DIAS_RETENCAO_DOCUMENTO = 90;
/** Sem decisão, as fotos somem este tempo depois de enviadas. */
export const DIAS_RETENCAO_SEM_DECISAO = 180;

export const FOTOS_DOCUMENTO = ["documento", "selfie"] as const;
export type FotoDocumento = (typeof FOTOS_DOCUMENTO)[number];
export const ROTULO_FOTO: Record<FotoDocumento, string> = { documento: "Foto do documento", selfie: "Selfie segurando o documento" };

export const MAX_BYTES_FOTO = 10 * 1024 * 1024;

export const STATUS_DOCUMENTO = ["pendente", "enviado", "aprovado", "recusado", "cancelado"] as const;
export type StatusDocumento = (typeof STATUS_DOCUMENTO)[number];
export const ROTULO_STATUS_DOCUMENTO: Record<StatusDocumento, string> = {
  pendente: "Aguardando o cliente",
  enviado: "Recebido, conferir",
  aprovado: "Conferido e aprovado",
  recusado: "Recusado",
  cancelado: "Link substituído",
};

/** O cliente ainda pode enviar (ou trocar) as fotos? */
export function podeEnviarDocumento(d: { status: string; expiraEm: Date }, agora: Date): { ok: true } | { ok: false; motivo: string } {
  if (d.status !== "pendente" && d.status !== "enviado") return { ok: false, motivo: "Este link não está mais ativo. Se precisar, fale com a gente no WhatsApp." };
  if (d.expiraEm.getTime() <= agora.getTime()) return { ok: false, motivo: "Este link venceu. Fale com a gente no WhatsApp que mandamos um novo." };
  return { ok: true };
}

/** Quando as fotos devem ser apagadas. */
export const dataParaApagar = (base: Date, decidido: boolean) => new Date(base.getTime() + (decidido ? DIAS_RETENCAO_DOCUMENTO : DIAS_RETENCAO_SEM_DECISAO) * 86_400_000);

/* ---------------------------------------------------------------- chargeback e relatório */

export const TIPOS_CHARGEBACK = ["chargeback", "fraude"] as const;
export type ChargebackTipo = (typeof TIPOS_CHARGEBACK)[number];
export const ROTULO_CHARGEBACK: Record<ChargebackTipo, string> = { chargeback: "Chargeback", fraude: "Fraude confirmada" };
export const SITUACOES_CHARGEBACK = ["em_disputa", "perdido", "ganho"] as const;
export type SituacaoChargeback = (typeof SITUACOES_CHARGEBACK)[number];
export const ROTULO_SITUACAO: Record<SituacaoChargeback, string> = { em_disputa: "Em disputa", perdido: "Perdido", ganho: "Contestado com sucesso" };

/** Regras que mais pontuaram num conjunto de pedidos (a última análise de cada um), da mais frequente para a menos. */
export function regrasMaisFrequentes(motivosPorPedido: { codigo: string; descricao: string; peso: number }[][], limite = 8) {
  const conta = new Map<string, { codigo: string; descricao: string; pedidos: number }>();
  for (const motivos of motivosPorPedido)
    for (const m of new Map(motivos.filter((x) => x.peso > 0).map((x) => [x.codigo, x])).values()) {
      const c = conta.get(m.codigo) ?? { codigo: m.codigo, descricao: m.descricao, pedidos: 0 };
      c.pedidos++;
      conta.set(m.codigo, c);
    }
  return [...conta.values()].sort((a, b) => b.pedidos - a.pedidos || a.descricao.localeCompare(b.descricao)).slice(0, limite);
}

/** Percentual inteiro, ou null sem base. */
export const percentual = (parte: number, total: number) => (total > 0 ? Math.round((parte / total) * 100) : null);
