import { promises as fs } from "node:fs";
import path from "node:path";
import { pastaMidiaLegada } from "@/modules/vitrine/armazenamento";

const TIPOS: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

/*
 * Imagens enviadas pelo editor na Etapa 0 (pasta solta). Desde o Passo 13 as imagens novas são
 * mídia (/api/midia) e as antigas são convertidas ao importar a vitrine para o banco; esta rota
 * continua só para alguma que não pôde ser convertida.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ nome: string }> }) {
  const { nome } = await params;
  const m = /^([0-9a-f-]{36})\.(jpg|png|webp)$/.exec(nome);
  if (!m) return new Response("Não encontrado", { status: 404 });
  try {
    const dados = await fs.readFile(path.join(/* turbopackIgnore: true */ pastaMidiaLegada(), nome));
    return new Response(new Uint8Array(dados), { headers: { "Content-Type": TIPOS[m[2]], "Cache-Control": "public, max-age=31536000, immutable" } });
  } catch {
    return new Response("Não encontrado", { status: 404 });
  }
}
