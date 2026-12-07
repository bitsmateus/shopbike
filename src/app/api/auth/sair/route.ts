import type { NextRequest } from "next/server";
import { COOKIE_SESSAO, sair } from "@/modules/auth/sessao";
import { apagarCookie, contextoDe, irPara, mesmaOrigem } from "@/modules/auth/http";

export async function POST(req: NextRequest) {
  if (!mesmaOrigem(req)) return new Response("Origem não permitida", { status: 403 });
  await sair(req.cookies.get(COOKIE_SESSAO)?.value, contextoDe(req)).catch(() => {});
  const res = irPara(req, "/admin/login?saiu=1");
  apagarCookie(res, req);
  return res;
}
