import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { gzipSync, strToU8 } from "fflate";
import { schema } from "@/db";
import { auditoriaDe, db } from "@/test/apoio";
import { admin, ctx, novoProduto, unico } from "@/test/loja";
import { definirDestino, destinoDePaginaClimba, importarSitemap, limparCacheEnderecos, painelEnderecos, redirecionar, textoDoSitemap, vincularEnderecos } from "./repositorio";

const k = unico().toLowerCase();
const url = (c: string) => `<url><loc>https://www.shopbike.com.br${c}</loc></url>`;
const linha = async (c: string) => (await db().select().from(schema.enderecoClimba).where(eq(schema.enderecoClimba.caminho, c)))[0];

describe("endereços da Climba", () => {
  it("importa o sitemap (também .gz), resolve e conta as visitas; vínculo e manual vencem o slug", async () => {
    const u = await admin();
    const { produtoId } = await novoProduto(u);
    const [p] = await db().select({ slug: schema.produto.slug }).from(schema.produto).where(eq(schema.produto.id, produtoId));
    const [cat] = await db().insert(schema.categoria).values({ nome: `Peças ${k}`, slug: `pecas-${k}` }).returning();

    const igual = `/${p.slug}/p/91${k.length}`;
    const outro = `/bike-antiga-${k}/p/92001`;
    const categoria = `/pecas-${k}/suspensao-${k}/c/673`;
    const pagina = `/contato-${k}`;
    const xml = `<urlset>${url("/")}${url(igual)}${url(outro)}${url(categoria)}${url(`/marcas/marca-${k}-2`)}${url(pagina)}${url("/a/b/x.php")}</urlset>`;
    // a Climba entrega o sitemap comprimido
    const r = await importarSitemap(textoDoSitemap(gzipSync(strToU8(xml))), u, ctx);
    expect(r).toEqual({ lidos: 6, novos: 5, ignorados: 1 });
    expect(await auditoriaDe(u.id)).toContain("climba.sitemap_importado");
    // importar de novo não duplica nem apaga
    expect((await importarSitemap(xml, u, ctx)).novos).toBe(0);

    // produto com o mesmo slug: 301 direto, levando a utm
    limparCacheEnderecos();
    expect(await redirecionar(igual, new URLSearchParams("utm_source=google"))).toMatchObject({ status: 301, destino: `/p/${p.slug}?utm_source=google` });
    expect((await linha(igual)).acessos).toBe(1);
    // sem vínculo: busca provisória (302)
    expect(await redirecionar(outro, new URLSearchParams())).toMatchObject({ status: 302, destino: `/busca?q=bike+antiga+${k}` });
    // vínculo da exportação (id da Climba → produto): 301
    expect(await vincularEnderecos([{ tipo: "produto", climbaId: 92001, alvoId: produtoId }])).toEqual({ vinculados: 1 });
    expect(await redirecionar(outro, new URLSearchParams())).toMatchObject({ status: 301, destino: `/p/${p.slug}`, como: "vinculo" });
    // categoria filha que não existe: vai para a mãe, provisório
    expect(await redirecionar(categoria + "/pagina-2", new URLSearchParams())).toMatchObject({ status: 302, destino: `/c/${cat.slug}` });
    // manual vence (auditado)
    expect(await definirDestino(categoria, "https://golpe.com", u, ctx)).toMatchObject({ ok: false });
    expect(await definirDestino(categoria, `/c/${cat.slug}?ordem=preco`, u, ctx)).toEqual({ ok: true });
    expect(await auditoriaDe(u.id)).toContain("climba.destino_alterado");
    expect(await redirecionar(categoria, new URLSearchParams())).toMatchObject({ status: 301, destino: `/c/${cat.slug}?ordem=preco` });

    // página institucional sem página no editor: 404 até ganhar destino manual
    expect(await destinoDePaginaClimba(pagina.slice(1))).toBeNull();
    await definirDestino(pagina, "/fale-conosco", u, ctx);
    expect(await destinoDePaginaClimba(pagina.slice(1))).toBe("/fale-conosco");

    // o produto saiu do ar: o vínculo deixa de valer e volta o provisório
    await db().update(schema.produto).set({ status: "inativo" }).where(eq(schema.produto.id, produtoId));
    limparCacheEnderecos();
    expect(await redirecionar(outro, new URLSearchParams())).toMatchObject({ status: 302 });

    const painel = await painelEnderecos({ q: k });
    // o slug do produto do teste não tem o sufixo k: os outros 4 endereços
    expect(painel.total).toBe(4);
    expect(painel.linhas.map((l) => l.caminho)).toContain(outro);
    expect(painel.contagem.certo).toBeGreaterThanOrEqual(2);
    // o mais visitado primeiro
    expect(painel.linhas[0].acessos).toBeGreaterThanOrEqual(painel.linhas[1].acessos);
  });

  it("endereço que não é da Climba não é tratado", async () => {
    expect(await redirecionar("/p/qualquer", new URLSearchParams())).toBeNull();
  });
});
