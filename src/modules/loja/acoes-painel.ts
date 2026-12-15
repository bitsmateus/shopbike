"use server";

/* Configurações › Loja: dados da loja e aviso do checkout (permissão "usuarios", auditado no repositório). */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { exigirUsuarioAcao } from "@/modules/auth";
import { salvarDadosLoja } from "./dados-repositorio";

export async function salvarDadosDaLoja(dados: unknown) {
  const u = await exigirUsuarioAcao("usuarios");
  const h = await headers();
  const r = await salvarDadosLoja(dados, u, { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined });
  if (r.ok) {
    revalidatePath("/admin/configuracoes");
    revalidatePath("/checkout");
    revalidatePath("/");
  }
  return r;
}
