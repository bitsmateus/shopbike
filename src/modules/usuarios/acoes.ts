"use server";

/* Server functions da tela Usuários e perfis. Todas exigem a permissão "usuarios". */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import * as servico from "./servico";

async function contexto() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, navegador: h.get("user-agent") ?? undefined };
}

async function rodar(fn: (admin: Awaited<ReturnType<typeof exigirUsuarioAcao>>, ctx: Awaited<ReturnType<typeof contexto>>) => Promise<servico.Resultado>): Promise<servico.Resultado> {
  try {
    const admin = await exigirUsuarioAcao("usuarios");
    const r = await fn(admin, await contexto());
    revalidatePath("/admin/usuarios");
    return r;
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Não foi possível concluir." };
  }
}

const Id = z.string().uuid();

export async function convidarUsuario(dados: { nome: string; email: string; perfil: string }) {
  return rodar((a, c) => servico.convidar(a, dados, c));
}
export async function reenviarConvite(id: string) {
  return rodar((a, c) => servico.reenviarConvite(a, Id.parse(id), c));
}
export async function alterarUsuario(id: string, dados: { nome: string; perfil: string }) {
  return rodar((a, c) => servico.alterarUsuario(a, Id.parse(id), dados, c));
}
export async function definirAtivo(id: string, ativo: boolean) {
  return rodar((a, c) => servico.definirAtivo(a, Id.parse(id), ativo, c));
}
export async function redefinirAutenticador(id: string) {
  return rodar((a, c) => servico.redefinirAutenticador(a, Id.parse(id), c));
}
export async function enviarLinkSenha(id: string) {
  return rodar((a, c) => servico.enviarLinkSenha(a, Id.parse(id), c));
}
export async function desbloquear(id: string) {
  return rodar((a, c) => servico.desbloquear(a, Id.parse(id), c));
}
export async function salvarPerfil(nome: string, permissoes: string[], descontoMax: number | null) {
  return rodar((a, c) => servico.salvarPerfil(a, String(nome).slice(0, 80), z.array(z.string()).max(50).parse(permissoes), descontoMax, c));
}
