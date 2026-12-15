"use server";

/*
 * Server functions dos alertas internos (Passo 24).
 * Sino e preferência: qualquer usuário logado (cada um vê só o que a permissão dele libera).
 * Ligar o e-mail de um alerta e o limite do estoque: permissão da tela Notificações ("usuarios"), auditado.
 */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import { ESTOQUE_LIMITE_MAX, TIPOS_ALERTA } from "./regras";
import * as repo from "./repositorio";

async function ctx() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined };
}

export async function lerSino() {
  const u = await exigirUsuarioAcao();
  return repo.alertasDoUsuario(u);
}

export async function marcarSinoLido() {
  const u = await exigirUsuarioAcao();
  await repo.marcarAlertasLidos(u.id);
  return { ok: true as const };
}

export async function ligarAlertaEmail(tipo: string, ligado: boolean) {
  const u = await exigirUsuarioAcao("usuarios");
  const e = z.object({ tipo: z.enum(TIPOS_ALERTA), ligado: z.boolean() }).safeParse({ tipo, ligado });
  if (!e.success) return { ok: false as const, erro: "Alerta inválido." };
  const r = await repo.ligarAlertaEmail(e.data.tipo, e.data.ligado, u, await ctx());
  revalidatePath("/admin/notificacoes");
  return r;
}

export async function mudarLimiteEstoque(limite: unknown) {
  const u = await exigirUsuarioAcao("usuarios");
  const e = z.coerce.number().int().min(0).max(ESTOQUE_LIMITE_MAX).safeParse(limite);
  if (!e.success)
    return {
      ok: false as const,
      erro: `Use um número de 0 a ${ESTOQUE_LIMITE_MAX}.`,
    };
  const r = await repo.mudarLimiteEstoque(e.data, u, await ctx());
  revalidatePath("/admin/notificacoes");
  return r;
}

export async function mudarMeusAlertasEmail(ligado: boolean) {
  const u = await exigirUsuarioAcao();
  const e = z.boolean().safeParse(ligado);
  if (!e.success) return { ok: false as const, erro: "Valor inválido." };
  const r = await repo.mudarPreferenciaAlertas(u, e.data, await ctx());
  revalidatePath("/admin/conta");
  return r;
}
