import { describe, expect, it } from "vitest";
import {
  aparelho3DS,
  binEFinal,
  cartaoDaCobranca,
  configRede,
  dividirEmDoisCartoes,
  dividirPixECartao,
  dividirPixEDoisCartoes,
  doisCartoesLigado,
  pixCartaoLigado,
  situacaoDoGrupo,
  esperaAcertoMin,
  lerAutorizacao,
  lerCancelamento,
  lerCaptura,
  lerConsulta,
  limitador,
  luhn,
  mensagemRecusaCliente,
  normalizarTitular,
  recusaPorParcelas,
  redeConfigurada,
  textoRecusa,
  titularConfere,
  validarCartao,
} from "./regras";

const AGORA = new Date("2026-12-10T15:00:00-03:00");
const ok = { numero: "5448 2800 0000 0007", cvv: "123", mes: "12", ano: "28", titular: "Ana Maria Souza" };

describe("configuração da Rede", () => {
  it("sandbox por padrão, produção só com REDE_AMBIENTE=producao", () => {
    expect(configRede({}).ambiente).toBe("sandbox");
    expect(configRede({}).apiUrl).toContain("sandbox");
    const p = configRede({ REDE_AMBIENTE: "producao" });
    expect(p.ambiente).toBe("producao");
    expect(p.tokenUrls).toHaveLength(2);
    expect(p.apiUrl).toBe("https://api.userede.com.br/erede/v2/transactions");
  });
  it("URLs de teste substituem as oficiais; barra no fim sai", () => {
    const c = configRede({ REDE_TOKEN_URL: "http://127.0.0.1:9/oauth2/token", REDE_API_URL: "http://127.0.0.1:9/v2/transactions/" });
    expect(c.tokenUrls).toEqual(["http://127.0.0.1:9/oauth2/token"]);
    expect(c.apiUrl).toBe("http://127.0.0.1:9/v2/transactions");
  });
  it("só configurada com PV e token; 3DS ligado a não ser que digam não", () => {
    expect(redeConfigurada(configRede({ REDE_PV: "123" }))).toBe(false);
    expect(redeConfigurada(configRede({ REDE_PV: "123", REDE_TOKEN: "abc" }))).toBe(true);
    expect(configRede({}).tresDS).toBe(true);
    expect(configRede({ REDE_3DS: "nao" }).tresDS).toBe(false);
    expect(configRede({ REDE_3DS: "false" }).tresDS).toBe(false);
  });
  it("nome na fatura: só letras e números, até 13", () => {
    expect(configRede({ REDE_SOFT_DESCRIPTOR: "ShopBike-Tubarão SC" }).softDescriptor).toBe("ShopBikeTubar");
  });
});

