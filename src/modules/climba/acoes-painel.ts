"use server";

/* Ações da tela "Endereços da Climba" (Passo 28), permissão "catalogo". Auditadas no repositório. */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { exigirUsuarioAcao } from "@/modules/auth";
import { z } from "zod";
import { registrar } from "@/modules/auditoria";
import * as conteudo from "./conteudo-repositorio";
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

/* ------------------------------------------------ produtos da loja antiga (descrição e 301 exato) */

const IdClimba = z.number().int().positive();
const IdProduto = z.string().uuid();
const rotaConteudo = "/admin/enderecos-climba/produtos";

/** Começa a ler as páginas de produto da loja antiga em segundo plano (uma por segundo). */
export async function lerLojaAntiga() {
  const u = await exigirUsuarioAcao("catalogo");
  const comecou = conteudo.iniciarLeitura();
  if (comecou) await registrar({ categoria: "acao", acao: "produto.loja_antiga", descricao: "Começou a ler as páginas de produto da loja antiga", usuario: u, alvo: "Loja antiga", ip: (await contexto()).ip });
  return { ok: true as const, comecou };
}

export async function pararLeituraLojaAntiga() {
  await exigirUsuarioAcao("catalogo");
  conteudo.pararLeitura();
  return { ok: true as const };
}

export async function estadoLeituraLojaAntiga() {
  await exigirUsuarioAcao("catalogo");
  return conteudo.estadoLeitura();
}

export async function recalcularSugestoesLojaAntiga() {
  await exigirUsuarioAcao("catalogo");
  const n = await conteudo.recalcularSugestoes();
  revalidatePath(rotaConteudo);
  return { ok: true as const, recalculadas: n };
}

export async function ligarProdutoLojaAntiga(climbaId: number, produtoId: string) {
  const u = await exigirUsuarioAcao("catalogo");
  const e = z.object({ climbaId: IdClimba, produtoId: IdProduto }).safeParse({ climbaId, produtoId });
  if (!e.success) return { ok: false as const, erro: "Dados inválidos." };
  const r = await conteudo.ligar([e.data], u, await contexto());
  revalidatePath(rotaConteudo);
  return { ok: true as const, ...r };
}

export async function confirmarProvaveisLojaAntiga() {
  const u = await exigirUsuarioAcao("catalogo");
  const r = await conteudo.confirmarProvaveis(u, await contexto());
  revalidatePath(rotaConteudo);
  return { ok: true as const, ...r };
}

/** Confirma as sugestões da aba "Para escolher" (só as da busca, se houver). */
export async function confirmarSugestoesLojaAntiga(q: string) {
  const u = await exigirUsuarioAcao("catalogo");
  const r = await conteudo.confirmarSugestoes(z.string().max(200).parse(q ?? ""), u, await contexto());
  revalidatePath(rotaConteudo);
  return { ok: true as const, ...r };
}

export async function semParLojaAntiga(climbaId: number, semPar: boolean) {
  const u = await exigirUsuarioAcao("catalogo");
  const r = await conteudo.marcarSemPar(IdClimba.parse(climbaId), z.boolean().parse(semPar), u, await contexto());
  revalidatePath(rotaConteudo);
  return r;
}

export async function desligarLojaAntiga(climbaId: number) {
  const u = await exigirUsuarioAcao("catalogo");
  const r = await conteudo.desligar(IdClimba.parse(climbaId), u, await contexto());
  revalidatePath(rotaConteudo);
  return r;
}

export async function buscarProdutoNovo(q: string) {
  await exigirUsuarioAcao("catalogo");
  return conteudo.buscarProdutosNovos(z.string().max(120).parse(q));
}
