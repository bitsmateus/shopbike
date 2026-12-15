"use server";

/*
 * Server functions do painel para os avisos ao cliente (Passo 24). Ligar e desligar um aviso por e-mail
 * mexe no que os clientes recebem: mesma permissão da tela Notificações ("usuarios"). Auditado no repositório.
 */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import { EVENTOS, LIMITE_TEXTO } from "./regras";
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

const Textos = z.object({
  evento: z.enum(EVENTOS),
  assunto: z.string().max(LIMITE_TEXTO.assunto, "Assunto muito longo."),
  titulo: z.string().max(LIMITE_TEXTO.titulo, "Título muito longo."),
  botao: z.string().max(LIMITE_TEXTO.botao, "Texto do botão muito longo."),
  extra: z.string().max(LIMITE_TEXTO.extra, "Mensagem da loja muito longa."),
});

/** Textos de um aviso (vazio = padrão). Mesma permissão de ligar e desligar. */
export async function salvarTextosAviso(entrada: { evento: string; assunto: string; titulo: string; botao: string; extra: string }) {
  const u = await exigirUsuarioAcao("usuarios");
  const e = Textos.safeParse(entrada);
  if (!e.success) return { ok: false as const, erro: e.error.issues[0]?.message ?? "Texto inválido." };
  const { evento, ...textos } = e.data;
  const h = await headers();
  const r = await repo.salvarTextosAviso(evento, textos, u, { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined });
  revalidatePath("/admin/notificacoes");
  return r;
}
