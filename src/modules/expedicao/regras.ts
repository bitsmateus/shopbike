/*
 * Regras da expedição (Passo 22), funções puras. Fluxo (ESPECIFICACAO §5.9):
 * pago → em separação → faturado (NF) → etiqueta/pronto → enviado (rastreio) → entregue.
 * Retirada na loja: faturado → pronto para retirada → entregue ao titular (sem etiqueta nem rastreio).
 * Sem a API dos Correios, o código de rastreio é digitado ao despachar e a entrega é marcada à mão.
 * Nota fiscal: a equipe emite na Bruning e digita o número aqui. Vale também com o envio de vendas ligado:
 * a API da Bruning não devolve número, chave nem XML da NF-e (confirmado pela Bruning em 17/12/2026).
 */
import type { StatusPedido } from "@/modules/pedidos";

export const ETAPAS = ["Separar", "Aguardando NF", "Etiqueta", "Pronto", "Enviado"] as const;
export type Etapa = (typeof ETAPAS)[number];

export const ACOES_EXPEDICAO = ["separar", "nf", "pronto", "despachar", "entregar"] as const;
export type AcaoExpedicao = (typeof ACOES_EXPEDICAO)[number];

/** Enviados ficam no quadro por estes dias (depois, só na lista de pedidos). */
export const DIAS_ENVIADOS_NO_QUADRO = 7;

export type EstadoExpedicao = {
  status: StatusPedido;
  /** frete "retirada" */
  retirada: boolean;
  prontoEm: Date | string | null;
  /** dado ligado na lista de bloqueio depois do pagamento, sem liberação do antifraude */
  retido?: boolean;
};

/** Em que coluna o pedido aparece (null = fora do quadro). */
export function etapaDoPedido(e: EstadoExpedicao): Etapa | null {
  switch (e.status) {
    case "pago":
      return "Separar";
    case "em_separacao":
      return "Aguardando NF";
    case "faturado":
      return e.prontoEm ? "Pronto" : "Etiqueta";
    case "enviado":
      return e.retirada ? null : "Enviado";
    default:
      return null;
  }
}

/** Ações que valem agora para o pedido, na ordem do fluxo. */
export function acoesDoPedido(e: EstadoExpedicao): AcaoExpedicao[] {
  if (e.retido) return [];
  switch (e.status) {
    case "pago":
      return ["separar", "nf"];
    case "em_separacao":
      return ["nf"];
    case "faturado":
      if (e.retirada) return e.prontoEm ? ["entregar"] : ["pronto"];
      return e.prontoEm ? ["despachar"] : ["pronto", "despachar"];
    case "enviado":
      return e.retirada ? [] : ["entregar"];
    default:
      return [];
  }
}

export function podeFazer(e: EstadoExpedicao, a: AcaoExpedicao): string | null {
  if (e.retido) return "Retido: um dado do pedido entrou na lista de bloqueio depois do pagamento. O antifraude precisa liberar antes.";
  if (acoesDoPedido(e).includes(a)) return null;
  if (a === "despachar" && e.retirada) return "Retirada na loja não é despachada: marque como entregue ao titular.";
  if ((a === "pronto" || a === "despachar") && (e.status === "pago" || e.status === "em_separacao")) return "Falta a nota fiscal.";
  return "Esta ação não vale para o pedido agora.";
}

/** Status do pedido depois da ação. */
export function statusDepois(e: EstadoExpedicao, a: AcaoExpedicao): StatusPedido {
  if (a === "separar") return "em_separacao";
  if (a === "nf") return "faturado";
  if (a === "despachar") return "enviado";
  if (a === "entregar") return "entregue";
  return e.status;
}

/** Ação que o card mostra como botão principal (as que pedem dados abrem a ficha). */
export const ROTULO_ACAO: Record<AcaoExpedicao, string> = {
  separar: "Marcar separado",
  nf: "Informar nota fiscal",
  pronto: "Marcar pronto",
  despachar: "Despachar",
  entregar: "Marcar entregue",
};

export function rotuloAcao(a: AcaoExpedicao, retirada: boolean) {
  if (retirada && a === "pronto") return "Pronto para retirada";
  if (retirada && a === "entregar") return "Entregue ao titular";
  return ROTULO_ACAO[a];
}

export const acaoPedeDados = (a: AcaoExpedicao) => a === "nf" || a === "despachar";

/* ---------------------------------------------------------------- dados digitados */

/** Número da NF-e: até 9 dígitos (o número da nota, sem série). Aceita ponto e espaço; letra é erro de digitação. */
export function normalizarNf(v: string): string | null {
  if (/[^\d.\s]/.test(v ?? "")) return null;
  const d = (v ?? "").replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  return /^\d{1,9}$/.test(d) ? d : null;
}

export const ehCorreios = (servico: string) => /correios|pac|sedex/i.test(servico ?? "");

/** Código dos Correios: 2 letras, 9 dígitos, 2 letras (ex.: AB123456789BR). */
export const CODIGO_CORREIOS = /^[A-Z]{2}\d{9}[A-Z]{2}$/;

/**
 * Código de rastreio ou minuta. Correios: o formato oficial. Transportadora ou entrega própria:
 * letras, números, espaço, ponto, barra e hífen, de 3 a 40.
 */
export function normalizarCodigo(v: string, transportadora: string): { ok: true; codigo: string } | { ok: false; erro: string } {
  const c = (v ?? "").trim().replace(/\s+/g, " ").toUpperCase();
  if (ehCorreios(transportadora)) {
    const s = c.replace(/\s/g, "");
    return CODIGO_CORREIOS.test(s) ? { ok: true, codigo: s } : { ok: false, erro: "Código dos Correios: 2 letras, 9 números e 2 letras (ex.: AB123456789BR)." };
  }
  return /^[A-Z0-9][A-Z0-9 ./-]{1,38}[A-Z0-9]$/.test(c) ? { ok: true, codigo: c } : { ok: false, erro: "Informe o número da minuta ou do rastreio (3 a 40 letras e números)." };
}

export function normalizarTransportadora(v: string): string | null {
  const t = (v ?? "").trim().replace(/\s+/g, " ");
  return t.length >= 2 && t.length <= 60 ? t : null;
}

/** Onde o cliente acompanha. Só os Correios têm página pública conhecida. */
export function linkRastreio(transportadora: string | null, codigo: string | null): string | null {
  if (!transportadora || !codigo) return null;
  return ehCorreios(transportadora) && CODIGO_CORREIOS.test(codigo) ? "https://rastreamento.correios.com.br/app/index.php" : null;
}

/** Texto do histórico do pedido para cada ação. */
export function motivoHistorico(a: AcaoExpedicao, d: { nf?: string; transportadora?: string; codigo?: string; retirada: boolean }): string {
  switch (a) {
    case "separar":
      return "Separado na expedição";
    case "nf":
      return `Nota fiscal ${d.nf} informada no painel`;
    case "pronto":
      return d.retirada ? "Pronto para retirada na loja" : "Etiqueta impressa, pronto para despachar";
    case "despachar":
      return `Despachado por ${d.transportadora} (${ehCorreios(d.transportadora ?? "") ? "rastreio" : "minuta"} ${d.codigo})`;
    case "entregar":
      return d.retirada ? "Retirado na loja pelo titular" : "Entrega confirmada no painel";
  }
}
