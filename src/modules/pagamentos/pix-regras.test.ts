import { describe, expect, it } from "vitest";
import { corpoPix, horaDeBrasilia, lerAvisoPix, lerCobrancaPix, lerConsultaPix, pixLigado, referenciaPix, validadeDoQr } from "./pix-regras";

describe("Pix pela Rede: regras", () => {
  it("liga só com REDE_PIX=sim", () => {
    expect(pixLigado({})).toBe(false);
    expect(pixLigado({ REDE_PIX: "1" })).toBe(false);
    expect(pixLigado({ REDE_PIX: "sim" })).toBe(true);
  });

  it("referência só com letras e números, até 16, diferente da do cartão", () => {
    expect(referenciaPix(10234, 2)).toBe("10234P2");
    expect(referenciaPix(10234, 2)).toMatch(/^[A-Za-z0-9]{1,16}$/);
  });

  it("vencimento em hora de Brasília, sem fuso", () => {
    expect(horaDeBrasilia(new Date(Date.UTC(2026, 11, 14, 15, 5, 9)))).toBe("2026-12-14T12:05:09");
    expect(corpoPix("10234P1", 3990, new Date(Date.UTC(2026, 0, 1, 3, 0, 0)))).toEqual({ kind: "pix", reference: "10234P1", amount: 3990, qrCode: { dateTimeExpiration: "2026-01-01T00:00:00" } });
  });

  it("QR vence 2 min antes da reserva; sem 5 min de prazo, não gera", () => {
    const agora = new Date(Date.UTC(2026, 11, 14, 12, 0, 0));
    expect(validadeDoQr(new Date(agora.getTime() + 30 * 60_000), agora)).toEqual(new Date(agora.getTime() + 28 * 60_000));
    expect(validadeDoQr(new Date(agora.getTime() + 7 * 60_000), agora)).toEqual(new Date(agora.getTime() + 5 * 60_000));
    expect(validadeDoQr(new Date(agora.getTime() + 6 * 60_000), agora)).toBeNull();
    expect(validadeDoQr(null, agora)).toEqual(new Date(agora.getTime() + 30 * 60_000));
  });

  it("lê a cobrança (exemplo do manual) e as falhas", () => {
    expect(lerCobrancaPix(201, { reference: "pix1", tid: "40402307310827210012", amount: 3900, qrCodeResponse: { dateTimeExpiration: "2023-08-30T16:48:00-03:00", qrCodeData: "000201...", qrCodeImage: "iVBOR" }, returnCode: "00", returnMessage: "Success." })).toEqual({ ok: true, tid: "40402307310827210012", copiaECola: "000201...", codigo: "00" });
    expect(lerCobrancaPix(400, { returnCode: "3025", returnMessage: "Erro" })).toMatchObject({ ok: false, codigo: "3025", mensagem: "Erro", erroConfig: false });
    expect(lerCobrancaPix(403, null)).toMatchObject({ ok: false, mensagem: "HTTP 403", erroConfig: true });
    // "00" sem o copia e cola não serve
    expect(lerCobrancaPix(201, { returnCode: "00", tid: "X1" })).toMatchObject({ ok: false });
  });

  it("lê a consulta: pendente, pago, cancelado, vencido e indisponível", () => {
    expect(lerConsultaPix(200, { qrCodeResponse: { status: "Pending", returnCode: "00" } })).toMatchObject({ status: "pendente" });
    expect(lerConsultaPix(200, { authorization: { status: "Approved", returnCode: "00" } })).toMatchObject({ status: "pago", pagadorDocumento: null });
    expect(lerConsultaPix(200, { authorization: { status: "Approved", returnCode: "00", payer: { document: "12345678909" } } })).toMatchObject({ status: "pago", pagadorDocumento: "12345678909" });
    expect(lerConsultaPix(200, { authorization: { status: "Canceled" } })).toMatchObject({ status: "cancelado" });
    expect(lerConsultaPix(400, { returnCode: "3036", returnMessage: "QrCode Expired" })).toMatchObject({ status: "expirado", codigo: "3036" });
    expect(lerConsultaPix(200, {})).toMatchObject({ status: null });
    expect(lerConsultaPix(503, null)).toHaveProperty("erro");
  });

  it("aviso: só TID e eventos, nada estranho passa", () => {
    expect(lerAvisoPix({ merchantId: "90104480", events: ["PV.UPDATE_TRANSACTION_PIX"], data: { txid: "X", id: "40402508050758050105", endToEndId: "E0" } })).toEqual({ tid: "40402508050758050105", eventos: ["PV.UPDATE_TRANSACTION_PIX"] });
    expect(lerAvisoPix({ events: ["PV.REFUND_PIX"], data: { qrcode: "41412312010933570004" } })).toEqual({ tid: "41412312010933570004", eventos: ["PV.REFUND_PIX"] });
    expect(lerAvisoPix({ data: { id: "'; drop table" } })).toEqual({ tid: null, eventos: [] });
    expect(lerAvisoPix("lixo")).toEqual({ tid: null, eventos: [] });
  });
});
