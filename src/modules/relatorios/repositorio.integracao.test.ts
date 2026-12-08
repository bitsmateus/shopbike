import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import { adicionarItem, confirmarPagamento, criarCarrinho, criarPedido } from "@/modules/pedidos/repositorio";
import { db } from "@/test/apoio";
import { admin, entrada, formaTabela, ipUnico, novoProduto } from "@/test/loja";
import { resumoDashboard } from "./dashboard";
import { executarRelatorio, relatorioPorSlug } from "./definicoes";
import { baseDoBanco, dispositivoDe } from "./repositorio";

describe("base dos relatórios lida do banco", () => {
  it("pedido pago entra com itens, canal, pagamento, dispositivo e cliente novo; aguardando pagamento não conta como venda", async () => {
    const u = await admin();
    const { produtoId, variacaoId } = await novoProduto(u, { preco: 87_650, estoque: 5 });
    const forma = await formaTabela(u);

    const pagar = async (qtd: number, pago: boolean) => {
      const car = await criarCarrinho();
      const a = await adicionarItem(car, variacaoId, qtd);
      if (!a.ok) throw new Error(a.erro);
      const r = await criarPedido(car, await entrada(car, forma, { forma: "cartao", parcelas: 10 }), { ip: ipUnico(), navegador: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile" });
      if (!r.ok) throw new Error(r.erro);
      const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.numero, r.numero));
      if (pago) expect((await confirmarPagamento(p.id, "Cartão aprovado", { tipo: "sistema" })).ok).toBe(true);
      return p;
    };
    const p1 = await pagar(2, true);
    const p2 = await pagar(1, false);

    const b = await baseDoBanco();
    const v1 = b.vendas.find((v) => v.numero === String(p1.numero))!;
    const v2 = b.vendas.find((v) => v.numero === String(p2.numero))!;
    expect(v1).toMatchObject({ status: "Pago", canal: "Site", pagamento: "Cartão 2x a 12x", parcelas: 10, dispositivo: "Celular", total: p1.totalCentavos });
    expect(v1.itens).toEqual([expect.objectContaining({ produtoId, qtd: 2, preco: 87_650 })]);
    expect(v1.cliente.uf).toBe("SC");
    expect(v2.status).toBe("Aguardando pagamento");
    expect(b.produtos.find((p) => p.id === produtoId)).toMatchObject({ preco: 87_650 });

    // o mesmo pedido aparece no dashboard e nos relatórios
    const d = resumoDashboard(b);
    expect(d.maisVendidos.some((m) => m.qtd >= 2)).toBe(true);
    const e = executarRelatorio(relatorioPorSlug("relatorio-de-pedidos")!, { periodo: "hoje", comparar: "0" }, b);
    expect(e.linhas.find((l) => l.item === "Pago")?.pedidos).toBeGreaterThanOrEqual(1);
    expect(e.linhas.find((l) => l.item === "Aguardando pagamento")?.pedidos).toBeGreaterThanOrEqual(1);
  });

  it("dispositivo pelo navegador", () => {
    expect(dispositivoDe("Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari")).toBe("Celular");
    expect(dispositivoDe("Mozilla/5.0 (iPad; CPU OS 17_0)")).toBe("Tablet");
    expect(dispositivoDe("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("Computador");
    expect(dispositivoDe(null)).toBe("Computador");
  });
});
