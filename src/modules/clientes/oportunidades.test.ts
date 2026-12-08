import { describe, expect, it } from "vitest";
import { aniversarioNaSemana, diaMesHoje, diasSemComprar, limiteTop, segmentosDoCliente, ticketMedio } from "./oportunidades";

// 10/06/2026 12:00 em Brasília
const HOJE = new Date("2026-06-10T15:00:00Z");
const diasAtras = (n: number) => new Date(HOJE.getTime() - n * 86_400_000);

describe("oportunidades", () => {
  it("top: os 20% que mais gastaram, sem contar quem nunca comprou", () => {
    // 10 clientes → top = 2 maiores
    expect(limiteTop([100, 900, 500, 0, 0, 300, 800, 50, 0, 10])).toBe(800);
    expect(limiteTop([0, 0, 0])).toBe(Infinity);
    // base pequena: pelo menos 1
    expect(limiteTop([70, 20])).toBe(70);
  });

  it("recorrente, sumido, uma compra, novo e ticket alto", () => {
    const seg = (pedidos: number, total: number, dias: number | null) => segmentosDoCliente({ pedidos, totalGasto: total, ultimaCompra: dias === null ? null : diasAtras(dias), nascimento: null }, HOJE, Infinity);
    expect(seg(3, 30_000, 10)).toEqual(["recorrentes"]);
    expect(seg(2, 30_000, 60)).toEqual(["recorrentes", "sumidos"]);
    expect(seg(1, 30_000, 31)).toEqual(["umaCompra"]);
    expect(seg(1, 30_000, 30)).toEqual(["novos"]);
    expect(seg(1, 400_000, 5)).toEqual(["novos", "ticketAlto"]);
    expect(seg(0, 0, null)).toEqual([]);
  });

  it("top pelo limite da base; aniversariante do mês pelo horário de Brasília", () => {
    expect(segmentosDoCliente({ pedidos: 1, totalGasto: 800, ultimaCompra: diasAtras(1), nascimento: "1990-06-30" }, HOJE, 800)).toEqual(["top", "novos", "aniversariantes"]);
    // 01/07 00:30 em UTC ainda é 30/06 em Brasília
    const virada = new Date("2026-07-01T00:30:00Z");
    expect(diaMesHoje(virada)).toEqual({ dia: 30, mes: 6, ano: 2026 });
    expect(segmentosDoCliente({ pedidos: 0, totalGasto: 0, ultimaCompra: null, nascimento: "1990-06-02" }, virada, Infinity)).toEqual(["aniversariantes"]);
  });

  it("aniversário nos próximos 7 dias, inclusive na virada do ano e em 29/02", () => {
    expect(aniversarioNaSemana("1985-06-10", HOJE)).toBe(true);
    expect(aniversarioNaSemana("1985-06-16", HOJE)).toBe(true);
    expect(aniversarioNaSemana("1985-06-17", HOJE)).toBe(false);
    expect(aniversarioNaSemana("1985-06-09", HOJE)).toBe(false);
    expect(aniversarioNaSemana("1985-01-02", new Date("2026-12-29T15:00:00Z"))).toBe(true);
    expect(aniversarioNaSemana("2000-02-29", new Date("2027-02-25T15:00:00Z"))).toBe(true);
    expect(aniversarioNaSemana(null, HOJE)).toBe(false);
  });

  it("dias sem comprar e ticket médio", () => {
    expect(diasSemComprar({ ultimaCompra: diasAtras(12) }, HOJE)).toBe(12);
    expect(diasSemComprar({ ultimaCompra: null }, HOJE)).toBeNull();
    expect(ticketMedio({ pedidos: 3, totalGasto: 1000 })).toBe(333);
    expect(ticketMedio({ pedidos: 0, totalGasto: 0 })).toBe(0);
  });
});
