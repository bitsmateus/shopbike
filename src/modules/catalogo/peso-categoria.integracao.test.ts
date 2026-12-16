import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema } from "@/db";
import { db } from "@/test/apoio";
import { admin, ctx, novoProduto, unico } from "@/test/loja";
import { aplicarPesosPadrao, salvarPesoPadrao } from "./peso-categoria-repositorio";
import { obterProduto, entradaDoProduto, salvarCategoria, salvarProduto } from "./repositorio";

const vazia = { slug: "", ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" };
const pesoDe = async (id: string) => (await db().select().from(schema.produto).where(eq(schema.produto.id, id)))[0];

describe("peso padrão por categoria", () => {
  it("produto sem peso recebe o padrão da categoria mãe; o peso digitado nunca é trocado; mudar o padrão atualiza só os estimados", async () => {
    const u = await admin();
    const k = unico();
    const mae = await salvarCategoria({ ...vazia, nome: `Peças ${k}`, paiId: null }, u, ctx);
    if (!mae.ok) throw new Error("mae");
    const filha = await salvarCategoria({ ...vazia, nome: `Pneu ${k}`, paiId: mae.id }, u, ctx);
    if (!filha.ok) throw new Error("filha");
    const semPeso = await novoProduto(u, { categoriaId: filha.id });
    const comPeso = await novoProduto(u, { categoriaId: filha.id, peso: 950 });
    await db().update(schema.produto).set({ pesoGramas: null, alturaCm: 7 }).where(eq(schema.produto.id, semPeso.produtoId));

    // padrão na mãe vale para a filha; só a medida que falta é preenchida
    const r = await salvarPesoPadrao(mae.id, { pesoGramas: 800, alturaCm: 10, larguraCm: 60, comprimentoCm: 60 }, u, ctx);
    expect(r).toMatchObject({ ok: true, aplicados: 1 });
    expect(await pesoDe(semPeso.produtoId)).toMatchObject({ pesoGramas: 800, alturaCm: 7, larguraCm: 60, comprimentoCm: 60, pesoEstimado: true });
    expect(await pesoDe(comPeso.produtoId)).toMatchObject({ pesoGramas: 950, pesoEstimado: false });

    // padrão próprio da filha vence o da mãe e atualiza o estimado
    await salvarPesoPadrao(filha.id, { pesoGramas: 900, alturaCm: null, larguraCm: null, comprimentoCm: null }, u, ctx);
    expect(await pesoDe(semPeso.produtoId)).toMatchObject({ pesoGramas: 900, pesoEstimado: true });
    expect(await aplicarPesosPadrao()).toBe(0);

    // salvar o produto sem mexer no peso: continua estimado; digitar outro peso: vira real
    const p = await obterProduto(semPeso.produtoId);
    if (!p) throw new Error("produto");
    expect((await salvarProduto({ ...entradaDoProduto(p), id: p.id }, u, ctx)).ok).toBe(true);
    expect(await pesoDe(semPeso.produtoId)).toMatchObject({ pesoGramas: 900, pesoEstimado: true });
    expect((await salvarProduto({ ...entradaDoProduto(p), id: p.id, pesoGramas: 870 }, u, ctx)).ok).toBe(true);
    expect(await pesoDe(semPeso.produtoId)).toMatchObject({ pesoGramas: 870, pesoEstimado: false });
    await salvarPesoPadrao(filha.id, { pesoGramas: 1_200, alturaCm: null, larguraCm: null, comprimentoCm: null }, u, ctx);
    expect(await pesoDe(semPeso.produtoId)).toMatchObject({ pesoGramas: 870, pesoEstimado: false });

    // auditoria com antes e depois
    const [a] = await db()
      .select()
      .from(schema.auditoria)
      .where(and(eq(schema.auditoria.alvo, `Peças ${k}`), eq(schema.auditoria.acao, "categoria.peso_padrao")));
    expect(a).toMatchObject({ acao: "categoria.peso_padrao" });
  });
});
