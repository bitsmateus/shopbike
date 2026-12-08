"use server";

/* Ações da tela "Endereços da Climba" (Passo 28), permissão "catalogo". Auditadas no repositório. */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { exigirUsuarioAcao } from "@/modules/auth";
import * as repo from "./repositorio";

async function contexto() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, navegador: h.get("user-agent") ?? undefined };
}

const motivo = (e: unknown) => (e instanceof Error ? e.message : "Erro inesperado");

/** Baixa o sitemap público da loja antiga e grava os endereços novos. */
export async function baixarSitemapAgora() {
  const u = await exigirUsuarioAcao("catalogo");
  try {
    const xml = await repo.baixarSitemapClimba();
    const r = await repo.importarSitemap(xml, u, await contexto());
    revalidatePath("/admin/enderecos-climba");
    return { ok: true as const, ...r };
  } catch (e) {
    return { ok: false as const, erro: `Não deu para baixar o sitemap: ${motivo(e)}` };
  }
}

/** Sitemap enviado como arquivo (.xml ou .xml.gz), para quando a Climba já estiver fora do ar. */
export async function enviarSitemap(dados: FormData) {
  const u = await exigirUsuarioAcao("catalogo");
  const arq = dados.get("arquivo");
  if (!(arq instanceof File) || !arq.size) return { ok: false as const, erro: "Escolha o arquivo do sitemap (.xml ou .xml.gz)." };
  if (arq.size > 30 * 1024 * 1024) return { ok: false as const, erro: "Arquivo grande demais (máximo 30 MB)." };
  try {
    const xml = repo.textoDoSitemap(new Uint8Array(await arq.arrayBuffer()));
    const r = await repo.importarSitemap(xml, u, await contexto());
    revalidatePath("/admin/enderecos-climba");
    return r.lidos ? { ok: true as const, ...r } : { ok: false as const, erro: "Nenhum endereço da loja no arquivo." };
  } catch (e) {
    return { ok: false as const, erro: `Arquivo inválido: ${motivo(e)}` };
  }
}

export async function salvarDestino(caminho: string, destino: string) {
  const u = await exigirUsuarioAcao("catalogo");
  const r = await repo.definirDestino(String(caminho).slice(0, 500), String(destino ?? "").slice(0, 500) || null, u, await contexto());
  if (r.ok) revalidatePath("/admin/enderecos-climba");
  return r;
}
