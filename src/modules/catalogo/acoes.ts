"use server";

/* Server functions do catálogo. Todas exigem a permissão "catalogo" (Editar produtos e fotos). */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import { carregarCatalogoExemplo } from "./exemplo";
import * as repo from "./repositorio";

async function contexto() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, navegador: h.get("user-agent") ?? undefined };
}
const quem = () => exigirUsuarioAcao("catalogo");
const Id = z.string().uuid();

export async function salvarProduto(entrada: unknown) {
  const u = await quem();
  const r = await repo.salvarProduto(entrada, u, await contexto());
  if (r.ok) {
    revalidatePath("/admin/catalogo");
    revalidatePath(`/admin/catalogo/${r.id}`);
  }
  return r;
}

export async function duplicarProduto(id: string) {
  const u = await quem();
  const r = await repo.duplicarProduto(Id.parse(id), u, await contexto());
  revalidatePath("/admin/catalogo");
  return r;
}

export async function mudarStatusEmLote(ids: string[], status: "ativo" | "inativo") {
  const u = await quem();
  const r = await repo.mudarStatusEmLote(z.array(Id).max(500).parse(ids), z.enum(["ativo", "inativo"]).parse(status), u, await contexto());
  revalidatePath("/admin/catalogo");
  return r;
}

export async function salvarCategoria(c: repo.CategoriaEntrada) {
  const u = await quem();
  const r = await repo.salvarCategoria(
    {
      id: c.id ? Id.parse(c.id) : undefined,
      nome: String(c.nome ?? ""),
      slug: String(c.slug ?? ""),
      paiId: c.paiId ? Id.parse(c.paiId) : null,
      ativo: Boolean(c.ativo),
      noMenu: Boolean(c.noMenu),
      descricao: String(c.descricao ?? "").slice(0, 2000),
      seoTitulo: String(c.seoTitulo ?? "").slice(0, 70),
      seoDescricao: String(c.seoDescricao ?? "").slice(0, 170),
    },
    u,
    await contexto(),
  );
  revalidatePath("/admin/categorias");
  return r;
}

export async function excluirCategoria(id: string) {
  const u = await quem();
  const r = await repo.excluirCategoria(Id.parse(id), u, await contexto());
  revalidatePath("/admin/categorias");
  return r;
}

export async function moverCategoria(id: string, direcao: -1 | 1) {
  const u = await quem();
  await repo.moverCategoria(Id.parse(id), direcao === -1 ? -1 : 1, u, await contexto());
  revalidatePath("/admin/categorias");
}

export async function salvarMarca(m: { id?: string; nome: string; ativo: boolean }) {
  const u = await quem();
  const r = await repo.salvarMarca({ id: m.id ? Id.parse(m.id) : undefined, nome: String(m.nome ?? ""), ativo: Boolean(m.ativo) }, u, await contexto());
  revalidatePath("/admin/categorias");
  return r;
}

export async function excluirMarca(id: string) {
  const u = await quem();
  const r = await repo.excluirMarca(Id.parse(id), u, await contexto());
  revalidatePath("/admin/categorias");
  return r;
}

export async function carregarExemplo() {
  const u = await quem();
  const r = await carregarCatalogoExemplo(u, await contexto());
  revalidatePath("/admin/catalogo");
  revalidatePath("/admin/categorias");
  return r;
}
