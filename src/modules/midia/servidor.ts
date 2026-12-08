/*
 * Mídia no banco + arquivos. Quem usa uma mídia (foto de produto, imagem de categoria) guarda o id;
 * a mídia só é apagada quando ninguém mais aponta para ela (a cópia de um produto divide as fotos).
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { banco, schema } from "@/db";
import { apagarArquivos, gravarArquivos } from "./armazenamento";
import { processarImagem } from "./processar";

export { lerArquivo } from "./armazenamento";

const { midia, produtoFoto, categoria } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

export type Midia = typeof midia.$inferSelect;

/** Lê o arquivo, gera as versões, grava os arquivos e registra no banco. */
export async function criarMidia(
  dados: Buffer,
  nomeOriginal: string,
  usuarioId: string | null,
  o: { minLado?: number } = {},
): Promise<{ ok: true; midia: Midia; avisos: string[] } | { ok: false; erro: string }> {
  const r = await processarImagem(dados, o);
  if (!r.ok) return r;
  const id = randomUUID();
  await gravarArquivos(id, r.imagem.arquivos);
  try {
    const [m] = await db()
      .insert(midia)
      .values({
        id,
        larguras: r.imagem.larguras,
        largura: r.imagem.largura,
        altura: r.imagem.altura,
        formato: r.imagem.formato,
        bytesOriginal: dados.length,
        nomeOriginal: nomeOriginal.slice(0, 200),
        criadoPor: usuarioId,
      })
      .returning();
    return { ok: true, midia: m, avisos: r.imagem.avisos };
  } catch (e) {
    await apagarArquivos(id);
    throw e;
  }
}

/** Apaga as mídias que ninguém mais usa (banco e arquivos). Devolve quantas apagou. */
export async function apagarSoltas(ids: string[]) {
  let n = 0;
  for (const id of new Set(ids)) {
    const [emFoto] = await db().select({ id: produtoFoto.id }).from(produtoFoto).where(eq(produtoFoto.midiaId, id)).limit(1);
    const [emCategoria] = await db().select({ id: categoria.id }).from(categoria).where(eq(categoria.imagemId, id)).limit(1);
    if (emFoto || emCategoria) continue;
    const apagadas = await db().delete(midia).where(eq(midia.id, id)).returning({ id: midia.id });
    await apagarArquivos(id);
    n += apagadas.length;
  }
  return n;
}

export async function obterMidias(ids: string[]) {
  if (!ids.length) return [];
  return db().select().from(midia).where(inArray(midia.id, ids));
}
