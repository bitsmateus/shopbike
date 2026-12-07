"use server";

/* Server functions da busca (painel › Busca da loja). Exigem a permissão "catalogo". */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import * as repo from "./repositorio";

async function contexto() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, navegador: h.get("user-agent") ?? undefined };
}
const quem = () => exigirUsuarioAcao("catalogo");
const Id = z.string().uuid();

export async function salvarSinonimo(entrada: unknown) {
  const r = await repo.salvarSinonimo(entrada, await quem(), await contexto());
  revalidatePath("/admin/busca");
  return r;
}

export async function excluirSinonimo(id: string) {
  const r = await repo.excluirSinonimo(Id.parse(id), await quem(), await contexto());
  revalidatePath("/admin/busca");
  return r;
}

export async function salvarFixado(entrada: unknown) {
  const r = await repo.salvarFixado(entrada, await quem(), await contexto());
  revalidatePath("/admin/busca");
  return r;
}

export async function excluirFixado(id: string) {
  const r = await repo.excluirFixado(Id.parse(id), await quem(), await contexto());
  revalidatePath("/admin/busca");
  return r;
}

export async function reconstruirIndice() {
  const u = await quem();
  const ctx = await contexto();
  try {
    const r = await repo.reconstruirIndice();
    if (r.ok) {
      const { registrar } = await import("@/modules/auditoria");
      await registrar({ categoria: "acao", acao: "busca.indice", descricao: `Reconstruiu o índice da busca (${r.produtos} produtos)`, usuario: u, alvo: "Busca", ip: ctx.ip });
    }
    revalidatePath("/admin/busca");
    return r;
  } catch (e) {
    return { ok: false as const, erro: `Não deu para reconstruir: ${(e as Error).message}` };
  }
}

/** Produtos para fixar (lista do painel). */
export async function procurarProdutos(q: string) {
  await quem();
  const { buscarProdutos } = await import("@/modules/precos/repositorio");
  return buscarProdutos(String(q ?? "").slice(0, 100));
}
