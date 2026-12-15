import { describe, expect, it } from "vitest";
import {
  alertaBruningParada,
  alertaEstoqueBaixo,
  alertaPedidoAnalise,
  alertaPedidoNovo,
  emailDoAlerta,
  EMAIL_PADRAO,
  ESTOQUE_LIMITE_PADRAO,
  INFO_ALERTA,
  integracaoParada,
  lerConfigAlertas,
  limparErroAlerta,
  quandoAlerta,
  TIPOS_ALERTA,
} from "./regras";

describe("alertas internos: configuração", () => {
  it("sem nada salvo, usa o padrão; valores inválidos voltam ao padrão", () => {
    expect(lerConfigAlertas(undefined)).toEqual({ email: EMAIL_PADRAO, estoqueLimite: ESTOQUE_LIMITE_PADRAO });
    expect(lerConfigAlertas({ email: { pedido_novo: true, estoque_baixo: "sim" }, estoqueLimite: 5 })).toEqual({ email: { ...EMAIL_PADRAO, pedido_novo: true }, estoqueLimite: 5 });
    expect(lerConfigAlertas({ estoqueLimite: -1 }).estoqueLimite).toBe(ESTOQUE_LIMITE_PADRAO);
    expect(lerConfigAlertas({ estoqueLimite: 2.5 }).estoqueLimite).toBe(ESTOQUE_LIMITE_PADRAO);
    expect(lerConfigAlertas({ estoqueLimite: 0 }).estoqueLimite).toBe(0);
  });

  it("cada alerta tem permissão de quem vê", () => {
    expect(TIPOS_ALERTA.map((t) => INFO_ALERTA[t].permissao)).toEqual(["pedidos.ver", "antifraude.fila", "usuarios", "catalogo"]);
  });
});

describe("alertas internos: textos sem dado pessoal", () => {
  it("novo pedido: valor, pagamento, itens, entrega e canal", () => {
    expect(alertaPedidoNovo({ numero: 100026, totalCentavos: 61_990, forma: "cartao", parcelas: 10, itens: 3, retirada: false, canal: "link" })).toEqual({
      titulo: "Novo pedido #100026",
      texto: expect.stringMatching(/^R\$\s?619,90 · Cartão de crédito em 10x · 3 itens · entrega · link de pagamento$/),
      link: "/admin/pedidos?pedido=100026",
    });
    expect(alertaPedidoNovo({ numero: 7, totalCentavos: 1_000, forma: "pix", parcelas: 1, itens: 1, retirada: true, canal: "site" }).texto).toMatch(/· Pix · 1 item · retirada na loja$/);
  });

  it("em análise: valor e nota, link para a fila", () => {
    const a = alertaPedidoAnalise({ numero: 9, totalCentavos: 350_000, nota: 43 });
    expect(a.texto).toMatch(/nota de risco 43/);
    expect(a.link).toBe("/admin/antifraude?pedido=9");
    expect(alertaPedidoAnalise({ numero: 9, totalCentavos: 1, nota: null }).texto).not.toMatch(/nota/);
  });

  it("estoque baixo: esgotou ou quantas unidades", () => {
    expect(alertaEstoqueBaixo({ produto: "Pedal", variacao: "Preto · 42", restam: 0, produtoId: "x" }).texto).toBe("Preto · 42: esgotou depois da última venda");
    expect(alertaEstoqueBaixo({ produto: "Pedal", variacao: "", restam: 1, produtoId: "x" }).texto).toBe("1 unidade à venda depois da última venda");
  });

  it("Bruning parada: com e sem leitura boa", () => {
    expect(alertaBruningParada(null).texto).toMatch(/nenhuma vez/);
    expect(alertaBruningParada(new Date("2026-12-15T13:05:00Z")).texto).toMatch(/15\/12 às 10:05/);
  });

  it("e-mail leva o link completo do painel e como desligar", () => {
    const e = emailDoAlerta({ tipo: "pedido_analise", titulo: "Pedido #9 em análise", texto: "x", link: "/admin/antifraude?pedido=9" }, "https://loja.com");
    expect(e.assunto).toBe("Pedido #9 em análise · Painel ShopBike");
    expect(e.botao?.url).toBe("https://loja.com/admin/antifraude?pedido=9");
    expect(e.rodape).toMatch(/Minha conta/);
  });

  it("erro de envio sem e-mail", () => {
    expect(limparErroAlerta("550 caixa fulano@exemplo.com cheia")).toBe("550 caixa [e-mail] cheia");
  });
});

describe("alertas internos: regras de disparo", () => {
  it("integração parada depois de 3 intervalos sem leitura boa", () => {
    const agora = new Date("2026-12-15T12:00:00Z");
    expect(integracaoParada(null, 15, agora)).toBe(true);
    expect(integracaoParada(new Date(agora.getTime() - 45 * 60_000), 15, agora)).toBe(false);
    expect(integracaoParada(new Date(agora.getTime() - 46 * 60_000), 15, agora)).toBe(true);
  });

  it("quando: relativo nas primeiras horas, depois dia e hora", () => {
    const agora = new Date("2026-12-15T15:00:00Z"); // 12:00 em São Paulo
    expect(quandoAlerta(new Date(agora.getTime() - 20_000), agora)).toBe("agora");
    expect(quandoAlerta(new Date(agora.getTime() - 5 * 60_000), agora)).toBe("há 5 min");
    expect(quandoAlerta(new Date(agora.getTime() - 3 * 3_600_000), agora)).toBe("há 3 h");
    expect(quandoAlerta(new Date("2026-12-14T20:30:00Z"), agora)).toBe("ontem às 17:30");
    expect(quandoAlerta(new Date("2026-12-10T12:00:00Z"), agora)).toBe("10/12 às 09:00");
  });
});
