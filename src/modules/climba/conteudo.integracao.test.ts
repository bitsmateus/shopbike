import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import { db } from "@/test/apoio";
import { admin, ctx, novoProduto, unico } from "@/test/loja";
import { buscarProdutosNovos, confirmarProvaveis, confirmarSugestoes, desligar, lerPagina, ligar, marcarSemPar, painelConteudo } from "./conteudo-repositorio";
import { limparCacheEnderecos, redirecionar } from "./repositorio";

const pagina = (nome: string, descricao: string) =>
  `<meta property="og:title" content="${nome} - Shopbike" /><div class="texto-descricao"><p>${descricao}</p><div class="descricao-item-estoque"></div></div>`;
const resposta = (html: string, status = 200) => (async () => new Response(html, { status })) as unknown as typeof fetch;
const conteudo = async (id: number) => (await db().select().from(schema.conteudoClimba).where(eq(schema.conteudoClimba.climbaId, id)))[0];
const produto = async (id: string) => (await db().select().from(schema.produto).where(eq(schema.produto.id, id)))[0];

describe("produtos da loja antiga", () => {
  it("lê a página, sugere pelo nome; ligar dá 301 exato e copia a descrição só para produto sem descrição", async () => {
    const u = await admin();
    const k = unico().toLowerCase();
    const base = 700_000 + Math.floor(Math.random() * 200_000);
    const { produtoId: semDesc } = await novoProduto(u);
    const { produtoId: comDesc } = await novoProduto(u);
    const nome = `Pedivela Teste ${k} 175mm`;
    await db().update(schema.produto).set({ nome: nome.toUpperCase(), descricao: "" }).where(eq(schema.produto.id, semDesc));
    await db().update(schema.produto).set({ descricao: "Escrita pela equipe" }).where(eq(schema.produto.id, comDesc));
    const caminhos = [`/pedivela-${k}/p/${base}`, `/pedivela-${k}-preto/p/${base + 1}`, `/outro-${k}/p/${base + 2}`, `/sumiu-${k}/p/${base + 3}`];
    await db()
      .insert(schema.enderecoClimba)
      .values(caminhos.map((caminho, i) => ({ caminho, tipo: "produto", climbaId: base + i })));
    const cs = [
      { id: semDesc, nome: nome.toUpperCase(), marca: null },
      { id: comDesc, nome: `CAPACETE ${k}`, marca: null },
    ];

    expect(await lerPagina(base, caminhos[0], cs, resposta(pagina(nome, "Coroas 48/38/28 &ccedil;")))).toBe(true);
    expect(await conteudo(base)).toMatchObject({ nome, descricao: "Coroas 48/38/28 ç", sugestaoId: semDesc, provavel: true, erro: null });
    expect(await lerPagina(base + 3, caminhos[3], cs, resposta("", 404))).toBe(false);
    expect(await conteudo(base + 3)).toMatchObject({ erro: "não existe mais na loja antiga" });
    await lerPagina(base + 1, caminhos[1], cs, resposta(pagina(`${nome} Preto`, "Outra cor")));
    await lerPagina(base + 2, caminhos[2], cs, resposta(pagina(`Selim ${k}`, "Selim novo")));

    // antes de ligar: endereço sem vínculo vai para a busca (302)
    limparCacheEnderecos();
    expect(await redirecionar(caminhos[0], new URLSearchParams())).toMatchObject({ status: 302 });

    // duas cores da loja antiga no mesmo produto novo: só a primeira descrição entra
    const r = await ligar(
      [
        { climbaId: base, produtoId: semDesc },
        { climbaId: base + 1, produtoId: semDesc },
        { climbaId: base + 2, produtoId: comDesc },
      ],
      u,
      ctx,
    );
    expect(r).toEqual({ ligados: 3, descricoes: 1, nomes: 1 });
    expect((await produto(semDesc)).descricao).toBe("Coroas 48/38/28 ç");
    // o nome da Bruning (maiúsculas) dá lugar ao da loja antiga; o nome escrito pela equipe fica
    expect((await produto(semDesc)).nome).toBe(nome);
    expect((await produto(comDesc)).nome).not.toContain("Selim");
    expect((await produto(comDesc)).descricao).toBe("Escrita pela equipe");
    const [p] = await db().select({ slug: schema.produto.slug }).from(schema.produto).where(eq(schema.produto.id, semDesc));
    expect(await redirecionar(caminhos[1], new URLSearchParams())).toMatchObject({ status: 301, destino: `/p/${p.slug}` });
    const hist = await db().select().from(schema.auditoria).where(eq(schema.auditoria.acao, "produto.loja_antiga"));
    expect(hist.filter((h) => (h.detalhe as { produtoId?: string })?.produtoId === semDesc).map((h) => h.descricao)).toEqual([
      expect.stringMatching(/e copiou a descrição e trocou o nome "PEDIVELA TESTE .*" pelo de lá$/),
      expect.not.stringMatching(/copiou/),
    ]);

    // desfazer volta o endereço ao provisório; a descrição copiada fica
    expect(await desligar(base + 2, u, ctx)).toEqual({ ok: true });
    expect(await redirecionar(caminhos[2], new URLSearchParams())).toMatchObject({ status: 302 });
    expect(await marcarSemPar(base + 2, true, u, ctx)).toEqual({ ok: true });
    expect(await marcarSemPar(base, true, u, ctx)).toMatchObject({ ok: false });
    const painel = await painelConteudo({ situacao: "sem_par", q: k });
    expect(painel.linhas.map((l) => l.climbaId)).toEqual([base + 2]);
  });

  it("confirma de uma vez só as prováveis abertas", async () => {
    const u = await admin();
    const k = unico().toLowerCase();
    const base = 900_000 + Math.floor(Math.random() * 90_000);
    const { produtoId } = await novoProduto(u);
    await db()
      .insert(schema.enderecoClimba)
      .values([
        { caminho: `/a-${k}/p/${base}`, tipo: "produto", climbaId: base },
        { caminho: `/b-${k}/p/${base + 1}`, tipo: "produto", climbaId: base + 1 },
      ]);
    await db()
      .insert(schema.conteudoClimba)
      .values([
        { climbaId: base, caminho: `/a-${k}/p/${base}`, nome: "A", lidoEm: new Date(), sugestaoId: produtoId, sugestaoNota: 95, provavel: true },
        { climbaId: base + 1, caminho: `/b-${k}/p/${base + 1}`, nome: "B", lidoEm: new Date(), sugestaoId: produtoId, sugestaoNota: 55, provavel: false },
      ]);
    const r = await confirmarProvaveis(u, ctx);
    expect(r.ligados).toBeGreaterThanOrEqual(1);
    expect((await conteudo(base)).produtoId).toBe(produtoId);
    expect((await conteudo(base + 1)).produtoId).toBeNull();
  });

  it("confirma as sugestões da aba Para escolher só da busca, e a busca do produto acha as palavras em qualquer ordem", async () => {
    const u = await admin();
    const k = unico().toLowerCase();
    const base = 990_000 + Math.floor(Math.random() * 9_000);
    const { produtoId } = await novoProduto(u);
    await db().update(schema.produto).set({ nome: `CAMISA JERSEY FURBO ${k.toUpperCase()} LILY FEMININA` }).where(eq(schema.produto.id, produtoId));
    const linhas = [
      { climbaId: base, nome: `Bicicleta ${k} Preta`, sugestaoId: produtoId as string | null },
      { climbaId: base + 1, nome: `Bicicleta ${k} Verde`, sugestaoId: null },
      { climbaId: base + 2, nome: `Camisa ${k} Lily`, sugestaoId: produtoId as string | null },
    ];
    await db()
      .insert(schema.enderecoClimba)
      .values(linhas.map((l) => ({ caminho: `/x-${l.climbaId}/p/${l.climbaId}`, tipo: "produto", climbaId: l.climbaId })));
    await db()
      .insert(schema.conteudoClimba)
      .values(linhas.map((l) => ({ climbaId: l.climbaId, caminho: `/x-${l.climbaId}/p/${l.climbaId}`, nome: l.nome, lidoEm: new Date(), sugestaoId: l.sugestaoId, sugestaoNota: 60, provavel: false })));

    // antes de ligar: ligar troca o nome em maiúsculas pelo da loja antiga
    expect((await buscarProdutosNovos(`Camisa Jersey Feminina ${k}`)).map((p) => p.id)).toContain(produtoId);
    expect((await painelConteudo({ situacao: "escolher", q: `bicicleta ${k}` })).sugeridas).toBe(1);
    const r = await confirmarSugestoes(`bicicleta ${k}`, u, ctx);
    expect(r.ligados).toBe(1);
    expect((await conteudo(base)).produtoId).toBe(produtoId);
    expect((await conteudo(base + 1)).produtoId).toBeNull(); // sem sugestão: fica
    expect((await conteudo(base + 2)).produtoId).toBeNull(); // fora da busca: fica

  });
});
