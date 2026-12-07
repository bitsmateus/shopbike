import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { buscar } from "@/modules/busca/repositorio";
import { urlMiniatura } from "@/ui/loja/foto";

/* Busca instantânea do cabeçalho: até 6 produtos enquanto o cliente digita. Não entra no log (só a página de resultados). */
const Q = z.string().trim().min(2).max(100);

export async function GET(req: NextRequest) {
  const q = Q.safeParse(req.nextUrl.searchParams.get("q") ?? "");
  if (!q.success) return NextResponse.json({ itens: [] }, { headers: { "cache-control": "no-store" } });
  const r = await buscar(q.data, { limite: 6 });
  const itens = r.cards.slice(0, 6).map((c) => ({
    slug: c.slug,
    nome: c.nome,
    marca: c.marca,
    tipo: c.tipo,
    preco: c.sobConsulta ? null : c.preco,
    precoDe: c.sobConsulta ? null : c.precoDe,
    imagem: urlMiniatura(c.capa),
  }));
  return NextResponse.json({ itens }, { headers: { "cache-control": "no-store" } });
}
