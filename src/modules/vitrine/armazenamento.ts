/*
 * Onde o site do editor visual fica guardado (Passo 13): no Postgres, tabela `vitrine` (uma linha,
 * rascunho + publicado) e `vitrine_versao` (o que estava no ar antes de cada publicação).
 * Na primeira leitura, se ainda não houver linha, importa o arquivo da Etapa 0
 * (<VITRINE_DADOS_DIR>/vitrine.json) com as imagens dele; sem arquivo, começa do modelo padrão.
 * Só pode ser importado no servidor.
 */
import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { cache } from "react";
import { and, desc, eq, notInArray, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { MIN_LADO_VITRINE, urlImagemVitrine } from "@/modules/midia";
import { criarMidia } from "@/modules/midia/servidor";
import { trocarUrls, urlsLegadas } from "./operacoes";
import { sitePadrao } from "./padrao";
import type { Site } from "./tipos";
import { siteSchema } from "./validacao";

const { vitrine, vitrineVersao, usuario } = schema;
const ID = "loja";
/** versões guardadas para voltar (as mais antigas saem) */
export const MAX_VERSOES = 50;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

/* ----- arquivo da Etapa 0 (só para importar) ----- */

function pastaDados() {
  return path.resolve(/* turbopackIgnore: true */ process.env.VITRINE_DADOS_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data"));
}
/** imagens enviadas pelo editor na Etapa 0; a rota /api/vitrine/midia continua servindo as que sobraram */
export const pastaMidiaLegada = () => path.join(/* turbopackIgnore: true */ pastaDados(), "vitrine-midia");

type ArquivoLegado = { rascunho: Site; publicado: Site; publicadoEm: string | null; versoes: { em: string; site: Site }[] };

const valido = (s: unknown): s is Site => siteSchema.safeParse(s).success;

async function lerArquivoLegado(): Promise<ArquivoLegado | null> {
  try {
    const a = JSON.parse(await fs.readFile(path.join(/* turbopackIgnore: true */ pastaDados(), "vitrine.json"), "utf8")) as ArquivoLegado;
    if (!valido(a?.rascunho) || !valido(a?.publicado)) return null;
    return { ...a, versoes: (a.versoes ?? []).filter((v) => valido(v?.site)) };
  } catch {
    return null;
  }
}

/** Passa as imagens do arquivo antigo para a mídia (WebP/AVIF). A que falhar continua com a URL antiga. */
async function migrarImagens(json: string): Promise<string> {
  const mapa = new Map<string, string>();
  for (const url of urlsLegadas(json)) {
    const nome = url.split("/").pop()!;
    try {
      const dados = await fs.readFile(path.join(/* turbopackIgnore: true */ pastaMidiaLegada(), nome));
      const m = await criarMidia(dados, nome, null, { minLado: MIN_LADO_VITRINE });
      if (m.ok) mapa.set(url, urlImagemVitrine(m.midia.id, m.midia.larguras));
    } catch {
      // arquivo sumiu: fica a URL antiga (a loja mostra sem imagem)
    }
  }
  return trocarUrls(json, mapa);
}

/** Cria a linha da vitrine (do arquivo antigo, se houver). Duas chamadas ao mesmo tempo: vale a primeira. */
async function inicializar() {
  const legado = await lerArquivoLegado();
  if (!legado) {
    const padrao = sitePadrao();
    await db().insert(vitrine).values({ id: ID, rascunho: padrao, publicado: padrao }).onConflictDoNothing();
    return;
  }
  const migrado = JSON.parse(await migrarImagens(JSON.stringify(legado))) as ArquivoLegado;
  await db().transaction(async (tx) => {
    const [criada] = await tx
      .insert(vitrine)
      .values({ id: ID, rascunho: migrado.rascunho, publicado: migrado.publicado, publicadoEm: migrado.publicadoEm ? new Date(migrado.publicadoEm) : null })
      .onConflictDoNothing()
      .returning({ id: vitrine.id });
    if (!criada) return;
    // no arquivo, `em` de cada versão é quando ela foi publicada; a seguinte a substituiu
    const versoes = migrado.versoes.slice(0, MAX_VERSOES);
    if (versoes.length)
      await tx.insert(vitrineVersao).values(
        versoes.map((v, i) => ({
          site: v.site,
          publicadoEm: new Date(v.em),
          substituidoEm: new Date(i === 0 ? (migrado.publicadoEm ?? v.em) : versoes[i - 1].em),
        })),
      );
  });
  console.log(JSON.stringify({ nivel: "info", evento: "vitrine.importada", versoes: migrado.versoes.length }));
}

/* ----- leitura ----- */

export type EstadoVitrine = {
  rascunho: Site;
  publicado: Site;
  revisao: number;
  rascunhoEm: string;
  rascunhoPor: string | null;
  publicadoEm: string | null;
  publicadoPor: string | null;
};

const rascunhoPor = sql<string | null>`(select ${usuario.nome} from ${usuario} where ${usuario.id} = ${vitrine.rascunhoPor})`;
const publicadoPor = sql<string | null>`(select ${usuario.nome} from ${usuario} where ${usuario.id} = ${vitrine.publicadoPor})`;

async function ler(): Promise<EstadoVitrine | null> {
  const [l] = await db()
    .select({ rascunho: vitrine.rascunho, publicado: vitrine.publicado, revisao: vitrine.revisao, rascunhoEm: vitrine.rascunhoEm, rascunhoPor, publicadoEm: vitrine.publicadoEm, publicadoPor })
    .from(vitrine)
    .where(eq(vitrine.id, ID));
  if (!l) return null;
  return {
    rascunho: l.rascunho as Site,
    publicado: l.publicado as Site,
    revisao: l.revisao,
    rascunhoEm: l.rascunhoEm.toISOString(),
    rascunhoPor: l.rascunhoPor,
    publicadoEm: l.publicadoEm?.toISOString() ?? null,
    publicadoPor: l.publicadoPor,
  };
}

/** Rascunho, publicado e quem mexeu por último (painel e editor). */
export async function lerVitrine(): Promise<EstadoVitrine> {
  const atual = await ler();
  if (atual) return atual;
  await inicializar();
  return (await ler())!;
}

/** O que a loja mostra. Uma leitura por requisição (layout, página e metadados dividem). */
export const sitePublicado = cache(async (): Promise<Site> => (await lerVitrine()).publicado);

/* ----- gravação ----- */

export type Autor = { id: string; nome: string };
export type Gravacao = { ok: true; revisao: number; em: string } | { ok: false; erro: string; conflito?: boolean };

/** Mensagem para quem tentou gravar sobre o trabalho de outra pessoa. */
async function conflito(): Promise<Gravacao> {
  const a = await ler();
  const quem = a?.rascunhoPor ?? "outra pessoa";
  const hora = a ? new Date(a.rascunhoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : "";
  return { ok: false, conflito: true, erro: `${quem} salvou a vitrine${hora ? ` às ${hora}` : ""} em outra aba ou computador. Recarregue o editor para ver a versão atual antes de continuar.` };
}

/** Grava o rascunho se ninguém tiver gravado desde `revisao` (a que o editor carregou ou recebeu por último). */
export async function gravarRascunho(site: Site, revisao: number, autor: Autor): Promise<Gravacao> {
  await lerVitrine();
  const [l] = await db()
    .update(vitrine)
    .set({ rascunho: site, revisao: sql`${vitrine.revisao} + 1`, rascunhoEm: new Date(), rascunhoPor: autor.id })
    .where(and(eq(vitrine.id, ID), eq(vitrine.revisao, revisao)))
    .returning({ revisao: vitrine.revisao, em: vitrine.rascunhoEm });
  return l ? { ok: true, revisao: l.revisao, em: l.em.toISOString() } : conflito();
}

/** Publica: o que estava no ar vira versão (para voltar), e rascunho = publicado = `site`. */
export async function publicar(site: Site, revisao: number, autor: Autor): Promise<Gravacao> {
  await lerVitrine();
  const r = await db().transaction(async (tx) => {
    const [atual] = await tx.select().from(vitrine).where(eq(vitrine.id, ID)).for("update");
    if (atual.revisao !== revisao) return null;
    const agora = new Date();
    await tx.insert(vitrineVersao).values({ site: atual.publicado, publicadoEm: atual.publicadoEm, publicadoPor: atual.publicadoPor, substituidoEm: agora });
    const [l] = await tx
      .update(vitrine)
      .set({ rascunho: site, publicado: site, revisao: atual.revisao + 1, rascunhoEm: agora, rascunhoPor: autor.id, publicadoEm: agora, publicadoPor: autor.id })
      .where(eq(vitrine.id, ID))
      .returning({ revisao: vitrine.revisao });
    // guarda só as MAX_VERSOES mais recentes
    const manter = tx.select({ id: vitrineVersao.id }).from(vitrineVersao).orderBy(desc(vitrineVersao.substituidoEm)).limit(MAX_VERSOES);
    await tx.delete(vitrineVersao).where(notInArray(vitrineVersao.id, manter));
    return { ok: true as const, revisao: l.revisao, em: agora.toISOString() };
  });
  return r ?? conflito();
}

/** Rascunho volta a ser o publicado (ação explícita: vale mesmo que outra aba tenha gravado). */
export async function descartarRascunho(autor: Autor): Promise<{ site: Site; revisao: number }> {
  await lerVitrine();
  const [l] = await db()
    .update(vitrine)
    .set({ rascunho: sql`${vitrine.publicado}`, revisao: sql`${vitrine.revisao} + 1`, rascunhoEm: new Date(), rascunhoPor: autor.id })
    .where(eq(vitrine.id, ID))
    .returning({ site: vitrine.publicado, revisao: vitrine.revisao });
  return { site: l.site as Site, revisao: l.revisao };
}

/* ----- versões ----- */

export type VersaoVitrine = { id: string; publicadoEm: string | null; publicadoPor: string | null; substituidoEm: string; paginas: number; blocos: number };

export async function listarVersoes(): Promise<VersaoVitrine[]> {
  const linhas = await db()
    .select({ id: vitrineVersao.id, site: vitrineVersao.site, publicadoEm: vitrineVersao.publicadoEm, substituidoEm: vitrineVersao.substituidoEm, publicadoPor: usuario.nome })
    .from(vitrineVersao)
    .leftJoin(usuario, eq(usuario.id, vitrineVersao.publicadoPor))
    .orderBy(desc(vitrineVersao.substituidoEm))
    .limit(MAX_VERSOES);
  return linhas.map((l) => {
    const paginas = Object.values((l.site as Site).paginas ?? {});
    return {
      id: l.id,
      publicadoEm: l.publicadoEm?.toISOString() ?? null,
      publicadoPor: l.publicadoPor,
      substituidoEm: l.substituidoEm.toISOString(),
      paginas: paginas.length,
      blocos: paginas.reduce((s, p) => s + p.blocos.length, 0),
    };
  });
}

/** Põe uma versão antiga no rascunho (não publica: a equipe confere no editor e publica). */
export async function restaurarVersao(id: string, autor: Autor): Promise<{ ok: true; publicadoEm: string | null } | { ok: false; erro: string }> {
  await lerVitrine();
  const [v] = await db().select().from(vitrineVersao).where(eq(vitrineVersao.id, id));
  if (!v) return { ok: false, erro: "Versão não encontrada." };
  if (!valido(v.site)) return { ok: false, erro: "Esta versão não abre mais no editor." };
  await db()
    .update(vitrine)
    .set({ rascunho: v.site, revisao: sql`${vitrine.revisao} + 1`, rascunhoEm: new Date(), rascunhoPor: autor.id })
    .where(eq(vitrine.id, ID));
  return { ok: true, publicadoEm: v.publicadoEm?.toISOString() ?? null };
}