describe("cartão", () => {
  it("Luhn", () => {
    expect(luhn("5448280000000007")).toBe(true);
    expect(luhn("4111111111111111")).toBe(true);
    expect(luhn("4111111111111112")).toBe(false);
    expect(luhn("1234")).toBe(false);
  });
  it("aceita cartão válido e devolve só dígitos e o titular sem acento", () => {
    const r = validarCartao({ ...ok, titular: "José Ângelo" }, AGORA);
    expect(r).toEqual({ ok: true, cartao: { numero: "5448280000000007", cvv: "123", mes: 12, ano: 2028, titular: "JOSE ANGELO" } });
  });
  it("recusa número, CVV, validade, vencido e titular", () => {
    expect(validarCartao({ ...ok, numero: "5448280000000008" }, AGORA)).toEqual({ ok: false, erro: "Número do cartão inválido." });
    expect(validarCartao({ ...ok, cvv: "12" }, AGORA)).toMatchObject({ ok: false, erro: expect.stringContaining("CVV") });
    expect(validarCartao({ ...ok, mes: "13" }, AGORA)).toMatchObject({ ok: false, erro: "Validade do cartão inválida." });
    expect(validarCartao({ ...ok, mes: "11", ano: "2026" }, AGORA)).toMatchObject({ ok: false, erro: "Cartão vencido." });
    expect(validarCartao({ ...ok, mes: "12", ano: "26" }, AGORA)).toMatchObject({ ok: true });
    expect(validarCartao({ ...ok, ano: "2099" }, AGORA)).toMatchObject({ ok: false });
    expect(validarCartao({ ...ok, titular: "A" }, AGORA)).toMatchObject({ ok: false, erro: expect.stringContaining("nome") });
  });
  it("guarda só 6 primeiros e 4 últimos", () => {
    expect(binEFinal("5448 2800 0000 0007")).toEqual({ bin: "544828", final: "0007" });
  });
  it("titular confere pelo primeiro nome e último sobrenome", () => {
    expect(normalizarTitular("  maria  da silva  ")).toBe("MARIA DA SILVA");
    expect(titularConfere("MARIA S OLIVEIRA", "Maria da Silva Oliveira")).toBe(true);
    // nomes do cartão contidos no do comprador bastam (o cartão pode omitir sobrenomes)
    expect(titularConfere("MARIA OLIVEIRA", "Maria Oliveira Santos")).toBe(true);
    expect(titularConfere("MARIA SANTOS", "Maria Oliveira")).toBe(false);
    expect(titularConfere("JOAO PEREIRA", "Maria Oliveira")).toBe(false);
    expect(titularConfere("BIKES LTDA", "Maria Oliveira")).toBe(false);
    expect(titularConfere("JOSÉ ÂNGELO", "Jose Angelo")).toBe(true);
  });
});

describe("3DS", () => {
  it("dados do navegador com padrões seguros", () => {
    expect(aparelho3DS({})).toMatchObject({ colorDepth: 24, screenHeight: 800, screenWidth: 1280, timeZoneOffset: 3, deviceType3ds: "BROWSER" });
    expect(aparelho3DS({ colorDepth: 30, screenHeight: 900, screenWidth: "1440", timeZoneOffset: 99 })).toMatchObject({ colorDepth: 30, screenHeight: 900, screenWidth: 1440, timeZoneOffset: 3 });
  });
});

describe("respostas da Rede", () => {
  it("00 aprova; 220 com URL pede autenticação", () => {
    expect(lerAutorizacao(201, { tid: "T1", nsu: "9", authorizationCode: "A", returnCode: "00", returnMessage: "Success." })).toEqual({ resultado: "aprovado", dados: { tid: "T1", nsu: "9", autorizacao: "A", codigo: "00", mensagem: "Success." } });
    expect(lerAutorizacao(200, { tid: "T2", returnCode: "220", threeDSecure: { url: "https://banco.exemplo/3ds" } })).toMatchObject({ resultado: "autenticar", url: "https://banco.exemplo/3ds" });
  });
  it("220 sem URL segura não manda o cliente para lugar nenhum", () => {
    expect(lerAutorizacao(200, { returnCode: "220", threeDSecure: { url: "javascript:alert(1)" } }).resultado).toBe("desconhecido");
    expect(lerAutorizacao(200, { returnCode: "220" }).resultado).toBe("desconhecido");
  });
  it("código de recusa recusa; 401 sem código é erro de configuração; 5xx é desconhecido", () => {
    expect(lerAutorizacao(402, { returnCode: "101", returnMessage: "Unauthorized." }).resultado).toBe("recusado");
    const cfg = lerAutorizacao(401, { message: "Unauthorized" });
    expect(cfg).toMatchObject({ resultado: "recusado", erroConfig: expect.stringContaining("REDE_PV") });
    expect(lerAutorizacao(500, null).resultado).toBe("desconhecido");
  });
  it("consulta: aprovado, pendente, recusado, não achado e erro", () => {
    expect(lerConsulta(200, { authorization: { tid: "T", returnCode: "00", status: "Approved" } })).toMatchObject({ achou: true, aprovado: true, pendente: false });
    expect(lerConsulta(200, { authorization: { returnCode: "220", status: "Pending" } })).toMatchObject({ achou: true, aprovado: false, pendente: true });
    expect(lerConsulta(200, { authorization: { returnCode: "1", status: "Denied" }, threeDSecure: { returnCode: 203, returnMessage: "Authentication failed" } })).toMatchObject({
      achou: true,
      aprovado: false,
      pendente: false,
      tresDS: { codigo: "203", mensagem: "Authentication failed" },
    });
    expect(lerConsulta(200, { returnCode: "00", status: "Canceled" })).toMatchObject({ aprovado: false });
    expect(lerConsulta(404, {})).toEqual({ achou: false });
    expect(lerConsulta(503, null)).toEqual({ erro: "A Rede respondeu HTTP 503." });
  });
  it("captura só com 00; cancelamento com 359, 360 ou 355 (já cancelada)", () => {
    expect(lerCaptura(200, { returnCode: "00" }).ok).toBe(true);
    expect(lerCaptura(400, { returnCode: "79" }).ok).toBe(false);
    for (const c of ["359", "360", "355"]) expect(lerCancelamento(200, { returnCode: c }).ok).toBe(true);
    expect(lerCancelamento(503, null).ok).toBe(false);
  });
});

