import { describe, expect, it } from "vitest";
import { faixaPagamento, nomeCanal, prazoEmDias, statusRelatorio } from "./mapear";

describe("pedido do banco nos relatórios", () => {
  it("status, canal e faixa de pagamento", () => {
    expect(statusRelatorio("em_separacao")).toBe("Em separação");
    expect(statusRelatorio("autorizado")).toBe("Faturado");
    expect(nomeCanal("link")).toBe("Link do vendedor");
    expect(nomeCanal("ia")).toBe("IA no WhatsApp");
    expect(nomeCanal("site")).toBe("Site");
    expect(faixaPagamento("pix", 1)).toBe("Pix");
    expect(faixaPagamento("cartao", 1)).toBe("Cartão 1x");
    expect(faixaPagamento("cartao", 12)).toBe("Cartão 2x a 12x");
    expect(faixaPagamento("cartao", 18)).toBe("Cartão 13x a 21x");
  });
  it("prazo do frete em dias pelo texto", () => {
    expect(prazoEmDias("Até 5 dias úteis")).toBe(5);
    expect(prazoEmDias("3 a 7 dias úteis")).toBe(7);
    expect(prazoEmDias("Pronta para retirar em até 1 dia útil, já montada")).toBe(1);
    expect(prazoEmDias("")).toBe(0);
  });
});
