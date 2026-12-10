"use server";

/*
 * Server functions do painel para trocas e devoluções (Passo 23). Permissão "trocas";
 * concluir com estorno exige também "pagamentos.estornar". A auditoria fica no repositório.
 */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao, pode } from "@/modules/auth";
import * as repo from "./repositorio";
import { TIPOS_ABERTOS } from "./regras";

async function ctx() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined };
}
const quem = (u: { id: string; nome: string }) => ({ id: u.id, nome: u.nome });
const Id = z.string().uuid();
const erroDe = (e: z.ZodError) => ({ ok: false as const, erro: e.issues[0]?.message ?? "Dados inválidos." });
const pronto = () => revalidatePath("/admin/trocas");

const Entrada = z.object({
  tipo: z.enum(TIPOS_ABERTOS, "A ShopBike não faz troca; registre como devolução."),
  motivoId: z.string().uuid("Escolha o motivo."),
  descricao: z.string().max(1000),
  itens: z.array(z.object({ pedidoItemId: z.string().uuid(), qtd: z.number().int().min(0).max(999) })).max(100),
});

export async function verTroca(id: string) {
  await exigirUsuarioAcao("trocas");
  return repo.detalheTroca(Id.parse(id));
}

export async function buscarPedido(numero: number) {
  await exigirUsuarioAcao("trocas");
  const n = z.number().int().positive().safeParse(numero);
  return n.success ? repo.pedidoPeloNumero(n.data) : null;
}

export async function abrirTroca(numero: number, entrada: unknown) {
  const u = await exigirUsuarioAcao("trocas");
  const e = Entrada.safeParse(entrada);
  if (!e.success) return erroDe(e.error);
  const r = await repo.abrirPeloPainel(z.number().int().positive().parse(numero), e.data, quem(u), await ctx());
  pronto();
  return r;
}

export async function aprovarTroca(id: string, reversa: string, observacao: string) {
  const u = await exigirUsuarioAcao("trocas");
  const r = await repo.aprovar(Id.parse(id), { reversa: z.string().max(40).parse(reversa), observacao: z.string().max(500).parse(observacao) }, quem(u), await ctx());
  pronto();
  return r;
}

export async function anotarTroca(id: string, d: { reversa?: string; observacao?: string }) {
  const u = await exigirUsuarioAcao("trocas");
  const v = z.object({ reversa: z.string().max(40).optional(), observacao: z.string().max(2000).optional() }).safeParse(d);
  if (!v.success) return erroDe(v.error);
  const r = await repo.anotar(Id.parse(id), v.data, quem(u), await ctx());
  pronto();
  return r;
}

export async function receberTroca(id: string, voltam: string[]) {
  const u = await exigirUsuarioAcao("trocas");
  const r = await repo.receber(Id.parse(id), z.array(Id).max(100).parse(voltam), quem(u), await ctx());
  pronto();
  return r;
}

export async function concluirTroca(id: string, conclusao: unknown) {
  const u = await exigirUsuarioAcao("trocas");
  const c = z
    .discriminatedUnion("resolucao", [
      z.object({ resolucao: z.literal("vale"), creditoCentavos: z.number().int().positive("Diga o valor.") }),
      z.object({ resolucao: z.literal("estorno"), creditoCentavos: z.number().int().positive("Diga o valor."), estornoFeito: z.boolean(), noCartao: z.boolean().optional() }),
    ])
    .safeParse(conclusao);
  if (!c.success) return erroDe(c.error);
  if (c.data.resolucao === "estorno" && !pode(u.permissoes, "pagamentos.estornar")) return { ok: false as const, erro: "O seu perfil não tem permissão para estornar. Peça a quem tem." };
  const r = await repo.concluir(Id.parse(id), c.data, quem(u), await ctx());
  pronto();
  return r;
}

export async function recusarTroca(id: string, motivo: string) {
  const u = await exigirUsuarioAcao("trocas");
  const r = await repo.recusar(Id.parse(id), z.string().max(500, "Até 500 letras.").parse(motivo), quem(u), await ctx());
  pronto();
  return r;
}

export async function salvarMotivo(m: unknown) {
  const u = await exigirUsuarioAcao("trocas");
  const v = z.object({ id: z.string().uuid().optional(), nome: z.string().max(80), ativo: z.boolean() }).safeParse(m);
  if (!v.success) return erroDe(v.error);
  const r = await repo.salvarMotivo(v.data, quem(u), await ctx());
  pronto();
  return r;
}