describe("recusas e limites", () => {
  it("recusa por parcelas pela mensagem, só parcelado", () => {
    expect(recusaPorParcelas("Installments: Invalid value.", 18)).toBe(true);
    expect(recusaPorParcelas("Installments: Invalid value.", 1)).toBe(false);
    expect(recusaPorParcelas("Unauthorized.", 6)).toBe(false);
    expect(mensagemRecusaCliente(18, true)).toContain("18x");
    expect(mensagemRecusaCliente(1, false)).toContain("Nada foi cobrado");
  });
  it("texto do histórico com motivo e códigos", () => {
    expect(textoRecusa("Cartão recusado", { codigo: "101", mensagem: "Unauthorized." })).toBe("Cartão recusado: Unauthorized. (código 101)");
    expect(textoRecusa("Recusado", { codigo: "1", mensagem: "" }, { codigo: "203", mensagem: "Authentication failed" })).toBe("Recusado: Authentication failed (código 1, 3DS 203)");
  });
  it("limite por IP: 6 em 10 minutos", () => {
    const passou = limitador(6, 600_000);
    const t = 1_000_000;
    for (let i = 0; i < 6; i++) expect(passou("1.2.3.4", t + i)).toBe(false);
    expect(passou("1.2.3.4", t + 10)).toBe(true);
    expect(passou("5.6.7.8", t + 10)).toBe(false);
    expect(passou("1.2.3.4", t + 600_010)).toBe(false);
  });
  it("espera entre tentativas de captura/cancelamento cresce até 1 h", () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(esperaAcertoMin)).toEqual([2, 4, 8, 16, 32, 60, 60]);
  });
});

