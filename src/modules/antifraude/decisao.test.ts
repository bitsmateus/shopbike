import { describe, expect, it } from "vitest";
import { acoesPermitidas, conferirMotivo, dataParaApagar, liberadoNoPagamento, minutosDeEspera, percentual, podeEnviarDocumento, regrasMaisFrequentes } from "./decisao";

describe("acoesPermitidas", () => {
  it("em análise e aguardando pagamento: todas", () => {
    expect(acoesPermitidas("em_analise")).toEqual(["aprovar", "pedir_documento", "recusar", "recusar_bloquear"]);
    expect(acoesPermitidas("aguardando_pagamento")).toHaveLength(4);
  });
  it("bloqueado: só confirmar a fraude e bloquear os dados", () => {
    expect(acoesPermitidas("bloqueado")).toEqual(["recusar_bloquear"]);
  });
  it("pago, enviado ou cancelado: nada", () => {
    for (const s of ["pago", "enviado", "cancelado", "entregue"] as const) expect(acoesPermitidas(s)).toEqual([]);
  });
});

describe("conferirMotivo", () => {
  it("recusar exige motivo", () => {
    expect(conferirMotivo("recusar", "  ")).toMatch(/motivo/);
    expect(conferirMotivo("recusar_bloquear", "ok")).toMatch(/motivo/);
    expect(conferirMotivo("recusar", "CPF de outra pessoa")).toBeNull();
  });
  it("aprovar e pedir documento: opcional, mas com limite", () => {
    expect(conferirMotivo("aprovar", "")).toBeNull();
    expect(conferirMotivo("pedir_documento", "x".repeat(301))).toMatch(/300/);
  });
});

describe("liberadoNoPagamento", () => {
  it("passa se a nota não subiu", () => {
    expect(liberadoNoPagamento(45, 45)).toBe(true);
    expect(liberadoNoPagamento(30, 45)).toBe(true);
  });
  it("volta para a fila se subiu ou se não foi liberado", () => {
    expect(liberadoNoPagamento(46, 45)).toBe(false);
    expect(liberadoNoPagamento(10, null)).toBe(false);
  });
});

describe("prazos", () => {
  const t0 = new Date("2026-12-07T12:00:00Z");
  it("minutos de espera, sem negativo", () => {
    expect(minutosDeEspera(t0, new Date("2026-12-07T13:30:20Z"))).toBe(90);
    expect(minutosDeEspera(t0, new Date("2026-12-07T11:00:00Z"))).toBe(0);
  });
  it("link do documento: ativo, vencido, decidido", () => {
    expect(podeEnviarDocumento({ status: "pendente", expiraEm: new Date("2026-12-08T00:00:00Z") }, t0).ok).toBe(true);
    expect(podeEnviarDocumento({ status: "enviado", expiraEm: new Date("2026-12-08T00:00:00Z") }, t0).ok).toBe(true);
    expect(podeEnviarDocumento({ status: "pendente", expiraEm: t0 }, t0).ok).toBe(false);
    expect(podeEnviarDocumento({ status: "aprovado", expiraEm: new Date("2027-01-01T00:00:00Z") }, t0).ok).toBe(false);
  });
  it("retenção: 90 dias depois da decisão, 180 sem decisão", () => {
    expect(dataParaApagar(t0, true).toISOString()).toBe("2027-03-07T12:00:00.000Z");
    expect(dataParaApagar(t0, false).toISOString()).toBe("2027-06-05T12:00:00.000Z");
  });
});

describe("relatório", () => {
  it("regras mais frequentes contam pedidos (não repete no mesmo pedido) e ignoram as que tiram ponto", () => {
    const r = regrasMaisFrequentes([
      [
        { codigo: "a", descricao: "A", peso: 20 },
        { codigo: "a", descricao: "A", peso: 20 },
        { codigo: "rec", descricao: "Recorrente", peso: -15 },
      ],
      [
        { codigo: "a", descricao: "A", peso: 20 },
        { codigo: "b", descricao: "B", peso: 10 },
      ],
    ]);
    expect(r).toEqual([
      { codigo: "a", descricao: "A", pedidos: 2 },
      { codigo: "b", descricao: "B", pedidos: 1 },
    ]);
  });
  it("percentual sem base é null", () => {
    expect(percentual(1, 3)).toBe(33);
    expect(percentual(0, 0)).toBeNull();
  });
});
