import { describe, expect, it } from "vitest";
import { comprasLigadas, rotaDeCompra } from "./compras";

describe("compras na loja", () => {
  it("desligadas por padrão; só 'sim' liga", () => {
    expect(comprasLigadas({})).toBe(false);
    expect(comprasLigadas({ LOJA_COMPRAS: "1" })).toBe(false);
    expect(comprasLigadas({ LOJA_COMPRAS: "sim" })).toBe(true);
  });

  it("rotas da compra", () => {
    for (const r of ["/carrinho", "/checkout", "/pagar/abc", "/pedido/xyz"]) expect(rotaDeCompra(r)).toBe(true);
    for (const r of ["/", "/p/bike", "/c/mtb", "/pedidos-especiais", "/carrinhos", "/conta/pedidos"]) expect(rotaDeCompra(r)).toBe(false);
  });
});