describe("2 cartões (Passo 19)", () => {
  it("divide o total e ajusta as parcelas de cada parte à parcela mínima", () => {
    expect(dividirEmDoisCartoes(100_000, 30_000, 10)).toEqual({ ok: true, partes: [{ valorCentavos: 30_000, parcelas: 6 }, { valorCentavos: 70_000, parcelas: 10 }] });
    expect(dividirEmDoisCartoes(100_000, 4_000, 10)).toMatchObject({ ok: true, partes: [{ parcelas: 1 }, { valorCentavos: 96_000, parcelas: 10 }] });
    expect(dividirEmDoisCartoes(100_000, 50_000, 1)).toMatchObject({ ok: true, partes: [{ parcelas: 1 }, { parcelas: 1 }] });
  });

  it("recusa parte abaixo do mínimo, a soma errada e pedido pequeno", () => {
    expect(dividirEmDoisCartoes(100_000, 999, 1)).toMatchObject({ ok: false });
    expect(dividirEmDoisCartoes(100_000, 99_500, 1)).toMatchObject({ ok: false });
    expect(dividirEmDoisCartoes(100_000, 100_000, 1)).toMatchObject({ ok: false });
    expect(dividirEmDoisCartoes(1_500, 750, 1)).toMatchObject({ ok: false, erro: expect.stringContaining("não pode ser dividido") });
    expect(dividirEmDoisCartoes(2_000, 1_000, 1)).toMatchObject({ ok: true });
  });

  it("Pix + cartão: o resto vai no Pix, o cartão com as parcelas que cabem", () => {
    expect(dividirPixECartao(100_000, 30_000, 10)).toEqual({ ok: true, cartao: { valorCentavos: 30_000, parcelas: 6 }, pixCentavos: 70_000 });
    expect(dividirPixECartao(100_000, 90_000, 3)).toEqual({ ok: true, cartao: { valorCentavos: 90_000, parcelas: 3 }, pixCentavos: 10_000 });
    expect(dividirPixECartao(100_000, 99_500, 1)).toMatchObject({ ok: false, erro: expect.stringContaining("pelo menos") });
    expect(dividirPixECartao(100_000, 999, 1)).toMatchObject({ ok: false });
    expect(dividirPixECartao(1_999, 1_000, 1)).toMatchObject({ ok: false, erro: expect.stringContaining("não pode ser dividido") });
    expect(dividirPixEDoisCartoes(100_000, 30_000, 20_000, 10)).toEqual({ ok: true, partes: [{ valorCentavos: 30_000, parcelas: 6 }, { valorCentavos: 20_000, parcelas: 4 }], pixCentavos: 50_000 });
    expect(dividirPixEDoisCartoes(3_000, 1_000, 1_000, 1)).toMatchObject({ ok: true, pixCentavos: 1_000 });
    expect(dividirPixEDoisCartoes(100_000, 50_000, 49_500, 1)).toMatchObject({ ok: false, erro: expect.stringContaining("pelo menos") });
    expect(dividirPixEDoisCartoes(100_000, 999, 50_000, 1)).toMatchObject({ ok: false });
    expect(dividirPixEDoisCartoes(2_999, 1_000, 1_000, 1)).toMatchObject({ ok: false, erro: expect.stringContaining("não pode ser dividido") });
    expect(pixCartaoLigado({})).toBe(false);
    expect(pixCartaoLigado({ REDE_PIX_CARTAO: "sim" })).toBe(true);
  });

  it("situação da cobrança pelas partes", () => {
    expect(situacaoDoGrupo(["autorizado"])).toBe("completa");
    expect(situacaoDoGrupo(["autorizado", "capturado"])).toBe("completa");
    expect(situacaoDoGrupo(["autorizado", "autenticando"])).toBe("aguardando");
    expect(situacaoDoGrupo(["autorizado", "desconhecido"])).toBe("aguardando");
    expect(situacaoDoGrupo(["autorizado", "recusado"])).toBe("falhou");
    expect(situacaoDoGrupo(["abandonado", "autenticando"])).toBe("falhou");
    expect(situacaoDoGrupo(["recusado", "cancelado"])).toBe("falhou");
    expect(situacaoDoGrupo([])).toBe("aguardando");
  });

  it("antifraude: titular e 3DS valem só se valem nos dois cartões", () => {
    const a = { bin: "544828", final: "0007", titularConfere: true, tresDS: true };
    const b = { bin: "411111", final: "1111", titularConfere: false, tresDS: false };
    expect(cartaoDaCobranca([a])).toEqual({ chaves: ["544828|0007"], titularConfere: true, tresDS: true });
    expect(cartaoDaCobranca([a, b])).toEqual({ chaves: ["544828|0007", "411111|1111"], titularConfere: false, tresDS: false });
    expect(cartaoDaCobranca([])).toBeNull();
  });

  it("desligado por padrão", () => {
    expect(doisCartoesLigado({})).toBe(false);
    expect(doisCartoesLigado({ REDE_DOIS_CARTOES: "sim" })).toBe(true);
  });
});
