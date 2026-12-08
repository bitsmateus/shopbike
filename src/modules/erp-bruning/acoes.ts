"use server";

/*
 * Ações do painel para a integração com a Bruning (Passo 11), auditadas no repositório.
 * - Sincronizar produtos agora: tela Integrações ("usuarios").
 * - Reenviar venda com erro: tela Integrações ou detalhe do pedido ("usuarios" ou "pedidos.alterar").
 */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import { pode } from "@/modules/auth/permissoes";
import * as repo from "./repositorio";

async function contexto() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, navegador: h.get("user-agent") ?? undefined };
}

export async function sincronizarProdutos() {
  const u = await exigirUsuarioAcao("usuarios");
  const r = await repo.sincronizarAgora(u, await contexto());
  revalidatePath("/admin/integracoes");
  revalidatePath("/admin/catalogo");
  return r;
}

export async function reenviarVenda(pedidoId: string) {
  const u = await exigirUsuarioAcao();
  if (!pode(u.permissoes, "usuarios") && !pode(u.permissoes, "pedidos.alterar")) throw new Error("O seu perfil não tem permissão para isso.");
  const r = await repo.reprocessarVenda(z.string().uuid().parse(pedidoId), u, await contexto());
  revalidatePath("/admin/integracoes");
  revalidatePath("/admin/pedidos");
  return r;
}

export async function verVendaErp(pedidoId: string) {
  await exigirUsuarioAcao("pedidos.ver");
  return repo.vendaErpDoPedido(z.string().uuid().parse(pedidoId));
}
