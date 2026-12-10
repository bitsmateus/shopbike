import { NextResponse } from "next/server";
import { retornoDoBanco } from "@/modules/pagamentos/repositorio";

export const dynamic = "force-dynamic";

const urlDaLoja = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");

/*
 * Para onde o banco devolve o cliente depois da autenticação 3DS (a Rede pode chamar por GET ou POST).
 * O resultado NÃO vem desta URL: o pagamento é conferido direto na Rede e o cliente segue para a
 * página do pedido. `r` diz por qual URL o banco devolveu: "ok" ou "falha".
 */
async function voltar(req: Request) {
  const q = new URL(req.url).searchParams;
  const token = (q.get("pedido") ?? "").slice(0, 100);
  const r = q.get("r");
  // de qual cartão o cliente voltou (2 cartões); conferido junto com o token do pedido
  const pg = q.get("pg") ?? "";
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return NextResponse.redirect(`${urlDaLoja()}/`, 303);
  try {
    await retornoDoBanco(token, r === "ok" || r === "falha" ? r : undefined, undefined, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pg) ? pg : undefined);
  } catch {
    console.log(JSON.stringify({ nivel: "erro", evento: "rede.retorno_falhou" }));
  }
  return NextResponse.redirect(`${urlDaLoja()}/pedido/${encodeURIComponent(token)}`, 303);
}

export const GET = voltar;
export const POST = voltar;
