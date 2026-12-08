"use server";

/*
 * Server functions do painel para o link de pagamento (Passo 25). Permissão "links"; quem tem
 * "Ver só as próprias vendas" só vê e cancela os próprios links. A auditoria fica no repositório.
 */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import * as repo from "./repositorio";

async function ctx() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined };
}

export async function buscarProdutosLink(q: string) {
  await exigirUsuarioAcao("links");
  return repo.buscarProdutos(z.string().max(80).catch("").parse(q));
}

export async function gerarLink(entrada: unknown) {
  const u = await exigirUsuarioAcao("links");
  const r = await repo.gerarLink(entrada, u, await ctx());
  revalidatePath("/admin/links");
  return r;
}

export async function cancelarLink(id: string) {
  const u = await exigirUsuarioAcao("links");
  const i = z.string().uuid().safeParse(id);
  if (!i.success) return { ok: false as const, erro: "Link não encontrado." };
  const r = await repo.cancelarLink(i.data, u, await ctx());
  revalidatePath("/admin/links");
  return r;
}

export async function listarLinks(filtro: "ativos" | "todos") {
  const u = await exigirUsuarioAcao("links");
  return repo.listarLinks(u, filtro === "todos" ? "todos" : "ativos");
}
