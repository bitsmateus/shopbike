import { describe, expect, it } from "vitest";
import { conferirDesconto, periodoDeDatas, precoComDesconto, precoReajustado, precoVigente, situacaoPromocao, situacaoReajuste, statusPromocao } from "./promocao";

describe("desconto e reajuste", () => {
  it("percentual e valor, só com inteiros", () => {
    expect(precoComDesconto(449_990, { tipo: "percentual", valor: 10 })).toBe(404_991);
    expect(precoComDesconto(449_990, { tipo: "valor", valor: 50_000 })).toBe(399_990);
    expect(precoReajustado(100_000, { tipo: "percentual", valor: 7, direcao: "aumentar" })).toBe(107_000);
    expect(precoReajustado(100_000, { tipo: "valor", valor: 1_000, direcao: "reduzir" })).toBe(99_000);
  });
  it("desconto que zera o preço é inválido", () => {
    expect(precoComDesconto(10_000, { tipo: "valor", valor: 10_000 })).toBeNull();
    expect(precoReajustado(10_000, { tipo: "percentual", valor: 100, direcao: "reduzir" })).toBeNull();
  });
  it("confere o valor do desconto", () => {
    expect(conferirDesconto({ tipo: "percentual", valor: 0 })).not.toBeNull();
    expect(conferirDesconto({ tipo: "percentual", valor: 91 })).not.toBeNull();
    expect(conferirDesconto({ tipo: "percentual", valor: 2.5 })).not.toBeNull();
    expect(conferirDesconto({ tipo: "valor", valor: 5_000 })).toBeNull();
  });
});

describe("preço vigente", () => {
  const p = { precoCentavos: 100_000, precoDeCentavos: 120_000 };
  const promo = { precoPromocionalCentavos: 80_000, inicio: new Date("2026-11-27T03:00:00Z"), fim: new Date("2026-12-01T03:00:00Z"), cancelada: false };
  it("dentro do período: preço da promoção, com o preço base como 'de'", () => {
    expect(precoVigente(p, promo, new Date("2026-11-28T12:00:00Z"))).toMatchObject({ precoCentavos: 80_000, precoDeCentavos: 100_000, emPromocao: true });
  });
  it("antes, depois ou cancelada: preço normal com o 'de' do cadastro", () => {
    for (const [pr, quando] of [
      [promo, "2026-11-26T12:00:00Z"],
      [promo, "2026-12-01T03:00:00Z"],
      [{ ...promo, cancelada: true }, "2026-11-28T12:00:00Z"],
    ] as const)
      expect(precoVigente(p, pr, new Date(quando))).toMatchObject({ precoCentavos: 100_000, precoDeCentavos: 120_000, emPromocao: false });
  });
  it("se o preço base cair abaixo do promocional, vale o menor", () => {
    expect(precoVigente({ precoCentavos: 70_000, precoDeCentavos: null }, promo, new Date("2026-11-28T12:00:00Z"))).toMatchObject({ precoCentavos: 70_000, emPromocao: false });
  });
  it("'de' menor ou igual ao preço não aparece", () => {
    expect(precoVigente({ precoCentavos: 100_000, precoDeCentavos: 100_000 }, null, new Date()).precoDeCentavos).toBeNull();
  });
});

describe("prévia", () => {
  const d = { tipo: "percentual" as const, valor: 10 };
  it("promoção nunca sobe o preço nem troca uma promoção melhor", () => {
    expect(situacaoPromocao(100_000, 100_000, false, d)).toEqual({ novo: 90_000, situacao: "ok" });
    expect(situacaoPromocao(100_000, 85_000, true, d).situacao).toBe("promo_mais_forte");
    expect(situacaoPromocao(100_000, 95_000, true, d).situacao).toBe("ok");
    expect(situacaoPromocao(5_000, 5_000, false, { tipo: "valor", valor: 6_000 }).situacao).toBe("invalido");
  });
  it("reajuste não mexe em produto da Bruning", () => {
    expect(situacaoReajuste(100_000, true, { ...d, direcao: "aumentar" }).situacao).toBe("erp");
    expect(situacaoReajuste(100_000, false, { ...d, direcao: "aumentar" })).toEqual({ novo: 110_000, situacao: "ok" });
  });
});

describe("período e situação da promoção", () => {
  it("datas no horário de Brasília, fim incluído até 23:59", () => {
    const r = periodoDeDatas("2026-11-27", "2026-11-30")!;
    expect(r.inicio.toISOString()).toBe("2026-11-27T03:00:00.000Z");
    expect(r.fim.toISOString()).toBe("2026-12-01T03:00:00.000Z");
    expect(periodoDeDatas("2026-11-30", "2026-11-27")).toBeNull();
    expect(periodoDeDatas("2026-11-30", "")).toBeNull();
    expect(periodoDeDatas("2026-11-30", "2026-11-30")).not.toBeNull(); // um dia só
  });
  it("agendada, ativa, encerrada, cancelada", () => {
    const p = { inicio: new Date("2026-11-27T03:00:00Z"), fim: new Date("2026-12-01T03:00:00Z"), canceladaEm: null };
    expect(statusPromocao(p, new Date("2026-11-20T00:00:00Z"))).toBe("agendada");
    expect(statusPromocao(p, new Date("2026-11-28T00:00:00Z"))).toBe("ativa");
    expect(statusPromocao(p, new Date("2026-12-02T00:00:00Z"))).toBe("encerrada");
    expect(statusPromocao({ ...p, canceladaEm: new Date("2026-11-20T00:00:00Z") }, new Date("2026-11-28T00:00:00Z"))).toBe("cancelada");
    expect(statusPromocao({ ...p, canceladaEm: new Date("2026-11-28T00:00:00Z") }, new Date("2026-11-28T01:00:00Z"))).toBe("encerrada"); // encerrada antes da hora
  });
});
