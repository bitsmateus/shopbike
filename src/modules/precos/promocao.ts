/*
 * Promoção e reajuste em massa (regras puras). Valores em centavos, percentuais inteiros.
 * O preço base do produto (preco_centavos) é o preço normal; a promoção guarda o preço promocional
 * calculado no momento de aplicar, com início e fim. Nenhuma tarefa agendada: o preço que vale é
 * calculado na hora da leitura (precoVigente).
 */

export type Desconto = { tipo: "percentual" | "valor"; valor: number };
export type Reajuste = Desconto & { direcao: "aumentar" | "reduzir" };

export const DESCONTO_MAXIMO_PCT = 90;
export const REAJUSTE_MAXIMO_PCT = 100;

/** Preço depois do desconto, ou null se o desconto zera o preço. */
export function precoComDesconto(base: number, d: Desconto): number | null {
  const novo = d.tipo === "percentual" ? Math.round((base * (100 - d.valor)) / 100) : base - d.valor;
  return novo > 0 ? novo : null;
}

export function precoReajustado(base: number, r: Reajuste): number | null {
  const sinal = r.direcao === "aumentar" ? 1 : -1;
  const novo = r.tipo === "percentual" ? Math.round((base * (100 + sinal * r.valor)) / 100) : base + sinal * r.valor;
  return novo > 0 ? novo : null;
}

export function conferirDesconto(d: Desconto, maximoPct = DESCONTO_MAXIMO_PCT): string | null {
  if (!Number.isInteger(d.valor) || d.valor <= 0) return "Informe um valor maior que zero.";
  if (d.tipo === "percentual" && d.valor > maximoPct) return `Percentual até ${maximoPct}%.`;
  return null;
}

export type PromocaoAtiva = { precoPromocionalCentavos: number; inicio: Date; fim: Date; cancelada: boolean };

export function promocaoValendo(p: PromocaoAtiva, agora: Date) {
  return !p.cancelada && p.inicio <= agora && agora < p.fim;
}

/**
 * Preço que o cliente vê agora. Com promoção valendo (e mais barata que o preço base), o "de" passa
 * a ser o preço base. Sem promoção, o "de" é o do cadastro, só se for maior que o preço.
 */
export function precoVigente(p: { precoCentavos: number; precoDeCentavos: number | null }, promo: PromocaoAtiva | null, agora: Date) {
  if (promo && promocaoValendo(promo, agora) && promo.precoPromocionalCentavos < p.precoCentavos)
    return { precoCentavos: promo.precoPromocionalCentavos, precoDeCentavos: p.precoCentavos, emPromocao: true, fim: promo.fim };
  return { precoCentavos: p.precoCentavos, precoDeCentavos: p.precoDeCentavos && p.precoDeCentavos > p.precoCentavos ? p.precoDeCentavos : null, emPromocao: false, fim: null };
}

export type SituacaoItem = "ok" | "sem_desconto" | "promo_mais_forte" | "erp" | "invalido";

export const ROTULO_SITUACAO: Record<SituacaoItem, string> = {
  ok: "Entra",
  sem_desconto: "Fica de fora: o novo preço não é menor que o de hoje",
  promo_mais_forte: "Fica de fora: já está numa promoção com preço menor",
  erp: "Fica de fora: o preço vem da Bruning",
  invalido: "Fica de fora: o preço ficaria zero ou negativo",
};

/** Cada produto da prévia: promoção nunca sobe preço nem troca uma promoção melhor; reajuste não mexe em produto da Bruning. */
export function situacaoPromocao(base: number, precoHoje: number, emPromocao: boolean, d: Desconto): { novo: number | null; situacao: SituacaoItem } {
  const novo = precoComDesconto(base, d);
  if (novo === null) return { novo, situacao: "invalido" };
  if (novo >= base) return { novo, situacao: "sem_desconto" };
  if (emPromocao && novo >= precoHoje) return { novo, situacao: "promo_mais_forte" };
  return { novo, situacao: "ok" };
}

export function situacaoReajuste(base: number, doErp: boolean, r: Reajuste): { novo: number | null; situacao: SituacaoItem } {
  if (doErp) return { novo: null, situacao: "erp" };
  const novo = precoReajustado(base, r);
  if (novo === null) return { novo, situacao: "invalido" };
  return { novo, situacao: novo === base ? "sem_desconto" : "ok" };
}

export type StatusPromocao = "agendada" | "ativa" | "encerrada" | "cancelada";

export function statusPromocao(p: { inicio: Date; fim: Date; canceladaEm: Date | null }, agora: Date): StatusPromocao {
  // encerrada antes da hora (já tinha começado) é "encerrada"; antes de começar, "cancelada"
  if (p.canceladaEm) return p.canceladaEm > p.inicio ? "encerrada" : "cancelada";
  if (agora < p.inicio) return "agendada";
  if (agora >= p.fim) return "encerrada";
  return "ativa";
}

/**
 * Datas do formulário (AAAA-MM-DD, horário de Brasília): começa às 00:00 do início e acaba
 * às 23:59:59 do fim (guardado como 00:00 do dia seguinte).
 */
export function periodoDeDatas(inicio: string, fim: string): { inicio: Date; fim: Date } | null {
  const ok = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00-03:00`));
  if (!ok(inicio) || !ok(fim)) return null;
  const i = new Date(`${inicio}T00:00:00-03:00`);
  const f = new Date(new Date(`${fim}T00:00:00-03:00`).getTime() + 24 * 3600_000);
  return f > i ? { inicio: i, fim: f } : null;
}
