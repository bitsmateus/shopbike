import { describe, expect, it } from "vitest";
import { celulaCsv, devePopup, lerContato, lerPopup, mascararWhatsapp, POPUP_PADRAO } from "./regras";

describe("leads: regras", () => {
  it("contato: e-mail ou WhatsApp, normalizados", () => {
    expect(lerContato({})).toMatchObject({ ok: false, erro: expect.stringMatching(/e-mail ou o WhatsApp/) });
    expect(lerContato({ email: "x@" })).toMatchObject({ ok: false, erro: "E-mail inválido." });
    expect(lerContato({ whatsapp: "1234" })).toMatchObject({ ok: false });
    expect(lerContato({ nome: "  Ana   Souza ", email: " Ana@Exemplo.COM ", whatsapp: "+55 (48) 99999-0000" })).toEqual({ ok: true, contato: { nome: "Ana Souza", email: "ana@exemplo.com", whatsapp: "48999990000" } });
  });

  it("máscara do WhatsApp e CSV sem fórmula", () => {
    expect(mascararWhatsapp("48999991234")).toBe("(48) 9****-**34");
    expect(celulaCsv("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(celulaCsv("+55")).toBe(`"'+55"`);
    expect(celulaCsv("Ana")).toBe(`"Ana"`);
    expect(celulaCsv(null)).toBe(`""`);
  });

  it("pop-up: desligado por padrão, respeita o intervalo e quem já se cadastrou", () => {
    expect(lerPopup(null)).toEqual(POPUP_PADRAO);
    expect(lerPopup({ titulo: "x" })).toEqual(POPUP_PADRAO); // inválido volta ao padrão
    const cfg = { ativo: true, intervaloDias: 7 };
    const agora = Date.UTC(2026, 11, 8);
    expect(devePopup({ ...cfg, ativo: false }, null, agora, false)).toBe(false);
    expect(devePopup(cfg, null, agora, false)).toBe(true);
    expect(devePopup(cfg, agora - 6 * 86_400_000, agora, false)).toBe(false);
    expect(devePopup(cfg, agora - 7 * 86_400_000, agora, false)).toBe(true);
    expect(devePopup(cfg, null, agora, true)).toBe(false);
  });
});
