"use server";

/*
 * Server functions do editor visual: salvar rascunho, publicar, descartar, voltar a uma versão e
 * enviar imagem. Toda ação exige login e a permissão "marketing"; publicar, descartar e restaurar
 * ficam na auditoria. Rascunho e publicação levam a `revisao` que o editor tem: se outra aba gravou
 * depois, nada é sobrescrito e o editor avisa.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import { registrar } from "@/modules/auditoria";
import { MIN_LADO_VITRINE, urlImagemVitrine } from "@/modules/midia";
import { criarMidia } from "@/modules/midia/servidor";
import * as armazenamento from "./armazenamento";
import type { Site } from "./tipos";
import { siteSchema } from "./validacao";

type Resultado = armazenamento.Gravacao;

const Revisao = z.number().int().min(0);

function validar(site: unknown): { ok: true; site: Site } | { ok: false; erro: string } {
  const r = siteSchema.safeParse(site);
  if (!r.success) {
    const i = r.error.issues[0];
    return { ok: false, erro: `${i.path.join(".")}: ${i.message}` };
  }
  return { ok: true, site: r.data as unknown as Site };
}

export async function salvarRascunho(site: Site, revisao: number): Promise<Resultado> {
  const u = await exigirUsuarioAcao("marketing");
  const v = validar(site);
  if (!v.ok) return v;
  const rev = Revisao.safeParse(revisao);
  if (!rev.success) return { ok: false, erro: "Revisão inválida." };
  return armazenamento.gravarRascunho(v.site, rev.data, u);
}

export async function publicarSite(site: Site, revisao: number): Promise<Resultado> {
  const u = await exigirUsuarioAcao("marketing");
  const v = validar(site);
  if (!v.ok) return v;
  const rev = Revisao.safeParse(revisao);
  if (!rev.success) return { ok: false, erro: "Revisão inválida." };
  const r = await armazenamento.publicar(v.site, rev.data, u);
  if (!r.ok) return r;
  revalidatePath("/", "layout");
  await registrar({ categoria: "acao", acao: "vitrine.publicada", descricao: "Publicou a vitrine da loja", usuario: u, alvo: "Vitrine da loja" });
  return r;
}

export async function descartarRascunho(): Promise<{ site: Site; revisao: number }> {
  const u = await exigirUsuarioAcao("marketing");
  const r = await armazenamento.descartarRascunho(u);
  await registrar({ categoria: "acao", acao: "vitrine.rascunho_descartado", descricao: "Descartou o rascunho da vitrine", usuario: u, alvo: "Vitrine da loja" });
  return r;
}

const fmt = (s: string | null) => (s ? new Date(s).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).replace(",", "") : "inicial");

/** Põe uma versão publicada antes no rascunho. A loja só muda quando alguém publicar. */
export async function restaurarVersao(id: string): Promise<{ ok: true } | { ok: false; erro: string }> {
  const u = await exigirUsuarioAcao("marketing");
  const p = z.string().uuid().safeParse(id);
  if (!p.success) return { ok: false, erro: "Versão inválida." };
  const r = await armazenamento.restaurarVersao(p.data, u);
  if (!r.ok) return r;
  revalidatePath("/admin/vitrine");
  await registrar({ categoria: "acao", acao: "vitrine.versao_restaurada", descricao: `Pôs no rascunho a versão da vitrine publicada em ${fmt(r.publicadoEm)}`, usuario: u, alvo: "Vitrine da loja", detalhe: { versaoId: p.data } });
  return { ok: true };
}

/** Imagem do editor: vira mídia (WebP/AVIF em várias larguras); o site guarda a URL da maior. */
export async function enviarImagem(dados: FormData): Promise<{ ok: true; url: string; avisos: string[] } | { ok: false; erro: string }> {
  const u = await exigirUsuarioAcao("marketing");
  const arquivo = dados.get("arquivo");
  if (!(arquivo instanceof File)) return { ok: false, erro: "Nenhum arquivo enviado." };
  const m = await criarMidia(Buffer.from(await arquivo.arrayBuffer()), arquivo.name, u.id, { minLado: MIN_LADO_VITRINE });
  if (!m.ok) return m;
  return { ok: true, url: urlImagemVitrine(m.midia.id, m.midia.larguras), avisos: m.avisos };
}
