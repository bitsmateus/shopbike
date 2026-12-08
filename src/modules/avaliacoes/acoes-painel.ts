"use server";

/*
 * Moderação de avaliações e perguntas (Passo 25). Permissão "clientes" (Clientes, leads e avaliações).
 * A auditoria fica no repositório.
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
const Moderar = z.object({ tipo: z.enum(["avaliacao", "pergunta"]), id: z.string().uuid(), acao: z.enum(["publicar", "recusar"]), resposta: z.string().max(4000).default("") });

export async function moderar(entrada: unknown) {
  const u = await exigirUsuarioAcao("clientes");
  const m = Moderar.safeParse(entrada);
  if (!m.success) return { ok: false as const, erro: "Dados inválidos." };
  const { tipo, id, acao, resposta } = m.data;
  const r = tipo === "avaliacao" ? await repo.moderarAvaliacao(id, acao, resposta, u, await ctx()) : await repo.moderarPergunta(id, acao, resposta, u, await ctx());
  revalidatePath("/admin/avaliacoes");
  return r;
}
