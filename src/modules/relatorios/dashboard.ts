/*
 * Números da Visão geral (dashboard), calculados sobre a mesma base dos relatórios (Passo 26).
 * Função pura: o mês corrente até hoje, comparado com os mesmos dias do mês anterior.
 */
import { partes, valida, type Base, type VendaR } from "./dados";
import { noIntervalo, resolverPeriodo } from "./periodo";

export type KpiDashboard = { rotulo: string; valor: number; tipo: "dinheiro" | "numero" | "pct"; variacao: number };

const soma = (vs: VendaR[]) => vs.reduce((s, v) => s + v.total, 0);
/** Variação em % (0 quando não havia base para comparar). */
const variacao = (agora: number, antes: number) => (antes ? Math.round(((agora - antes) / antes) * 1000) / 10 : 0);

export function resumoDashboard(b: Base) {
  const per = resolverPeriodo({ periodo: "mes" }, b.hoje, b.inicio);
  const doMes = b.vendas.filter((v) => valida(v) && noIntervalo(v.dia, per));
  const antes = b.vendas.filter((v) => valida(v) && noIntervalo(v.dia, per.anterior));
  const total = soma(doMes);
  const totalAntes = soma(antes);
  const ticket = doMes.length ? Math.round(total / doMes.length) : 0;
  const ticketAntes = antes.length ? Math.round(totalAntes / antes.length) : 0;
  const novos = doMes.filter((v) => v.clienteNovo).length;
  const novosAntes = antes.filter((v) => v.clienteNovo).length;

  const { ano, mes, dia: diaHoje } = partes(b.hoje);
  const diasNoMes = new Date(Date.UTC(ano, mes, 0)).getUTCDate();

  const serie = Array.from({ length: diaHoje }, (_, k) => ({ dia: k + 1, site: 0, link: 0, ia: 0 }));
  for (const v of doMes) {
    const d = serie[v.dia - per.de];
    if (!d) continue;
    if (v.canal === "Link do vendedor") d.link += v.total;
    else if (v.canal === "IA no WhatsApp") d.ia += v.total;
    else d.site += v.total;
  }

  const canais = (["Site", "Link do vendedor", "IA no WhatsApp"] as const).map((c) => {
    const g = doMes.filter((v) => v.canal === c);
    return { canal: c, valor: soma(g), pedidos: g.length };
  });

  const vend = new Map<string, { nome: string; vendas: number; pedidos: number }>();
  for (const v of doMes) {
    if (!v.vendedor) continue;
    const g = vend.get(v.vendedor) ?? { nome: v.vendedor, vendas: 0, pedidos: 0 };
    g.vendas += v.total;
    g.pedidos++;
    vend.set(v.vendedor, g);
  }

  // mais vendidos: unidades nos últimos 30 dias
  const ult30 = { de: b.hoje - 29, ate: b.hoje };
  const qtd = new Map<string, { nome: string; qtd: number }>();
  for (const v of b.vendas)
    if (valida(v) && noIntervalo(v.dia, ult30))
      for (const it of v.itens) {
        const g = qtd.get(it.produtoId) ?? { nome: it.nome, qtd: 0 };
        g.qtd += it.qtd;
        qtd.set(it.produtoId, g);
      }

  return {
    kpis: [
      { rotulo: "Vendas", valor: total, tipo: "dinheiro", variacao: variacao(total, totalAntes) },
      { rotulo: "Pedidos pagos", valor: doMes.length, tipo: "numero", variacao: variacao(doMes.length, antes.length) },
      { rotulo: "Ticket médio", valor: ticket, tipo: "dinheiro", variacao: variacao(ticket, ticketAntes) },
      { rotulo: "Clientes novos", valor: novos, tipo: "numero", variacao: variacao(novos, novosAntes) },
    ] satisfies KpiDashboard[],
    /** projeção do mês no ritmo de hoje */
    projecaoMes: Math.round((total / diaHoje) * diasNoMes),
    serie,
    canais,
    equipe: [...vend.values()].sort((a, b) => b.vendas - a.vendas).slice(0, 5),
    maisVendidos: [...qtd.values()].sort((a, b) => b.qtd - a.qtd).slice(0, 5),
  };
}
