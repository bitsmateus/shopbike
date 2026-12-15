import { NextResponse } from "next/server";
import { carrinhoParaVoltar } from "@/modules/pedidos/repositorio";

export const dynamic = "force-dynamic";

const urlDaLoja = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
const DIAS = 60;

/*
 * Link do e-mail de carrinho abandonado (Passo 24): abre o mesmo carrinho em qualquer aparelho.
 * Só vale para carrinho de cliente logado (os visitantes não recebem esse e-mail). O id é aleatório
 * (UUID) e é o mesmo valor que o cookie do carrinho já guarda; o carrinho não tem dado pessoal.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const destino = NextResponse.redirect(`${urlDaLoja()}/carrinho`, 303);
  if (!(await carrinhoParaVoltar(id))) return destino;
  const https = req.headers.get("x-forwarded-proto") === "https" || (process.env.APP_URL ?? "").startsWith("https://");
  destino.cookies.set("sb_carrinho", id, { httpOnly: true, secure: https, sameSite: "lax", path: "/", maxAge: DIAS * 86_400 });
  return destino;
}
