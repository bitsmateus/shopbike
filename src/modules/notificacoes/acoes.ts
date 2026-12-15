"use server";

/*
 * Server functions do painel para os avisos ao cliente (Passo 24). Ligar e desligar um aviso por e-mail
 * mexe no que os clientes recebem: mesma permissão da tela Notificações ("usuarios"). Auditado no repositório.
 */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import { EVENTOS } from "./regras";
import * as repo from "./repositorio";

const Entrada = z.object({ evento: z.enum(EVENTOS), ligado: z.boolean() });

export async function ligarAvisoEmail(evento: string, ligado: boolean) {
  const u = await exigirUsuarioAcao("usuarios");
  const e = Entrada.safeParse({ evento, ligado });
  if (!e.success) return { ok: false as const, erro: "Aviso inválido." };
  const h = await headers();
  const r = await repo.ligarAvisoEmail(e.data.evento, e.data.ligado, u, { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined });
  revalidatePath("/admin/notificacoes");
  return r;
}
