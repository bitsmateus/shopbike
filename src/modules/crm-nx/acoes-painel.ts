"use server";

/* Ação do painel para o CRM NX (Passo 26): "Enviar agora" na tela Integrações ("usuarios"), auditada no repositório. */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { exigirUsuarioAcao } from "@/modules/auth";
import * as repo from "./repositorio";

export async function enviarCrmAgora() {
  const u = await exigirUsuarioAcao("usuarios");
  const h = await headers();
  const r = await repo.reenviarCrm(u, { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, navegador: h.get("user-agent") ?? undefined });
  revalidatePath("/admin/integracoes");
  revalidatePath("/admin/leads");
  return r;
}
