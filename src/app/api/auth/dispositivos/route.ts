import type { NextRequest } from "next/server";
import { z } from "zod";
import { usuarioAtual } from "@/modules/auth";
import { COOKIE_DISPOSITIVO, esquecerDispositivos } from "@/modules/auth/sessao";
import { apagarCookie, contextoDe, irPara, mesmaOrigem } from "@/modules/auth/http";

/** Esquece um computador lembrado (ou todos: `dispositivo=todos`). O próximo login pede o código. */
export async function POST(req: NextRequest) {
  if (!mesmaOrigem(req)) return new Response("Origem não permitida", { status: 403 });
  const u = await usuarioAtual();
  if (!u) return irPara(req, "/admin/login");
  const valor = (await req.formData()).get("dispositivo");
  const id = z.string().uuid().safeParse(valor);
  if (valor === "todos") await esquecerDispositivos(u, undefined, contextoDe(req));
  else if (id.success) await esquecerDispositivos(u, id.data, contextoDe(req));
  const res = irPara(req, "/admin/conta?dispositivos=ok");
  if (valor === "todos") apagarCookie(res, req, COOKIE_DISPOSITIVO);
  return res;
}
