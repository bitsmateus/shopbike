"use server";

/*
 * Server functions do painel para pedidos, cupons e frete.
 * Pedidos: "pedidos.ver" para ler, "pedidos.alterar" para cancelar. Cupons: "marketing".
 * Frete (Configurações): "usuarios". Tudo que muda algo vai para a auditoria (no repositório).
 */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import { buscarProdutos } from "@/modules/precos/repositorio";
import * as cupons from "./cupons";
import * as frete from "./frete";
import * as repo from "./repositorio";

async function contexto() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, navegador: h.get("user-agent") ?? undefined };
}
const Id = z.string().uuid();

/* ---------------------------------------------------------------- pedidos */

export async function verPedido(id: string) {
  await exigirUsuarioAcao("pedidos.ver");
  return repo.detalhePedido(Id.parse(id));
}

export async function cancelarPedido(id: string, motivo: string) {
  const u = await exigirUsuarioAcao("pedidos.alterar");
  const m = z.string().trim().min(3, "Diga o motivo do cancelamento.").max(200).safeParse(motivo);
  if (!m.success) return { ok: false as const, erro: m.error.issues[0].message };
  const r = await repo.cancelarPedido(Id.parse(id), m.data, { tipo: "usuario", u, ctx: await contexto() });
  revalidatePath("/admin/pedidos");
  return r;
}

/* ---------------------------------------------------------------- cupons */

export async function salvarCupom(entrada: unknown) {
  const u = await exigirUsuarioAcao("marketing");
  const r = await cupons.salvarCupom(entrada, u, await contexto());
  revalidatePath("/admin/cupons");
  return r;
}

export async function mudarAtivoCupom(id: string, ativo: boolean) {
  const u = await exigirUsuarioAcao("marketing");
  const r = await cupons.mudarAtivo(Id.parse(id), Boolean(ativo), u, await contexto());
  revalidatePath("/admin/cupons");
  return r;
}

export async function excluirCupom(id: string) {
  const u = await exigirUsuarioAcao("marketing");
  const r = await cupons.excluirCupom(Id.parse(id), u, await contexto());
  revalidatePath("/admin/cupons");
  return r;
}

export async function procurarProdutosCupom(q: string) {
  await exigirUsuarioAcao("marketing");
  return (await buscarProdutos(String(q ?? "").slice(0, 80))).slice(0, 20);
}

/* ---------------------------------------------------------------- frete */

export async function salvarFormaFrete(entrada: unknown) {
  const u = await exigirUsuarioAcao("usuarios");
  const r = await frete.salvarForma(entrada, u, await contexto());
  revalidatePath("/admin/configuracoes");
  return r;
}

export async function excluirFormaFrete(id: string) {
  const u = await exigirUsuarioAcao("usuarios");
  const r = await frete.excluirForma(Id.parse(id), u, await contexto());
  revalidatePath("/admin/configuracoes");
  return r;
}

export async function salvarFreteGratis(entrada: unknown) {
  const u = await exigirUsuarioAcao("usuarios");
  const r = await frete.salvarGratis(entrada, u, await contexto());
  revalidatePath("/admin/configuracoes");
  return r;
}

export async function excluirFreteGratis(id: string) {
  const u = await exigirUsuarioAcao("usuarios");
  const r = await frete.excluirGratis(Id.parse(id), u, await contexto());
  revalidatePath("/admin/configuracoes");
  return r;
}
