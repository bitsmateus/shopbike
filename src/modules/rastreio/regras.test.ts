import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { configRastreio, erroSeguro, eventoGa4Compra, eventoMetaCompra, ga4ServidorLigado, hashCidade, hashTelefone, metaServidorLigado, rastreioDosCookies, type CompraParaRastreio } from "./regras";

const sha = (v: string) => createHash("sha256").update(v).digest("hex");

describe("configuração", () => {
  it("aceita só ids no formato certo; servidor liga com id + segredo", () => {
    const c = configRastreio({ GA4_ID: "G-ABC123XYZ", GA4_API_SECRET: "s", META_PIXEL_ID: "1234567890", META_CAPI_TOKEN: "t" });
    expect([c.ga4Id, c.pixelId]).toEqual(["G-ABC123XYZ", "1234567890"]);
    expect(ga4ServidorLigado(c) && metaServidorLigado(c)).toBe(true);
    const ruim = configRastreio({ GA4_ID: "UA-123", META_PIXEL_ID: "abc", META_CAPI_TOKEN: "t" });
    expect([ruim.ga4Id, ruim.pixelId]).toEqual([null, null]);
    expect(metaServidorLigado(ruim)).toBe(false);
  });
});

describe("cookies", () => {
  it("sem 'todos' não guarda nada; com consentimento, só ids em formato válido", () => {
    expect(rastreioDosCookies({ sb_cookies: "essenciais", _fbp: "fb.1.1733600000000.123456789" })).toEqual({ consentiu: false });
    expect(rastreioDosCookies({ sb_cookies: "todos", _fbp: "fb.1.1733600000000.123456789", _fbc: "fb.1.1733600000000.IwAR0abcdefghij", _ga: "GA1.1.987654321.1733600000" })).toEqual({
      consentiu: true,
      fbp: "fb.1.1733600000000.123456789",
      fbc: "fb.1.1733600000000.IwAR0abcdefghij",
      gaCliente: "987654321.1733600000",
    });
    expect(rastreioDosCookies({ sb_cookies: "todos", _fbp: "<script>", _ga: "lixo" })).toEqual({ consentiu: true });
  });
});

const compra: CompraParaRastreio = {
  pedidoId: "p1",
  numero: 1042,
  pagoEm: new Date("2026-12-08T15:00:00Z"),
  totalCentavos: 459_990,
  freteCentavos: 2_990,
  cupomCodigo: "BIKE10",
  clienteId: "c1",
  contato: { nome: "João da Silva", email: " Joao@Exemplo.com ", whatsapp: "(48) 99999-0000" },
  endereco: { cidade: "Tubarão", uf: "SC", cep: "88701-000" },
  ip: "200.1.2.3",
  navegador: "Mozilla/5.0",
  rastreio: { consentiu: true, fbp: "fb.1.1733600000000.123456789", gaCliente: "987654321.1733600000" },
  itens: [{ id: "bike-aro-29", nome: "Bike Aro 29", marca: "Oggi", precoCentavos: 457_000, qtd: 1 }],
};

describe("compra pelo servidor", () => {
  it("Meta: dados pessoais só em SHA-256 normalizado, id do evento fixo e valores em reais", () => {
    const e = eventoMetaCompra(compra, "https://www.shopbike.com.br/", configRastreio({ META_CAPI_TESTE: "TEST123" }));
    const d = e.data[0];
    expect(d).toMatchObject({ event_name: "Purchase", event_id: "compra-1042", action_source: "website", event_time: 1_796_742_000 });
    expect(d.user_data.em).toEqual([sha("joao@exemplo.com")]);
    expect(d.user_data.ph).toEqual([sha("5548999990000")]);
    expect(d.user_data.fn).toBe(sha("joao"));
    expect(d.user_data.ln).toBe(sha("da silva"));
    expect(d.user_data.ct).toBe(sha("tubarao"));
    expect(d.user_data.zp).toBe(sha("88701000"));
    expect(d.user_data.fbp).toBe("fb.1.1733600000000.123456789");
    expect(JSON.stringify(e)).not.toMatch(/Joao|joao@|99999|Tubarão|88701/);
    expect(d.custom_data).toMatchObject({ currency: "BRL", value: 4599.9, order_id: "1042", content_ids: ["bike-aro-29"], num_items: 1 });
    expect(e.test_event_code).toBe("TEST123");
  });
  it("GA4: purchase com o client_id do navegador, frete, cupom e itens", () => {
    const g = eventoGa4Compra(compra);
    expect(g.client_id).toBe("987654321.1733600000");
    expect(g.events[0]).toEqual({
      name: "purchase",
      params: { transaction_id: "1042", currency: "BRL", value: 4599.9, shipping: 29.9, coupon: "BIKE10", items: [{ item_id: "bike-aro-29", item_name: "Bike Aro 29", item_brand: "Oggi", price: 4570, quantity: 1 }] },
    });
    expect(eventoGa4Compra({ ...compra, rastreio: { consentiu: true } }).client_id).toBe("1042.1796742000");
  });
  it("hash de telefone e cidade e erro sem segredo", () => {
    expect(hashTelefone("123")).toBeUndefined();
    expect(hashCidade("São José dos Campos")).toBe(sha("saojosedoscampos"));
    expect(erroSeguro("falhou https://x/events?access_token=ABC123 tok ABC123 fone 48999990000", ["ABC123"])).not.toMatch(/ABC123|48999990000/);
  });
});
