"use server";

/* Server functions de preços. Exigem a permissão "catalogo" (a mesma da tela Preços e parcelamento). */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import * as repo from "./repositorio";

async function contexto() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, navegador: h.get("user-agent") ?? undefined };
}
const quem = () => exigirUsuarioAcao("catalogo");
const Id = z.string().uuid();
const atualizar = () => {
  revalidatePath("/admin/precos");
  revalidatePath("/admin/catalogo");
};

export async function salvarConfig(cfg: unknown) {
  const u = await quem();
  const r = await repo.salvarConfig(cfg, u, await contexto());
  atualizar();
  return r;
}

export async function salvarRegra(regra: unknown) {
  const u = await quem();
  const r = await repo.salvarRegra(regra, u, await contexto());
  atualizar();
  return r;
}

export async function excluirRegra(id: string) {
  const u = await quem();
  const r = await repo.excluirRegra(Id.parse(id), u, await contexto());
  atualizar();
  return r;
}

export async function buscarProdutos(q: string) {
  await quem();
  return repo.buscarProdutos(String(q ?? "").slice(0, 80));
}

export async function previa(entrada: unknown) {
  await quem();
  const lido = repo.PreviaEntrada.safeParse(entrada);
  if (!lido.success) return { ok: false as const, erro: lido.error.issues[0]?.message ?? "Dados inválidos." };
  const r = await repo.calcularPrevia(lido.data);
  return { ok: true as const, ...r };
}

export async function aplicarPromocao(entrada: unknown) {
  const u = await quem();
  const r = await repo.aplicarPromocao(entrada, u, await contexto());
  atualizar();
  return r;
}

export async function aplicarReajuste(entrada: unknown) {
  const u = await quem();
  const r = await repo.aplicarReajuste(entrada, u, await contexto());
  atualizar();
  return r;
}

export async function cancelarPromocao(id: string) {
  const u = await quem();
  const r = await repo.cancelarPromocao(Id.parse(id), u, await contexto());
  atualizar();
  return r;
}
