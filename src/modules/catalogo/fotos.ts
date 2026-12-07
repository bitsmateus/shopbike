/*
 * Fotos do produto e imagem da categoria. Gravam na hora (não esperam o "Salvar" do formulário):
 * enviar, ordenar, trocar o texto alternativo e remover. Tudo vai para a auditoria.
 */
import "server-only";
import { and, asc, count, eq } from "drizzle-orm";
import { z } from "zod";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { altPadrao, MAX_FOTOS_PRODUTO } from "@/modules/midia";
import { apagarSoltas, criarMidia } from "@/modules/midia/servidor";
import { listarFotos, recalcularNota, type FotoProduto } from "./repositorio";

const { produto, produtoFoto, categoria } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

type Quem = Pick<UsuarioSessao, "id" | "nome">;
const auditar = (u: Quem, ctx: Contexto, acao: string, descricao: string, alvo: string, detalhe: Record<string, unknown>) =>
  registrar({ categoria: "acao", acao, descricao, usuario: u, alvo, detalhe, ip: ctx.ip });

export type ResultadoFotos = { ok: true; fotos: FotoProduto[]; avisos: string[] } | { ok: false; erro: string };

async function produtoBasico(id: string) {
  const [p] = await db().select({ id: produto.id, nome: produto.nome }).from(produto).where(eq(produto.id, id)).limit(1);
  return p ?? null;
}

export async function adicionarFoto(produtoId: string, arquivo: { dados: Buffer; nome: string }, cor: string, u: Quem, ctx: Contexto): Promise<ResultadoFotos> {
  const p = await produtoBasico(produtoId);
  if (!p) return { ok: false, erro: "Produto não encontrado. Salve o produto antes de enviar fotos." };
  const [{ n }] = await db().select({ n: count() }).from(produtoFoto).where(eq(produtoFoto.produtoId, produtoId));
  if (n >= MAX_FOTOS_PRODUTO) return { ok: false, erro: `Limite de ${MAX_FOTOS_PRODUTO} fotos por produto.` };

  const m = await criarMidia(arquivo.dados, arquivo.nome, u.id);
  if (!m.ok) return { ok: false, erro: `${arquivo.nome}: ${m.erro}` };
  const corLimpa = cor.trim().slice(0, 60);
  try {
    await db().insert(produtoFoto).values({ produtoId, midiaId: m.midia.id, ordem: n, alt: altPadrao(p.nome, corLimpa, n + 1).slice(0, 200), cor: corLimpa });
  } catch (e) {
    await apagarSoltas([m.midia.id]);
    throw e;
  }
  await recalcularNota(produtoId);
  await auditar(u, ctx, "produto.foto", `Enviou uma foto para o produto ${p.nome} (${m.midia.largura} × ${m.midia.altura}${corLimpa ? `, cor ${corLimpa}` : ""})`, p.nome, { produtoId, midiaId: m.midia.id });
  return { ok: true, fotos: await listarFotos(produtoId), avisos: m.avisos.map((a) => `${arquivo.nome}: ${a}`) };
}

export const FotosEntrada = z
  .array(
    z.object({
      id: z.string().uuid(),
      alt: z.string().trim().max(200, "Texto alternativo com até 200 caracteres."),
      cor: z.string().trim().max(60),
    }),
  )
  .max(MAX_FOTOS_PRODUTO);

