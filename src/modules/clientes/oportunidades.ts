/*
 * Segmentos de oportunidade da base de clientes (quem chamar, com qual objetivo).
 * Regras puras sobre pedidos, total gasto, última compra e aniversário.
 * TODO(etapa1): calcular no Postgres a partir dos pedidos pagos (e manter os mesmos critérios).
 */

export type ClienteBase = {
  pedidos: number;
  totalGasto: number; // centavos
  ultimaCompra: string; // dd/mm/aaaa
  aniversario: string; // dd/mm ou "—"
  marketing: boolean;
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

const dia = (d: string) => {
  const [dd, mm, aa] = d.split("/").map(Number);
  return Math.floor(Date.UTC(aa, mm - 1, dd) / 86_400_000);
};

export const diasSemComprar = (c: ClienteBase, hoje: Date) => Math.max(0, Math.floor(hoje.getTime() / 86_400_000) - dia(c.ultimaCompra));
export const ticketMedio = (c: ClienteBase) => (c.pedidos ? Math.round(c.totalGasto / c.pedidos) : 0);

/** Em quais segmentos cada cliente está. O "top" depende da base inteira, por isso recebe a lista. */
export function segmentosDaBase<T extends ClienteBase>(base: T[], hoje: Date): Map<T, Segmento[]> {
  const ordenado = [...base].sort((a, b) => b.totalGasto - a.totalGasto);
  const nTop = Math.max(1, Math.ceil(base.length * CRITERIOS.topPercentual));
  const top = new Set(ordenado.slice(0, nTop).filter((c) => c.totalGasto > 0));
  const mes = hoje.getUTCMonth() + 1;
  const mapa = new Map<T, Segmento[]>();
  for (const c of base) {
    const d = diasSemComprar(c, hoje);
    const s: Segmento[] = [];
    if (top.has(c)) s.push("top");
    if (c.pedidos >= CRITERIOS.recorrenteMinPedidos) s.push("recorrentes");
    if (c.pedidos >= CRITERIOS.recorrenteMinPedidos && d >= CRITERIOS.sumidoDias) s.push("sumidos");
    if (c.pedidos === 1 && d > CRITERIOS.umaCompraDias) s.push("umaCompra");
    if (c.pedidos === 1 && d <= CRITERIOS.novoDias) s.push("novos");
    if (ticketMedio(c) >= CRITERIOS.ticketAlto) s.push("ticketAlto");
    if (/^\d{2}\/\d{2}$/.test(c.aniversario) && Number(c.aniversario.slice(3)) === mes) s.push("aniversariantes");
    mapa.set(c, s);
  }
  return mapa;
}
