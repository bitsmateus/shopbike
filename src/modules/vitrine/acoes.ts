"use server";

/*
 * Server functions do editor visual: salvar rascunho, publicar e enviar imagem.
 * Toda ação exige login e a permissão "marketing"; publicar e descartar ficam na auditoria.
 */
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { exigirUsuarioAcao } from "@/modules/auth";
import { registrar } from "@/modules/auditoria";
import { gravarArquivo, lerArquivo, PASTA_MIDIA } from "./armazenamento";
import type { Site } from "./tipos";
import { siteSchema } from "./validacao";

type Resultado = { ok: true; em: string } | { ok: false; erro: string };

function validar(site: unknown): { ok: true; site: Site } | { ok: false; erro: string } {
  const r = siteSchema.safeParse(site);
  if (!r.success) {
    const i = r.error.issues[0];
    return { ok: false, erro: `${i.path.join(".")}: ${i.message}` };
  }
  return { ok: true, site: r.data as unknown as Site };
}

export async function salvarRascunho(site: Site): Promise<Resultado> {
  await exigirUsuarioAcao("marketing");
  const v = validar(site);
  if (!v.ok) return v;
  const a = await lerArquivo();
  a.rascunho = v.site;
  await gravarArquivo(a);
  return { ok: true, em: new Date().toISOString() };
}

export async function publicarSite(site: Site): Promise<Resultado> {
  const u = await exigirUsuarioAcao("marketing");
  const v = validar(site);
  if (!v.ok) return v;
  const a = await lerArquivo();
  const em = new Date().toISOString();
  a.versoes = [{ em: a.publicadoEm ?? em, site: a.publicado }, ...a.versoes].slice(0, 20);
  a.rascunho = v.site;
  a.publicado = v.site;
  a.publicadoEm = em;
  await gravarArquivo(a);
  revalidatePath("/", "layout");
  await registrar({ categoria: "acao", acao: "vitrine.publicada", descricao: "Publicou a vitrine da loja", usuario: u, alvo: "Vitrine da loja" });
  return { ok: true, em };
}

export async function descartarRascunho(): Promise<Site> {
  const u = await exigirUsuarioAcao("marketing");
  const a = await lerArquivo();
  a.rascunho = a.publicado;
  await gravarArquivo(a);
  await registrar({ categoria: "acao", acao: "vitrine.rascunho_descartado", descricao: "Descartou o rascunho da vitrine", usuario: u, alvo: "Vitrine da loja" });
  return a.publicado;
}

const TIPOS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_BYTES = 5 * 1024 * 1024;

export async function enviarImagem(dados: FormData): Promise<{ ok: true; url: string } | { ok: false; erro: string }> {
  await exigirUsuarioAcao("marketing");
  const arquivo = dados.get("arquivo");
  if (!(arquivo instanceof File)) return { ok: false, erro: "Nenhum arquivo enviado." };
  const ext = TIPOS[arquivo.type];
  if (!ext) return { ok: false, erro: "Use JPG, PNG ou WebP." };
  if (arquivo.size > MAX_BYTES) return { ok: false, erro: "Imagem acima de 5 MB." };
  const nome = `${randomUUID()}.${ext}`;
  await fs.mkdir(PASTA_MIDIA, { recursive: true });
  await fs.writeFile(path.join(/* turbopackIgnore: true */ PASTA_MIDIA, nome), Buffer.from(await arquivo.arrayBuffer()));
  return { ok: true, url: `/api/vitrine/midia/${nome}` };
}
