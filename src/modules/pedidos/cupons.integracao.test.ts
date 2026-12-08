import { afterAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { schema } from "@/db";
import { criarUsuario, db } from "@/test/apoio";
import { admin, ctx, entrada, formaTabela, novoProduto, unico } from "@/test/loja";
import { salvarCupom } from "./cupons";
import { adicionarItem, criarCarrinho, criarPedido, definirCupom, visaoDoCarrinho } from "./repositorio";

const criados: string[] = [];
afterAll(async () => {
  // automáticos valem para a loja toda: desliga os do teste
  if (criados.length) await db().update(schema.cupom).set({ ativo: false }).where(inArray(schema.cupom.codigo, criados));
});

const base = { descricao: "", abrangencia: "produtos", minimoCentavos: 0, limiteUsos: null, usosPorDocumento: null, primeiraCompra: false, acumulaPix: true, inicio: null, fim: null, ativo: true, automatico: false, vendedorId: null };

describe("cupom automático e cupom do vendedor", () => {
  it("o automático que dá mais desconto entra sozinho; o código digitado ganha; o do vendedor atribui a venda", async () => {
    const u = await admin();
    const vendedor = await criarUsuario({ perfil: "Vendedor", nome: `Vendedor ${unico()}` });
    const { produtoId, variacaoId } = await novoProduto(u, { estoque: 10, preco: 10_000 });
    const formaId = await formaTabela(u);
    const k = unico().toUpperCase();
    const novo = async (codigo: string, o: Record<string, unknown>) => {
      criados.push(codigo);
      const r = await salvarCupom({ ...base, codigo, tipo: "percentual", valor: 5, alvoIds: [produtoId], ...o }, u, ctx);
      if (!r.ok) throw new Error(JSON.stringify(r));
    };
    await novo(`AUTO5${k}`, { automatico: true, valor: 5 });
    await novo(`AUTO10${k}`, { automatico: true, valor: 10 });
    await novo(`VEND${k}`, { valor: 3, vendedorId: vendedor.id });
    expect(await salvarCupom({ ...base, codigo: `ERRO${k}`, tipo: "percentual", valor: 3, alvoIds: [produtoId], automatico: true, vendedorId: vendedor.id }, u, ctx)).toMatchObject({ ok: false });

    const car = await criarCarrinho();
    await adicionarItem(car, variacaoId, 1);
    const v = await visaoDoCarrinho(car, { freteFormaId: formaId, forma: "cartao", parcelas: 1 }, "88701000");
    expect(v.cupom).toMatchObject({ codigo: `AUTO10${k}`, ok: true, automatico: true, descontoCentavos: 1_000 });
    const r = await criarPedido(car, await entrada(car, formaId, { forma: "cartao" }), ctx);
    if (!r.ok) throw new Error(r.erro);
    const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.token, r.token));
    expect(p).toMatchObject({ cupomCodigo: `AUTO10${k}`, descontoCupomCentavos: 1_000, vendedorId: null });

    // digitou o do vendedor (menor): vale o digitado e a venda vai para o vendedor
    const car2 = await criarCarrinho();
    await adicionarItem(car2, variacaoId, 1);
    await definirCupom(car2, `VEND${k}`);
    const v2 = await visaoDoCarrinho(car2, { freteFormaId: formaId, forma: "cartao", parcelas: 1 }, "88701000");
    expect(v2.cupom).toMatchObject({ codigo: `VEND${k}`, automatico: false, descontoCentavos: 300 });
    const r2 = await criarPedido(car2, await entrada(car2, formaId, { forma: "cartao" }), ctx);
    if (!r2.ok) throw new Error(r2.erro);
    const [p2] = await db().select().from(schema.pedido).where(eq(schema.pedido.token, r2.token));
    expect(p2).toMatchObject({ cupomCodigo: `VEND${k}`, descontoCupomCentavos: 300, vendedorId: vendedor.id });
  });
});
