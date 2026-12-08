"use server";

/*
 * Tokens de API no painel (Passo 26). Criar e revogar: permissão "usuarios" (Usuários e configurações),
 * a mesma da tela de Integrações. A auditoria fica no repositório.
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

export async function criarTokenApi(entrada: unknown) {
  const u = await exigirUsuarioAcao("usuarios");
  const r = await repo.criarToken(entrada, u, await ctx());
  revalidatePath("/admin/integracoes");
  return r;
}

export async function revogarTokenApi(id: string) {
  const u = await exigirUsuarioAcao("usuarios");
  const i = z.string().uuid().safeParse(id);
  if (!i.success) return { ok: false as const, erro: "Token inválido." };
  const r = await repo.revogarToken(i.data, u, await ctx());
  revalidatePath("/admin/integracoes");
  return r;
}
