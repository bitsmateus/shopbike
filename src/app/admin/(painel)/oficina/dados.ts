/*
 * Oficina (prévia). Fora do componente client para a página do servidor também ler.
 * Serviços: configuração padrão (duração em minutos e preço em centavos; 0 = cortesia).
 * Agenda e lembretes ainda não têm tabela: começam vazios.
 * TODO(roteiro): agenda e lembretes lendo o banco; lembretes pelo WhatsApp entram no Passo 24 (docs/ROTEIRO.md).
 */
export const servicos = [
  { nome: "Revisão completa", min: 90, preco: 18_900 },
  { nome: "Revisão de suspensão", min: 120, preco: 24_900 },
  { nome: "Sangria de freio", min: 40, preco: 7_900 },
  { nome: "Montagem", min: 90, preco: 14_900 },
  { nome: "Bike fit", min: 90, preco: 29_000 },
  { nome: "Revisão de 30 dias", min: 60, preco: 0 },
  { nome: "Vistoria de bike usada", min: 45, preco: 0 },
] as const;
export type Servico = (typeof servicos)[number]["nome"];

export type Origem = "Site" | "WhatsApp" | "Loja";
/** `dia` é o rótulo do dia na semana exibida (ex.: "Seg 7"), como em `Semana.dias`. */
export type Agendamento = { dia: string; inicio: string; servico: Servico; qtd?: number; cliente: string; clienteId?: string; bike: string; origem: Origem; confirmado: boolean };
export type Lembrete = { cliente: string; clienteId?: string; bike: string; prazo: "30 dias" | "180 dias"; status: "Agendou" | "Enviado" | "Sem resposta" };

export const ABRE = 8 * 60;
export const FECHA = 18 * 60;
export const PX_MIN = 0.9; // altura por minuto

export const agenda: Agendamento[] = [];
export const lembretes: Lembrete[] = [];

/* Semana exibida na agenda (segunda a sábado), calculada no horário de Brasília (UTC-3, sem horário de verão). */
export type Semana = {
  dias: { rotulo: string; data: string }[];
  /** rótulo do dia de hoje, ou null no domingo (a agenda mostra a semana que começa amanhã) */
  hoje: string | null;
  /** hora atual "HH:MM", ou null fora do horário da oficina */
  agora: string | null;
  titulo: string;
};

const SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const DIA_MS = 86_400_000;
const p2 = (n: number) => String(n).padStart(2, "0");

export function semanaDe(instante: Date): Semana {
  // "relógio de Brasília" lido com os getters UTC
  const br = new Date(instante.getTime() - 3 * 60 * 60_000);
  const dow = br.getUTCDay();
  const meiaNoite = Date.UTC(br.getUTCFullYear(), br.getUTCMonth(), br.getUTCDate());
  const segunda = dow === 0 ? meiaNoite + DIA_MS : meiaNoite - (dow - 1) * DIA_MS;

  const datas = Array.from({ length: 6 }, (_, i) => new Date(segunda + i * DIA_MS));
  const dias = datas.map((d) => ({ rotulo: `${SEMANA[d.getUTCDay()]} ${d.getUTCDate()}`, data: `${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)}` }));

  const ini = datas[0];
  const fim = datas[5];
  const titulo =
    ini.getUTCMonth() === fim.getUTCMonth()
      ? `${ini.getUTCDate()} a ${fim.getUTCDate()} de ${MESES[fim.getUTCMonth()]}`
      : `${ini.getUTCDate()} de ${MESES[ini.getUTCMonth()]} a ${fim.getUTCDate()} de ${MESES[fim.getUTCMonth()]}`;

  const hoje = dow === 0 ? null : dias[dow - 1].rotulo;
  const min = br.getUTCHours() * 60 + br.getUTCMinutes();
  const agora = hoje && min >= ABRE && min <= FECHA ? `${p2(br.getUTCHours())}:${p2(br.getUTCMinutes())}` : null;

  return { dias, hoje, agora, titulo };
}
