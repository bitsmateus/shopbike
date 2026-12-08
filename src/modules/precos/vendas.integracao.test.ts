import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import { adicionarItem, cancelarPedido, confirmarPagamento, criarCarrinho, criarPedido } from "@/modules/pedidos/repositorio";
import { db } from "@/test/apoio";
import { admin, ctx, entrada, formaTabela, ipUnico, novoProduto, unico } from "@/test/loja";
import { aplicarPromocao, vendasDasPromocoes } from "./repositorio";

const hoje = (soma = 0) => new Date(Date.now() + soma * 864e5).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

describe("vendas da promoção", () => {
  it("soma os itens da promoção em pedidos vendidos no período; cancelado não conta", async () => {
    const u = await admin();
    const { produtoId, variacaoId } = await novoProduto(u, { preco: 10_000, estoque: 10 });
    const r = await aplicarPromocao({ nome: `Promo ${unico()}`, filtro: { modo: "produtos", ids: [produtoId] }, filtroTexto: "teste", incluirSeminovas: false, desconto: { tipo: "percentual", valor: 20 }, inicio: hoje(), fim: hoje(5), excluidos: [] }, u, ctx);
    if (!r.ok) throw new Error(r.erro);
    expect((await vendasDasPromocoes([r.id])).get(r.id)).toBe(0);

    const formaId = await formaTabela(u);
    const comprar = async (qtd: number) => {
      const car = await criarCarrinho();
      await adicionarItem(car, variacaoId, qtd);
      const p = await criarPedido(car, await entrada(car, formaId, { forma: "cartao" }), { ip: ipUnico() });
      if (!p.ok) throw new Error(p.erro);
      const [ped] = await db().select().from(schema.pedido).where(eq(schema.pedido.token, p.token));
      return ped.id;
    };
    const pago = await comprar(2);
    const aberto = await comprar(1);
    expect(await confirmarPagamento(pago, "Pago (teste)", { tipo: "sistema" })).toMatchObject({ ok: true });
    expect((await vendasDasPromocoes([r.id])).get(r.id)).toBe(16_000); // 2 × R$ 80 (aguardando pagamento não conta)
    await cancelarPedido(aberto, "teste", { tipo: "sistema" });
    expect((await vendasDasPromocoes([r.id])).get(r.id)).toBe(16_000);
  });
});
