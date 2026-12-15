import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import { db } from "@/test/apoio";
import { admin, novoProduto } from "@/test/loja";
import { itensDoFeed, planilhaCatalogo, planilhaDuplicados, planilhaFotos, resumoCatalogo } from "./exportar";
import { adicionarFoto } from "./fotos";

const ctx = { ip: "10.0.0.9" };
const foto = async () => ({
  nome: "bike.jpg",
  dados: await sharp({ create: { width: 1200, height: 1200, channels: 3, background: "#c0392b" } })
    .jpeg()
    .toBuffer(),
});
const eanUnico = () => `789${String(Date.now()).slice(-9)}${Math.floor(Math.random() * 10)}`;

describe("exportação do catálogo", () => {
  it("feed traz a variação ativa com foto, EAN e link; sem foto fica fora; planilhas trazem a linha", async () => {
    const u = await admin();
    const com = await novoProduto(u, { preco: 150_000, estoque: 4 });
    const sem = await novoProduto(u, { preco: 90_000 });
    const ean = eanUnico();
    await db().update(schema.variacao).set({ ean }).where(eq(schema.variacao.id, com.variacaoId));
    const f = await adicionarFoto(com.produtoId, await foto(), "", u, ctx);
    expect(f.ok).toBe(true);
    const [v] = await db().select().from(schema.variacao).where(eq(schema.variacao.id, com.variacaoId));
    const [p] = await db().select().from(schema.produto).where(eq(schema.produto.id, com.produtoId));
    const [vSem] = await db().select().from(schema.variacao).where(eq(schema.variacao.id, sem.variacaoId));

    const itens = await itensDoFeed();
    const it1 = itens.find((i) => i.sku === v.sku)!;
    expect(it1).toMatchObject({ ean, grupo: p.slug, precoCentavos: 150_000, disponivel: 4, cor: "Preto", tamanho: "M" });
    expect(it1.link).toMatch(new RegExp(`/p/${p.slug}$`));
    expect(it1.imagem).toMatch(/\/api\/midia\/.+\.webp$/);
    expect(itens.find((i) => i.sku === vSem.sku)?.imagem).toBeNull();

    const cat = await planilhaCatalogo();
    expect(cat[0]).toContain("Disponível");
    const linha = cat.find((l) => l[6] === v.sku)!;
    expect(linha).toMatchObject({ 2: p.nome, 7: ean, 12: "1500,00", 15: 4, 19: 1 });

    const fotos = await planilhaFotos();
    expect(fotos.some((l) => l[0] === p.codigo && String(l[5]).includes("/api/midia/"))).toBe(true);

    const r = await resumoCatalogo();
    expect(r.ativos).toBeGreaterThanOrEqual(2);
    expect(r.ativosSemFoto).toBeGreaterThanOrEqual(1);
  });

  it("lista EANs usados em mais de uma variação", async () => {
    const u = await admin();
    const a = await novoProduto(u);
    const b = await novoProduto(u);
    const ean = eanUnico();
    await db().update(schema.variacao).set({ ean }).where(eq(schema.variacao.id, a.variacaoId));
    await db().update(schema.variacao).set({ ean }).where(eq(schema.variacao.id, b.variacaoId));
    const dup = await planilhaDuplicados();
    expect(dup.filter((l) => l[0] === ean)).toHaveLength(2);
  });
});
