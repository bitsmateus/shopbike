"use server";

/*
 * Server functions do painel para clientes (Passo 23).
 * "clientes": ver, cadastrar, editar, grupo e observações.
 * Exportar os dados de um cliente e a exclusão (LGPD) ficam com quem tem "usuarios" (administração):
 * são irreversíveis ou entregam o cadastro inteiro. A auditoria fica no módulo (painel.ts).
 */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import * as painel from "./painel";

async function ctx() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined };
}
const quem = (u: { id: string; nome: string }) => ({ id: u.id, nome: u.nome });
const Id = z.string().uuid();
const erroDe = (e: z.ZodError) => ({ ok: false as const, erro: e.issues[0]?.message ?? "Dados inválidos." });

const Dados = z.object({
  nome: z.string().trim().max(120),
  email: z.string().trim().max(160),
  whatsapp: z.string().trim().max(30),
  nascimento: z.string().trim().max(10),
  grupoId: z.string().uuid().nullable(),
});

export async function criarCliente(entrada: unknown) {
  const u = await exigirUsuarioAcao("clientes");
  const d = Dados.extend({ documento: z.string().trim().max(20) }).safeParse(entrada);
  if (!d.success) return erroDe(d.error);
  const r = await painel.criarCliente(d.data, quem(u), await ctx());
  revalidatePath("/admin/clientes");
  return r;
}

export async function editarCliente(id: string, entrada: unknown) {
  const u = await exigirUsuarioAcao("clientes");
  const d = Dados.safeParse(entrada);
  if (!d.success) return erroDe(d.error);
  const r = await painel.editarCliente(Id.parse(id), d.data, quem(u), await ctx());
  revalidatePath(`/admin/clientes/${id}`);
  return r;
}

export async function salvarObservacoes(id: string, texto: string) {
  const u = await exigirUsuarioAcao("clientes");
  const t = z.string().max(2000, "Até 2.000 letras.").safeParse(texto);
  if (!t.success) return erroDe(t.error);
  const r = await painel.salvarObservacoes(Id.parse(id), t.data, quem(u), await ctx());
  revalidatePath(`/admin/clientes/${id}`);
  return r;
}

export async function salvarGrupo(entrada: unknown) {
  const u = await exigirUsuarioAcao("clientes");
  const g = z.object({ id: z.string().uuid().optional(), nome: z.string().max(60), descricao: z.string().max(300) }).safeParse(entrada);
  if (!g.success) return erroDe(g.error);
  const r = await painel.salvarGrupo(g.data, quem(u), await ctx());
  revalidatePath("/admin/clientes");
  return r;
}

export async function apagarGrupo(id: string) {
  const u = await exigirUsuarioAcao("clientes");
  const r = await painel.apagarGrupo(Id.parse(id), quem(u), await ctx());
  revalidatePath("/admin/clientes");
  return r;
}

export async function exportarCliente(id: string) {
  const u = await exigirUsuarioAcao("usuarios");
  const dados = await painel.exportarCliente(Id.parse(id), quem(u), await ctx());
  revalidatePath(`/admin/clientes/${id}`);
  return dados ? { ok: true as const, dados } : { ok: false as const, erro: "Cliente não encontrado." };
}

export async function anonimizarCliente(id: string, confirmacao: string) {
  const u = await exigirUsuarioAcao("usuarios");
  const r = await painel.anonimizarCliente(Id.parse(id), z.string().max(200).parse(confirmacao), quem(u), await ctx());
  revalidatePath("/admin/clientes");
  revalidatePath(`/admin/clientes/${id}`);
  return r;
}

export async function recusarExclusao(solicitacaoId: string, motivo: string, clienteId: string) {
  const u = await exigirUsuarioAcao("usuarios");
  const r = await painel.recusarExclusao(Id.parse(solicitacaoId), z.string().max(500, "Até 500 letras.").parse(motivo), quem(u), await ctx());
  revalidatePath("/admin/clientes");
  revalidatePath(`/admin/clientes/${Id.parse(clienteId)}`);
  return r;
}
