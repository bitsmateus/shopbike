import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema } from "@/db";
import { redirecionar } from "@/modules/climba/repositorio";
import { db } from "@/test/apoio";
import { admin, ctx, novoProduto, unico } from "@/test/loja";
import { aplicarCategoriasDosGrupos, criarELigarSugeridas, gruposDaBruning, ligarGrupo } from "./grupos-bruning-repositorio";
import { salvarCategoria } from "./repositorio";

/** Produto "da Bruning": o de teste com grupo e subgrupo. */
async function daBruning(grupo: string, subgrupo: string) {
  const u = await admin();
  const p = await novoProduto(u);
  await db()
    .update(schema.produto)
    .set({ erpDados: { grupo, subgrupo, marca: "", referencia: "", unidade: "UN" } })
    .where(eq(schema.produto.id, p.produtoId));
  return p.produtoId;
}
const categoriasDe = (produtoId: string) => db().select().from(schema.produtoCategoria).where(eq(schema.produtoCategoria.produtoId, produtoId));

describe("categorias pelos grupos da Bruning", () => {
  it("ligar um subgrupo dá a categoria a quem não tem; o grupo inteiro cobre os outros; escolha à mão não muda", async () => {
    const u = await admin();
    const k = unico();
    const grupo = `GRUPO ${k}`.toUpperCase();
    const a = await daBruning(grupo, "PNEU");
    const b = await daBruning(grupo, "SELIM");
    const manual = await daBruning(grupo, "PNEU");
    const cPneu = await salvarCategoria({ nome: `Pneu ${k}`, slug: "", paiId: null, ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" }, u, ctx);
    const cGrupo = await salvarCategoria({ nome: `Peças ${k}`, slug: "", paiId: null, ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" }, u, ctx);
    const cOutra = await salvarCategoria({ nome: `Outra ${k}`, slug: "", paiId: null, ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" }, u, ctx);
    if (!cPneu.ok || !cGrupo.ok || !cOutra.ok) throw new Error("categoria");
    await db().insert(schema.produtoCategoria).values({ produtoId: manual, categoriaId: cOutra.id, principal: true });

    const r = await ligarGrupo(grupo, "PNEU", cPneu.id, u, ctx);
    expect(r).toMatchObject({ ok: true, aplicados: 1 });
    expect(await categoriasDe(a)).toEqual([expect.objectContaining({ categoriaId: cPneu.id, principal: true })]);
    expect(await categoriasDe(b)).toEqual([]);
    expect((await categoriasDe(manual)).map((c) => c.categoriaId)).toEqual([cOutra.id]);

    await ligarGrupo(grupo, "", cGrupo.id, u, ctx);
    expect((await categoriasDe(b)).map((c) => c.categoriaId)).toEqual([cGrupo.id]);

    // produto que chega depois (sincronização) também recebe; rodar de novo não duplica
    const novo = await daBruning(grupo, "PNEU");
    expect(await aplicarCategoriasDosGrupos()).toBeGreaterThanOrEqual(1);
    await aplicarCategoriasDosGrupos();
    expect((await categoriasDe(novo)).map((c) => c.categoriaId)).toEqual([cPneu.id]);

    const linhas = (await gruposDaBruning()).filter((l) => l.grupo === grupo);
    expect(linhas.find((l) => l.subgrupo === "PNEU")).toMatchObject({ produtos: 3, semCategoria: 0, ligada: { id: cPneu.id } });
    expect(linhas.find((l) => l.subgrupo === "SELIM")).toMatchObject({ ligada: null, peloGrupo: { id: cGrupo.id } });
    const [aud] = await db()
      .select()
      .from(schema.auditoria)
      .where(and(eq(schema.auditoria.acao, "categoria.bruning"), eq(schema.auditoria.usuarioId, u.id)));
    expect(aud.descricao).toMatch(/^Ligou .+ › Pneu à categoria Pneu/);
  });

  it("sugestões: cria mãe e filha com o endereço da loja antiga, liga, aplica, e o 301 da Climba acha a categoria", async () => {
    const u = await admin();
    const k = unico().replace(/[^a-z0-9]/g, "");
    const grupo = `GRP${k}`.toUpperCase();
    const pai = `grp${k}`;
    const filha = `camara${k}-3`;
    await db()
      .insert(schema.enderecoClimba)
      .values([
        { caminho: `/${pai}/c/9${k.length}1`, tipo: "categoria", climbaId: 91 },
        { caminho: `/${pai}/${filha}/c/9${k.length}2`, tipo: "categoria", climbaId: 92 },
      ]);
    const p = await daBruning(grupo, `CAMARA${k.toUpperCase()}`);
    const r = await criarELigarSugeridas(u, ctx);
    expect(r.ok).toBe(true);
    const [cf] = await db().select().from(schema.categoria).where(eq(schema.categoria.slug, filha));
    const [cp] = await db().select().from(schema.categoria).where(eq(schema.categoria.slug, pai));
    expect(cf).toMatchObject({ paiId: cp.id, ativo: true });
    expect(cp.nome).toBe(`Grp${k}`);
    expect((await categoriasDe(p)).map((c) => c.categoriaId)).toEqual([cf.id]);
    // rodar de novo não cria de novo
    await criarELigarSugeridas(u, ctx);
    expect(await db().select().from(schema.categoria).where(eq(schema.categoria.slug, filha))).toHaveLength(1);
    const destino = await redirecionar(`/${pai}/${filha}/c/9${k.length}2`, new URLSearchParams());
    expect(destino).toMatchObject({ destino: `/c/${filha}`, status: 301 });
  });
});
