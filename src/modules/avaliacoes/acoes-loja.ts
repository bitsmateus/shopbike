"use server";

/*
 * Página do produto: avaliar (cliente logado que comprou) e perguntar (qualquer visitante).
 * O campo `site` é armadilha para robô: preenchido, finge que deu certo e não grava.
 */
import { z } from "zod";
import { clienteLogado } from "@/modules/clientes/sessao";
import { contexto } from "@/modules/pedidos/borda";
import * as repo from "./repositorio";

export type RespostaLoja = { ok: true } | { ok: false; erro: string };
const Id = z.string().uuid();

export async function situacaoAvaliacao(produtoId: string): Promise<repo.SituacaoAvaliacao> {
  const p = Id.safeParse(produtoId);
  if (!p.success) return { pode: false, motivo: "sem_compra" };
  const c = await clienteLogado();
  return repo.situacaoAvaliacao(c?.id ?? null, p.data);
}

export async function avaliarProduto(produtoId: string, entrada: unknown): Promise<RespostaLoja> {
  const p = Id.safeParse(produtoId);
  if (!p.success) return { ok: false, erro: "Produto inválido." };
  const c = await clienteLogado();
  if (!c) return { ok: false, erro: "Entre na sua conta para avaliar." };
  return repo.avaliar(c.id, p.data, entrada);
}

const Pergunta = z.object({ nome: z.string().max(120), texto: z.string().max(1000), site: z.string().max(200).default("") });

export async function perguntarProduto(produtoId: string, entrada: unknown): Promise<RespostaLoja> {
  const p = Id.safeParse(produtoId);
  const e = Pergunta.safeParse(entrada);
  if (!p.success || !e.success) return { ok: false, erro: "Confira a pergunta." };
  if (e.data.site) return { ok: true };
  const c = await clienteLogado();
  return repo.perguntar(p.data, { nome: e.data.nome, texto: e.data.texto }, c?.id ?? null, await contexto());
}
