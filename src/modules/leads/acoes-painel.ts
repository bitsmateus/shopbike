"use server";

/*
 * Server functions do painel para leads (Passo 25). Ver, revelar e excluir: permissão "clientes".
 * Configurar o pop-up mexe na loja: permissão "marketing". A auditoria fica no repositório.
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
const Id = z.string().uuid();

export async function revelarContatoLead(id: string) {
  const u = await exigirUsuarioAcao("clientes");
  const i = Id.safeParse(id);
  if (!i.success) return { ok: false as const, erro: "Lead inválido." };
  return repo.revelarContato(i.data, u, await ctx());
}

export async function excluirLead(id: string) {
  const u = await exigirUsuarioAcao("clientes");
  const i = Id.safeParse(id);
  if (!i.success) return { ok: false as const, erro: "Lead inválido." };
  const r = await repo.excluirLead(i.data, u, await ctx());
  revalidatePath("/admin/leads");
  return r;
}

export async function salvarPopup(entrada: unknown) {
  const u = await exigirUsuarioAcao("marketing");
  const r = await repo.salvarPopup(entrada, u, await ctx());
  revalidatePath("/admin/leads");
  revalidatePath("/", "layout");
  return r;
}
