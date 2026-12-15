"use server";

/* Busca global do painel: qualquer usuário logado; cada grupo respeita a permissão da tela. */
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import { buscarNoPainel } from "./busca";

export async function buscarGlobal(q: unknown) {
  const u = await exigirUsuarioAcao();
  const t = z.string().max(200).safeParse(q);
  if (!t.success) return [];
  return buscarNoPainel(t.data, u.permissoes);
}