/** Grava ordem (a da lista), texto alternativo e cor de todas as fotos do produto. */
export async function salvarFotos(produtoId: string, bruto: unknown, u: Quem, ctx: Contexto): Promise<ResultadoFotos> {
  const lido = FotosEntrada.safeParse(bruto);
  if (!lido.success) return { ok: false, erro: lido.error.issues[0]?.message ?? "Dados inválidos." };
  const p = await produtoBasico(produtoId);
  if (!p) return { ok: false, erro: "Produto não encontrado." };
  const antes = await listarFotos(produtoId);
  const lista = lido.data;
  if (lista.length !== antes.length || lista.some((f) => !antes.some((a) => a.id === f.id)))
    return { ok: false, erro: "As fotos mudaram em outra tela. Recarregue a página." };
  if (lista.some((f) => !f.alt)) return { ok: false, erro: "Toda foto precisa de texto alternativo (quem usa leitor de tela e o Google dependem dele)." };

  const mudancas: string[] = [];
  if (lista.some((f, i) => antes[i].id !== f.id)) mudancas.push(lista[0].id !== antes[0]?.id ? "ordem e capa" : "ordem");
  if (lista.some((f) => antes.find((a) => a.id === f.id)!.alt !== f.alt)) mudancas.push("texto alternativo");
  if (lista.some((f) => antes.find((a) => a.id === f.id)!.cor !== f.cor)) mudancas.push("cor");
  if (!mudancas.length) return { ok: true, fotos: antes, avisos: [] };

  await db().transaction(async (tx) => {
    for (const [i, f] of lista.entries())
      await tx.update(produtoFoto).set({ ordem: i, alt: f.alt, cor: f.cor }).where(and(eq(produtoFoto.id, f.id), eq(produtoFoto.produtoId, produtoId)));
  });
  await auditar(u, ctx, "produto.foto", `Alterou as fotos do produto ${p.nome}: ${mudancas.join(", ")}`, p.nome, { produtoId });
  return { ok: true, fotos: await listarFotos(produtoId), avisos: [] };
}

export async function removerFoto(produtoId: string, fotoId: string, u: Quem, ctx: Contexto): Promise<ResultadoFotos> {
  const p = await produtoBasico(produtoId);
  if (!p) return { ok: false, erro: "Produto não encontrado." };
  const [f] = await db().delete(produtoFoto).where(and(eq(produtoFoto.id, fotoId), eq(produtoFoto.produtoId, produtoId))).returning();
  if (!f) return { ok: false, erro: "Foto não encontrada (já removida?)." };
  // refaz a ordem 0, 1, 2… sem buracos
  const resto = await db().select({ id: produtoFoto.id }).from(produtoFoto).where(eq(produtoFoto.produtoId, produtoId)).orderBy(asc(produtoFoto.ordem), asc(produtoFoto.criadoEm));
  for (const [i, r] of resto.entries()) await db().update(produtoFoto).set({ ordem: i }).where(eq(produtoFoto.id, r.id));
  await apagarSoltas([f.midiaId]);
  await recalcularNota(produtoId);
  await auditar(u, ctx, "produto.foto", `Removeu uma foto do produto ${p.nome}`, p.nome, { produtoId, midiaId: f.midiaId });
  return { ok: true, fotos: await listarFotos(produtoId), avisos: [] };
}

/* ---------------------------------------------------------------- categoria */

export async function definirImagemCategoria(categoriaId: string, arquivo: { dados: Buffer; nome: string } | null, u: Quem, ctx: Contexto): Promise<{ ok: true; imagemId: string | null; avisos: string[] } | { ok: false; erro: string }> {
  const [c] = await db().select().from(categoria).where(eq(categoria.id, categoriaId)).limit(1);
  if (!c) return { ok: false, erro: "Categoria não encontrada." };
  let imagemId: string | null = null;
  let avisos: string[] = [];
  if (arquivo) {
    const m = await criarMidia(arquivo.dados, arquivo.nome, u.id);
    if (!m.ok) return { ok: false, erro: m.erro };
    imagemId = m.midia.id;
    avisos = m.avisos;
  }
  await db().update(categoria).set({ imagemId }).where(eq(categoria.id, categoriaId));
  if (c.imagemId) await apagarSoltas([c.imagemId]);
  await auditar(u, ctx, "categoria.alterada", `${arquivo ? (c.imagemId ? "Trocou" : "Pôs") : "Tirou"} a imagem da categoria ${c.nome}`, c.nome, { categoriaId });
  return { ok: true, imagemId, avisos };
}

