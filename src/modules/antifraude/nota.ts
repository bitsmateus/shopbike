/*
 * Nota de risco (0 a 100), seção 5.8 da especificação.
 * Base de 8 pontos; cada regra disparada soma (ou subtrai) o seu peso e grava o motivo.
 * Regras e pesos ficam na tabela regra_risco; base e faixas em configuracao "antifraude".
 * Os sinais detectados ficam guardados na análise: mudar um peso recalcula a nota sem detectar de novo.
 */

export type RegraRisco = {
  codigo: string;
  descricao: string;
  peso: number;
  ativa: boolean;
  /** Valor da regra, quando ela tem um (ex.: R$ 3.000 da primeira compra alta, em centavos). */
  parametro?: number | null;
};

/** Um sinal detectado num pedido, com o detalhe que explica o ponto (sem dado de cartão). */
export type Sinal = { codigo: string; detalhe?: string };
export type Motivo = { codigo: string; descricao: string; peso: number; detalhe?: string };

export const BASE_NOTA = 8;

export const FAIXAS = { aprova: 29, revisao: 59 } as const; // 0–29 aprova, 30–59 revisão, 60+ bloqueia

/** Base e limites das faixas (editáveis no painel). */
export type ConfigRisco = { base: number; aprova: number; revisao: number };
export const CONFIG_RISCO_PADRAO: ConfigRisco = { base: BASE_NOTA, aprova: FAIXAS.aprova, revisao: FAIXAS.revisao };

export const REGRAS_PADRAO: RegraRisco[] = [
  { codigo: "lista_bloqueio", descricao: "Dado em lista de bloqueio (CPF, e-mail, telefone, endereço, aparelho, cartão)", peso: 60, ativa: true },
  { codigo: "titular_diferente", descricao: "Titular do cartão diferente do comprador", peso: 25, ativa: true },
  { codigo: "muitos_cartoes", descricao: "Mais de 2 cartões tentados no mesmo pedido ou aparelho", peso: 25, ativa: true },
  { codigo: "pix_cpf_diferente", descricao: "Pix pago por CPF diferente do comprador", peso: 30, ativa: true },
  { codigo: "endereco_compartilhado", descricao: "Endereço de entrega usado por outros CPFs", peso: 20, ativa: true },
  { codigo: "primeira_compra_alta", descricao: "Primeira compra acima de R$ 3.000", peso: 15, ativa: true, parametro: 300_000 },
  { codigo: "estado_diferente", descricao: "Acesso de um estado e entrega em outro", peso: 15, ativa: true },
  { codigo: "vpn_proxy", descricao: "Acesso por VPN ou proxy", peso: 15, ativa: true },
  // Sinais do próprio e-mail (antifraude/email.ts). Não pune cliente novo; decisão de 04/12/2026.
  // Pesos e faixas mantidos na virada e ajustados com os pedidos reais pelo painel (decisão de 10/12/2026).
  { codigo: "email_descartavel", descricao: "E-mail de provedor descartável", peso: 20, ativa: true },
  { codigo: "email_gerado", descricao: "E-mail com cara de gerado (números ou letras aleatórias)", peso: 10, ativa: true },
  { codigo: "email_nome_diferente", descricao: "E-mail não lembra o nome do comprador", peso: 5, ativa: true },
  { codigo: "autenticado_3ds", descricao: "Compra autenticada no banco (3DS)", peso: -30, ativa: true },
  { codigo: "cliente_recorrente", descricao: "Cliente com compras anteriores sem problema", peso: -15, ativa: true },
];

/**
 * Regras que ainda não têm de onde tirar o sinal: aparecem no painel, mas não disparam.
 * Saem daqui quando o passo correspondente entrar.
 */
export const REGRAS_PENDENTES: Record<string, string> = {
  titular_diferente: "Entra com o pagamento por cartão (Passo 17).",
  muitos_cartoes: "Entra com o pagamento por cartão (Passo 17).",
  autenticado_3ds: "Entra com o pagamento por cartão (Passo 17).",
  pix_cpf_diferente: "Entra com o Pix (Passo 18).",
  // Sem serviço pago (bureau, IP/VPN) na virada (decisão de 10/12/2026); volta a avaliar com os pedidos reais.
  estado_diferente: "Precisa de uma base de localização de IP (a definir).",
  vpn_proxy: "Precisa de uma base de detecção de VPN e proxy (a definir).",
};

export type Faixa = "aprova" | "revisao" | "bloqueia";
export const ROTULO_FAIXA: Record<Faixa, string> = { aprova: "Aprovado", revisao: "Revisão", bloqueia: "Bloqueio" };

export function calcularNota(disparadas: (string | Sinal)[], regras: RegraRisco[] = REGRAS_PADRAO, config: ConfigRisco = CONFIG_RISCO_PADRAO) {
  const sinais = disparadas.map((d) => (typeof d === "string" ? { codigo: d } : d));
  const motivos: Motivo[] = [];
  for (const r of regras) {
    if (!r.ativa) continue;
    const s = sinais.find((x) => x.codigo === r.codigo);
    if (s) motivos.push({ codigo: r.codigo, descricao: r.descricao, peso: r.peso, ...(s.detalhe ? { detalhe: s.detalhe } : {}) });
  }
  const bruta = motivos.reduce((s, m) => s + m.peso, config.base);
  const nota = Math.max(0, Math.min(100, bruta));
  return { nota, faixa: faixaDaNota(nota, config), motivos };
}

export function faixaDaNota(nota: number, config: Pick<ConfigRisco, "aprova" | "revisao"> = FAIXAS): Faixa {
  if (nota <= config.aprova) return "aprova";
  if (nota <= config.revisao) return "revisao";
  return "bloqueia";
}

/** Faixas válidas: 0 ≤ aprova < revisão < 100 e base entre 0 e 50. */
export function configValida(c: ConfigRisco): string | null {
  if (![c.base, c.aprova, c.revisao].every(Number.isInteger)) return "Use números inteiros.";
  if (c.base < 0 || c.base > 50) return "A base vai de 0 a 50.";
  if (c.aprova < 0 || c.aprova >= c.revisao) return "O limite de aprovação precisa ser menor que o de revisão.";
  if (c.revisao >= 100) return "O limite de revisão precisa ser menor que 100.";
  return null;
}
