import { beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { schema } from "@/db";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import { anonimizarCliente } from "@/modules/clientes/painel";
import { adicionarItem, criarCarrinho, criarPedido } from "@/modules/pedidos/repositorio";
import { db } from "@/test/apoio";
import { admin, cpf, ctx, entrada, formaTabela, ipUnico, novoProduto } from "@/test/loja";
import * as repo from "./repositorio";

let adm: UsuarioSessao;
beforeAll(async () => {
  adm = await admin();
});

/** Compra do produto por um CPF novo; devolve o cliente e o pedido. */
async function comprar(variacaoId: string, formaId: string) {
  const car = await criarCarrinho();
  await adicionarItem(car, variacaoId, 1);
  const r = await criarPedido(car, await entrada(car, formaId, { contato: { nome: "Carla Mendes Rocha", documento: cpf(), email: "carla@exemplo.com", whatsapp: "48999990000" } }), { ip: ipUnico() });
  if (!r.ok) throw new Error(r.erro);
  const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.token, r.token));
  return { pedidoId: p.id, clienteId: p.clienteId! };
}

describe("avaliações", () => {
  it("só quem comprou (enviado/entregue, e-mail confirmado) avalia; moderação publica e entra no resumo", async () => {
    const { produtoId, variacaoId } = await novoProduto(adm, { estoque: 5 });
    const formaId = await formaTabela(adm);
    const { pedidoId, clienteId } = await comprar(variacaoId, formaId);
    const nota = { nota: 4, titulo: "Boa", texto: "Chegou rápido e bem embalado." };

    expect(await repo.situacaoAvaliacao(null, produtoId)).toEqual({ pode: false, motivo: "entrar" });
    // pedido ainda aguardando pagamento
    expect(await repo.situacaoAvaliacao(clienteId, produtoId)).toEqual({ pode: false, motivo: "sem_compra" });
    await db().update(schema.pedido).set({ status: "enviado" }).where(eq(schema.pedido.id, pedidoId));
    // enviado, mas o e-mail do pedido não foi confirmado na conta
    expect(await repo.avaliar(clienteId, produtoId, nota)).toMatchObject({ ok: false });
    await db().update(schema.cliente).set({ emailsConfirmados: ["carla@exemplo.com"] }).where(eq(schema.cliente.id, clienteId));
    expect(await repo.situacaoAvaliacao(clienteId, produtoId)).toEqual({ pode: true, existente: null });

    expect(await repo.avaliar(clienteId, produtoId, nota)).toEqual({ ok: true });
    expect(await repo.avaliar(clienteId, produtoId, { ...nota, nota: 5 })).toEqual({ ok: true }); // edita, não duplica
    expect((await repo.avaliacoesDoProduto(produtoId)).resumo.total).toBe(0); // pendente não aparece
    const [a] = await db().select().from(schema.avaliacao).where(eq(schema.avaliacao.produtoId, produtoId));
    expect((await repo.filaModeracao("pendente", 1000)).some((i) => i.tipo === "avaliacao" && i.id === a.id)).toBe(true);
    expect(a).toMatchObject({ nota: 5, nomePublico: "Carla R.", pedidoId, status: "pendente" });

    expect(await repo.moderarAvaliacao(a.id, "publicar", "Obrigado, Carla!", adm, ctx)).toEqual({ ok: true });
    const pub = await repo.avaliacoesDoProduto(produtoId);
    expect(pub.resumo).toMatchObject({ media: 5, total: 1 });
    expect(pub.lista[0]).toMatchObject({ nome: "Carla R.", verificada: true, resposta: "Obrigado, Carla!" });
    const auds = await db().select().from(schema.auditoria).where(sql`${schema.auditoria.detalhe}->>'avaliacaoId' = ${a.id}`);
    expect(auds.map((x) => x.acao)).toEqual(["avaliacao.publicada"]);
    expect(auds[0].descricao).not.toMatch(/Carla|embalado/);

    // LGPD: o cliente sai, a avaliação fica sem o nome
    expect(await anonimizarCliente(clienteId, "Carla Mendes Rocha", { id: adm.id, nome: adm.nome }, ctx, async () => {})).toEqual({ ok: true });
    const [depois] = await db().select().from(schema.avaliacao).where(eq(schema.avaliacao.id, a.id));
    expect(depois).toMatchObject({ clienteId: null, nomePublico: "Cliente", status: "publicada" });
  });
});

describe("perguntas", () => {
  it("visitante pergunta; só aparece respondida; limite por rede", async () => {
    const { produtoId } = await novoProduto(adm);
    const ip = ipUnico();
    expect(await repo.perguntar(produtoId, { nome: "Rui", texto: "curta" }, null, { ip })).toMatchObject({ ok: false });
    expect(await repo.perguntar(produtoId, { nome: "Rui Costa", texto: "Serve no quadro aro 29?" }, null, { ip })).toEqual({ ok: true });
    expect(await repo.perguntasDoProduto(produtoId)).toEqual([]);
    const [q] = await db().select().from(schema.pergunta).where(eq(schema.pergunta.produtoId, produtoId));
    expect(q.nomePublico).toBe("Rui C.");
    expect(await repo.moderarPergunta(q.id, "publicar", "", adm, ctx)).toMatchObject({ ok: false, erro: expect.stringMatching(/resposta/) });
    expect(await repo.moderarPergunta(q.id, "publicar", "Serve sim.", adm, ctx)).toEqual({ ok: true });
    expect(await repo.perguntasDoProduto(produtoId)).toEqual([expect.objectContaining({ texto: "Serve no quadro aro 29?", resposta: "Serve sim." })]);
    expect((await repo.resumoModeracao()).horasResposta).not.toBeNull();

    for (let i = 0; i < 4; i++) expect((await repo.perguntar(produtoId, { nome: "Rui Costa", texto: `Pergunta número ${i} aqui` }, null, { ip })).ok).toBe(true);
    expect(await repo.perguntar(produtoId, { nome: "Rui Costa", texto: "Mais uma pergunta aqui" }, null, { ip })).toMatchObject({ ok: false, erro: expect.stringMatching(/Muitas perguntas/) });
  });
});
