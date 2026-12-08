import { describe, expect, it } from "vitest";
import { configCrm, lerRespostaNx, numeroNx, oportunidadeDaVenda, oportunidadeDoLead, proximaTentativaCrm, reaisDeCentavos, textoSeguro } from "./regras";

const ENV = { NX_CRM_LIGADO: "1", NX_API_ID: "abc-123", NX_API_TOKEN: "segredo", NX_CRM_FUNIL_ID: "62", NX_CRM_ETAPA_LEAD_ID: "187", NX_CRM_ETAPA_VENDA_ID: "190", NX_CRM_RESPONSAVEL_ID: "797", NX_CRM_TAG_SITE_ID: "1445" };

describe("configuração do CRM NX", () => {
  it("liga só com tudo preenchido e NX_CRM_LIGADO=1", () => {
    const c = configCrm(ENV);
    expect(c.ligado).toBe(true);
    expect(c.base).toBe("https://appapi.nxsystems.com.br/v2/api/external/abc-123");
    expect([c.pipelineId, c.etapaLeadId, c.etapaVendaId, c.responsavelId, c.tagSiteId]).toEqual([62, 187, 190, 797, 1445]);
    expect(configCrm({ ...ENV, NX_CRM_LIGADO: "" }).ligado).toBe(false);
    const sem = configCrm({ ...ENV, NX_API_TOKEN: "", NX_CRM_ETAPA_VENDA_ID: "x" });
    expect(sem.ligado).toBe(false);
    expect(sem.falta).toEqual(["NX_API_TOKEN", "NX_CRM_ETAPA_VENDA_ID"]);
    expect(configCrm({ ...ENV, NX_API_URL: "http://127.0.0.1:9/" }).base).toBe("http://127.0.0.1:9/v2/api/external/abc-123");
  });
});

describe("número e valor", () => {
  it("põe o 55 no número da loja e recusa o que não é celular do Brasil", () => {
    expect(numeroNx("48999990000")).toBe("5548999990000");
    expect(numeroNx("(48) 3622-0000")).toBe("554836220000");
    expect(numeroNx("5548999990000")).toBe("5548999990000");
    expect(numeroNx("999")).toBeNull();
    expect(numeroNx(null)).toBeNull();
  });
  it("centavos viram reais com casas decimais", () => {
    expect(reaisDeCentavos(1_234_567)).toBe(12345.67);
    expect(reaisDeCentavos(0)).toBe(0);
  });
});

describe("oportunidades", () => {
  const cfg = configCrm(ENV);
  it("lead com WhatsApp vira oportunidade aberta na etapa do lead", () => {
    const m = oportunidadeDoLead({ nome: "Ana", email: "ana@x.com", whatsapp: "48999990000", origem: "popup", interesse: "Bike aro 29", pagina: "/p/bike", criadoEm: new Date("2026-12-08T15:00:00Z") }, cfg);
    expect(m.ok && m.oportunidade).toMatchObject({ number: "5548999990000", contactName: "Ana", email: "ana@x.com", status: "open", value: 0, pipelineId: 62, stageId: 187, responsibleId: 797, name: "Site: Bike aro 29" });
    expect(m.ok && m.oportunidade.description).toContain("Lead do site (pop-up) em 08/12/2026");
  });
  it("lead só com e-mail não vai (o CRM identifica pelo número)", () => {
    const m = oportunidadeDoLead({ nome: "", email: "a@x.com", whatsapp: null, origem: "rodape", interesse: "", pagina: "", criadoEm: new Date() }, cfg);
    expect(m).toMatchObject({ ok: false, ignorar: true });
  });
  it("venda vira oportunidade ganha com valor em reais, data da loja e itens", () => {
    const m = oportunidadeDaVenda(
      {
        numero: 1042,
        canal: "link",
        contato: { nome: "João Lima", email: "j@x.com", whatsapp: "48988887777" },
        totalCentavos: 459_990,
        // 01:30 UTC = 22:30 do dia anterior em Tubarão
        pagoEm: new Date("2026-12-09T01:30:00Z"),
        formaPagamento: "cartao",
        parcelas: 10,
        cupomCodigo: "BIKE10",
        vendedor: "Carla",
        itens: [{ nome: "Bike Aro 29", variacaoTexto: "Quadro 17 · Preta", qtd: 1 }],
      },
      cfg,
    );
    expect(m.ok && m.oportunidade).toMatchObject({ number: "5548988887777", name: "Pedido #1042 (site)", value: 4599.9, status: "win", stageId: 190, closingForecast: "2026-12-08" });
    const d = m.ok ? m.oportunidade.description : "";
    expect(d).toContain("Pedido #1042 pago em 08/12/2026 (link de pagamento), cartão em 10x.");
    expect(d).toContain("- 1x Bike Aro 29 (Quadro 17 · Preta)");
    expect(d).toContain("Cupom: BIKE10");
    expect(d).toContain("Vendedor: Carla");
  });
});

describe("resposta do Z-PRO", () => {
  it("2xx é sucesso e acha o id onde estiver", () => {
    expect(lerRespostaNx(200, '{"id":55}')).toEqual({ ok: true, id: "55" });
    expect(lerRespostaNx(201, '{"opportunity":{"id":"9"}}')).toEqual({ ok: true, id: "9" });
    expect(lerRespostaNx(200, "ok")).toEqual({ ok: true, id: null });
  });
  it("4xx não tenta sozinho de novo; 5xx e 429 tentam", () => {
    expect(lerRespostaNx(400, '{"error":"ERR_STAGE_NOT_FOUND"}')).toEqual({ ok: false, erro: "o CRM NX respondeu 400: ERR_STAGE_NOT_FOUND", tentarDeNovo: false });
    expect(lerRespostaNx(503, "")).toMatchObject({ ok: false, tentarDeNovo: true });
    expect(lerRespostaNx(429, "{}")).toMatchObject({ ok: false, tentarDeNovo: true });
  });
  it("mensagem segura: sem token e sem telefone ou CPF", () => {
    const s = textoSeguro("falhou Bearer abc.def para 5548999990000 cpf 529.982.247-25 com segredo", "segredo");
    expect(s).not.toMatch(/abc\.def|5548999990000|529\.982|segredo/);
    expect(s).toContain("•••");
  });
  it("espera cresce e para depois de 5 tentativas", () => {
    const t0 = new Date("2026-12-08T12:00:00Z");
    expect(proximaTentativaCrm(1, t0)!.getTime() - t0.getTime()).toBe(2 * 60_000);
    expect(proximaTentativaCrm(5, t0)).toBeNull();
  });
});
