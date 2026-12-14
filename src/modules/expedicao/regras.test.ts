import { describe, expect, it } from "vitest";
import { acoesDoPedido, etapaDoPedido, linkRastreio, motivoHistorico, normalizarCodigo, normalizarNf, normalizarTransportadora, podeFazer, rotuloAcao, statusDepois, type EstadoExpedicao } from "./regras";

const est = (o: Partial<EstadoExpedicao>): EstadoExpedicao => ({ status: "pago", retirada: false, prontoEm: null, ...o });

describe("etapas do quadro", () => {
  it("cada status cai na sua coluna; entregue, cancelado e em análise ficam fora", () => {
    expect(etapaDoPedido(est({ status: "pago" }))).toBe("Separar");
    expect(etapaDoPedido(est({ status: "em_separacao" }))).toBe("Aguardando NF");
    expect(etapaDoPedido(est({ status: "faturado" }))).toBe("Etiqueta");
    expect(etapaDoPedido(est({ status: "faturado", prontoEm: new Date() }))).toBe("Pronto");
    expect(etapaDoPedido(est({ status: "enviado" }))).toBe("Enviado");
    for (const s of ["entregue", "cancelado", "em_analise", "aguardando_pagamento", "bloqueado"] as const) expect(etapaDoPedido(est({ status: s }))).toBeNull();
  });
});

describe("ações da expedição", () => {
  it("entrega: separar → nota → etiqueta/despachar → entregar", () => {
    expect(acoesDoPedido(est({ status: "pago" }))).toEqual(["separar", "nf"]);
    expect(acoesDoPedido(est({ status: "em_separacao" }))).toEqual(["nf"]);
    expect(acoesDoPedido(est({ status: "faturado" }))).toEqual(["pronto", "despachar"]);
    expect(acoesDoPedido(est({ status: "faturado", prontoEm: "2026-12-14" }))).toEqual(["despachar"]);
    expect(acoesDoPedido(est({ status: "enviado" }))).toEqual(["entregar"]);
    expect(acoesDoPedido(est({ status: "entregue" }))).toEqual([]);
  });

  it("retirada na loja: sem despacho; pronto para retirada e entregue ao titular", () => {
    expect(acoesDoPedido(est({ status: "faturado", retirada: true }))).toEqual(["pronto"]);
    expect(acoesDoPedido(est({ status: "faturado", retirada: true, prontoEm: new Date() }))).toEqual(["entregar"]);
    expect(podeFazer(est({ status: "faturado", retirada: true }), "despachar")).toMatch(/não é despachada/);
    expect(rotuloAcao("pronto", true)).toBe("Pronto para retirada");
    expect(rotuloAcao("entregar", true)).toBe("Entregue ao titular");
    expect(rotuloAcao("entregar", false)).toBe("Marcar entregue");
  });

  it("sem nota fiscal não despacha; retido pelo antifraude não anda", () => {
    expect(podeFazer(est({ status: "pago" }), "despachar")).toBe("Falta a nota fiscal.");
    expect(podeFazer(est({ status: "em_separacao" }), "pronto")).toBe("Falta a nota fiscal.");
    expect(podeFazer(est({ status: "pago", retido: true }), "separar")).toMatch(/lista de bloqueio/);
    expect(acoesDoPedido(est({ status: "faturado", retido: true }))).toEqual([]);
    expect(podeFazer(est({ status: "em_analise" }), "separar")).toMatch(/não vale/);
    expect(podeFazer(est({ status: "pago" }), "separar")).toBeNull();
  });

  it("status depois de cada ação", () => {
    expect(statusDepois(est({ status: "pago" }), "separar")).toBe("em_separacao");
    expect(statusDepois(est({ status: "pago" }), "nf")).toBe("faturado");
    expect(statusDepois(est({ status: "faturado" }), "pronto")).toBe("faturado");
    expect(statusDepois(est({ status: "faturado" }), "despachar")).toBe("enviado");
    expect(statusDepois(est({ status: "enviado" }), "entregar")).toBe("entregue");
  });
});

describe("dados digitados", () => {
  it("nota fiscal: só números, até 9, sem zeros à esquerda", () => {
    expect(normalizarNf("000.012.345")).toBe("12345");
    expect(normalizarNf("0")).toBe("0");
    expect(normalizarNf("1234567890")).toBeNull();
    expect(normalizarNf("abc")).toBeNull();
    expect(normalizarNf("12a")).toBeNull();
    expect(normalizarNf("12-3")).toBeNull();
    expect(normalizarNf("")).toBeNull();
  });

  it("código dos Correios no formato oficial; transportadora aceita minuta", () => {
    expect(normalizarCodigo(" ab 123456789 br ", "Correios PAC")).toEqual({ ok: true, codigo: "AB123456789BR" });
    expect(normalizarCodigo("AB12345678BR", "Sedex")).toMatchObject({ ok: false });
    expect(normalizarCodigo("minuta 4521/2", "Expresso São Miguel")).toEqual({ ok: true, codigo: "MINUTA 4521/2" });
    expect(normalizarCodigo("x", "Translovato")).toMatchObject({ ok: false });
    expect(normalizarCodigo("<script>", "Translovato")).toMatchObject({ ok: false });
    expect(normalizarTransportadora("  Correios   PAC ")).toBe("Correios PAC");
    expect(normalizarTransportadora("x")).toBeNull();
  });

  it("link público só dos Correios", () => {
    expect(linkRastreio("Correios Sedex", "AB123456789BR")).toBe("https://rastreamento.correios.com.br/app/index.php");
    expect(linkRastreio("Jamef", "123456")).toBeNull();
    expect(linkRastreio(null, null)).toBeNull();
  });

  it("histórico conta o que aconteceu", () => {
    expect(motivoHistorico("nf", { nf: "123", retirada: false })).toBe("Nota fiscal 123 informada no painel");
    expect(motivoHistorico("despachar", { transportadora: "Correios PAC", codigo: "AB123456789BR", retirada: false })).toBe("Despachado por Correios PAC (rastreio AB123456789BR)");
    expect(motivoHistorico("despachar", { transportadora: "Jamef", codigo: "998877", retirada: false })).toBe("Despachado por Jamef (minuta 998877)");
    expect(motivoHistorico("entregar", { retirada: true })).toBe("Retirado na loja pelo titular");
  });
});
