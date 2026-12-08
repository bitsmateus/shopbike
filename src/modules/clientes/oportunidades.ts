/*
 * Segmentos de oportunidade da base de clientes (quem chamar, com qual objetivo).
 * Regras puras sobre pedidos pagos, total gasto, última compra e aniversário.
 * O painel lê os números do banco (painel.ts) e aplica estas regras.
 */

/** Situações em que o pedido conta como compra (entra em pedidos, total gasto e última compra). */
export const STATUS_COMPRA = ["pago", "em_separacao", "faturado", "autorizado", "enviado", "entregue"] as const;

export type ClienteBase = {
  pedidos: number; // pedidos pagos
  totalGasto: number; // centavos
  ultimaCompra: Date | null;
  nascimento: string | null; // AAAA-MM-DD
};

export type Segmento = "top" | "recorrentes" | "sumidos" | "umaCompra" | "novos" | "ticketAlto" | "aniversariantes";

/** Critérios em um lugar só (a tela mostra estes números ao lado de cada filtro). */
export const CRITERIOS = {
  topPercentual: 0.2, // os 20% que mais gastaram
  recorrenteMinPedidos: 2,
  sumidoDias: 60, // recorrente sem comprar há 60 dias ou mais
  umaCompraDias: 30, // comprou uma vez e já faz mais de 30 dias
  novoDias: 30, // primeira compra nos últimos 30 dias
  ticketAlto: 300_000, // ticket médio a partir de R$ 3.000
} as const;

export const SEGMENTOS: { id: Segmento; titulo: string; criterio: string; acao: string }[] = [
  { id: "top", titulo: "Top compradores", criterio: "Os 20% que mais gastaram na loja", acao: "Atendimento próximo: avisar primeiro de lançamentos e seminovas, convite para eventos e pedais." },
  { id: "recorrentes", titulo: "Recorrentes", criterio: "Compraram 2 vezes ou mais", acao: "Fidelizar: lembrete de revisão na oficina, peças de reposição e acessórios da bike que já têm." },
  { id: "sumidos", titulo: "Sumidos", criterio: "Recorrentes sem comprar há 60 dias ou mais", acao: "Reativar antes de perder: mensagem pessoal do vendedor com uma oferta ou revisão com desconto." },
  { id: "umaCompra", titulo: "Só uma compra", criterio: "Compraram uma vez, há mais de 30 dias", acao: "Buscar a segunda compra: acessórios para a bike que levaram ou cupom de volta." },
  { id: "novos", titulo: "Novos", criterio: "Primeira compra nos últimos 30 dias", acao: "Boas-vindas: confirmar se a bike está regulada, agendar a revisão de 30 dias e pedir avaliação." },
  { id: "ticketAlto", titulo: "Ticket alto", criterio: "Ticket médio a partir de R$ 3.000", acao: "Bom público para bikes acima de R$ 5.000, upgrades e elétricas, em até 21x." },
  { id: "aniversariantes", titulo: "Aniversariantes do mês", criterio: "Fazem aniversário neste mês", acao: "Mensagem de parabéns com um cupom de aniversário." },
];
export const ehSegmento = (v: string): v is Segmento => SEGMENTOS.some((s) => s.id === v);

const FUSO = "America/Sao_Paulo";
const DIA = 86_400_000;

/** Dia e mês de hoje no horário de Brasília (o servidor roda em UTC). */
export function diaMesHoje(hoje: Date): { dia: number; mes: number; ano: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: FUSO, day: "numeric", month: "numeric", year: "numeric" }).formatToParts(hoje).map((x) => [x.type, x.value]));
  return { dia: Number(p.day), mes: Number(p.month), ano: Number(p.year) };
}

export const diasSemComprar = (c: Pick<ClienteBase, "ultimaCompra">, hoje: Date) => (c.ultimaCompra ? Math.max(0, Math.floor((hoje.getTime() - c.ultimaCompra.getTime()) / DIA)) : null);
export const ticketMedio = (c: Pick<ClienteBase, "pedidos" | "totalGasto">) => (c.pedidos ? Math.round(c.totalGasto / c.pedidos) : 0);

/** Menor total gasto que ainda entra no "top" (os 20% que mais gastaram, só quem gastou algo). */
export function limiteTop(totais: number[]): number {
  const positivos = totais.filter((t) => t > 0).sort((a, b) => b - a);
  if (!positivos.length) return Infinity;
  const n = Math.max(1, Math.ceil(totais.length * CRITERIOS.topPercentual));
  return positivos[Math.min(n, positivos.length) - 1];
}

/** Mês do aniversário (1 a 12) ou null. */
export const mesNascimento = (n: string | null) => (n && /^\d{4}-\d{2}-\d{2}$/.test(n) ? Number(n.slice(5, 7)) : null);

/** Faz aniversário de hoje até 6 dias à frente (horário de Brasília)? 29/02 conta como 28/02 em ano comum. */
export function aniversarioNaSemana(nascimento: string | null, hoje: Date): boolean {
  if (!nascimento || !/^\d{4}-\d{2}-\d{2}$/.test(nascimento)) return false;
  const { dia, mes, ano } = diaMesHoje(hoje);
  const base = Date.UTC(ano, mes - 1, dia);
  const m = Number(nascimento.slice(5, 7));
  const d = Number(nascimento.slice(8, 10));
  for (const a of [ano, ano + 1]) {
    const bissexto = (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
    const [mm, dd] = m === 2 && d === 29 && !bissexto ? [2, 28] : [m, d];
    const dif = (Date.UTC(a, mm - 1, dd) - base) / DIA;
    if (dif >= 0 && dif <= 6) return true;
  }
  return false;
}

/** Em quais segmentos o cliente está. `limite` vem de limiteTop() sobre a base inteira. */
export function segmentosDoCliente(c: ClienteBase, hoje: Date, limite: number): Segmento[] {
  const d = diasSemComprar(c, hoje);
  const s: Segmento[] = [];
  if (c.totalGasto > 0 && c.totalGasto >= limite) s.push("top");
  if (c.pedidos >= CRITERIOS.recorrenteMinPedidos) s.push("recorrentes");
  if (c.pedidos >= CRITERIOS.recorrenteMinPedidos && d !== null && d >= CRITERIOS.sumidoDias) s.push("sumidos");
  if (c.pedidos === 1 && d !== null && d > CRITERIOS.umaCompraDias) s.push("umaCompra");
  if (c.pedidos === 1 && d !== null && d <= CRITERIOS.novoDias) s.push("novos");
  if (ticketMedio(c) >= CRITERIOS.ticketAlto) s.push("ticketAlto");
  if (mesNascimento(c.nascimento) === diaMesHoje(hoje).mes) s.push("aniversariantes");
  return s;
}
