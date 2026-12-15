import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import { PERFIS_PADRAO } from "@/modules/auth/permissoes";
import { adicionarItem, criarCarrinho, criarPedido } from "@/modules/pedidos/repositorio";
import { db } from "@/test/apoio";
import { admin, entrada, formaTabela, ipUnico, novoProduto } from "@/test/loja";
import { buscarNoPainel } from "./busca";

const perfil = (nome: string) => PERFIS_PADRAO.find((p) => p.nome === nome)!.permissoes;
const TODAS = perfil("Administrador");

async function pedidoDeTeste() {
  const u = await admin();
  const prod = await novoProduto(u, { preco: 30_000, estoque: 5 });
  const car = await criarCarrinho();
  await adicionarItem(car, prod.variacaoId, 1);
  const r = await criarPedido(car, await entrada(car, await formaTabela(u)), { ip: ipUnico(), navegador: "Mozilla/5.0 Teste" });
  if (!r.ok) throw new Error(r.erro);
  const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.numero, r.numero));
  const [produto] = await db().select().from(schema.produto).where(eq(schema.produto.id, prod.produtoId));
  const [v] = await db().select().from(schema.variacao).where(eq(schema.variacao.id, prod.variacaoId));
  return { p, produto, sku: v.sku };
}

describe("busca global do painel", () => {
  it("acha pedido pelo número (com ou sem #), cliente pelo CPF e produto pelo SKU", async () => {
    const { p, produto, sku } = await pedidoDeTeste();
    const porNumero = await buscarNoPainel(`#${p.numero}`, TODAS);
    expect(porNumero.find((r) => r.grupo === "Pedidos")).toMatchObject({ titulo: `#${p.numero} · Ana Souza`, href: `/admin/pedidos?pedido=${p.numero}` });

    const doc = p.contato.documento;
    const porDoc = await buscarNoPainel(doc.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4"), TODAS);
    expect(porDoc.find((r) => r.grupo === "Clientes")).toMatchObject({ href: `/admin/clientes/${p.clienteId}` });

    const porSku = await buscarNoPainel(sku, TODAS);
    expect(porSku.find((r) => r.grupo === "Produtos")).toMatchObject({ titulo: produto.nome, href: `/admin/catalogo/${produto.id}` });
  });

  it("cada grupo só para quem tem a permissão; busca curta não procura", async () => {
    const { p, sku } = await pedidoDeTeste();
    const catalogo = await buscarNoPainel(String(p.numero), perfil("Cadastro/catálogo"));
    expect(catalogo.some((r) => r.grupo === "Pedidos")).toBe(false);
    expect((await buscarNoPainel(sku, perfil("Analista de risco"))).some((r) => r.grupo === "Produtos")).toBe(false);
    expect(await buscarNoPainel(sku, [])).toEqual([]);
    expect(await buscarNoPainel("a", TODAS)).toEqual([]);
  });
});
