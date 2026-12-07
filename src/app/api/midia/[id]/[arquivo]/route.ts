import { lerNomeVariante } from "@/modules/midia";
import { lerArquivo } from "@/modules/midia/servidor";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TIPO = { webp: "image/webp", avif: "image/avif" } as const;

/**
 * Entrega as versões das imagens (480.webp, 960.avif…). O original não sai por aqui.
 * O nome nunca muda de conteúdo (imagem nova = id novo), então o navegador e o Cloudflare guardam por 1 ano.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; arquivo: string }> }) {
  const { id, arquivo } = await params;
  const v = lerNomeVariante(arquivo);
  if (!UUID.test(id) || !v) return new Response("Não encontrado", { status: 404 });
  const dados = await lerArquivo(id, arquivo);
  if (!dados) return new Response("Não encontrado", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(dados), {
    headers: { "Content-Type": TIPO[v.formato], "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
}
