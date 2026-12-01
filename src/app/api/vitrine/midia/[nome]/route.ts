import { promises as fs } from "node:fs";
import path from "node:path";
import { PASTA_MIDIA } from "@/modules/vitrine/armazenamento";

const TIPOS: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** Serve as imagens enviadas pelo editor visual (Etapa 0; depois vêm do R2). */
export async function GET(_req: Request, { params }: { params: Promise<{ nome: string }> }) {
  const { nome } = await params;
  const m = /^([0-9a-f-]{36})\.(jpg|png|webp)$/.exec(nome);
  if (!m) return new Response("Não encontrado", { status: 404 });
  try {
    const dados = await fs.readFile(path.join(/* turbopackIgnore: true */ PASTA_MIDIA, nome));
    return new Response(new Uint8Array(dados), { headers: { "Content-Type": TIPOS[m[2]], "Cache-Control": "public, max-age=31536000, immutable" } });
  } catch {
    return new Response("Não encontrado", { status: 404 });
  }
}
