import type { NextRequest } from "next/server";
import { z } from "zod";
import { usuarioAtual } from "@/modules/auth";
import { encerrarSessao } from "@/modules/auth/sessao";
import { contextoDe, irPara, mesmaOrigem } from "@/modules/auth/http";

/** Encerra uma sessão do próprio usuário (ex.: celular esquecido logado). */
export async function POST(req: NextRequest) {
  if (!mesmaOrigem(req)) return new Response("Origem não permitida", { status: 403 });
  const u = await usuarioAtual();
  if (!u) return irPara(req, "/admin/login");
  const id = z.string().uuid().safeParse((await req.formData()).get("sessao"));
  if (id.success && id.data !== u.sessaoId) await encerrarSessao(u, id.data, contextoDe(req));
  return irPara(req, "/admin/conta");
}
