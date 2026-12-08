import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import { lerArquivo } from "@/modules/midia/servidor";
import { db } from "@/test/apoio";
import { admin } from "@/test/loja";
import { descartarRascunho, gravarRascunho, lerVitrine, listarVersoes, MAX_VERSOES, publicar, restaurarVersao, sitePublicado } from "./armazenamento";
import { sitePadrao } from "./padrao";
import type { Site } from "./tipos";

const pasta = () => process.env.VITRINE_DADOS_DIR!;
// o modelo padrão sorteia os ids dos blocos: compara sem eles
const semIds = (s: Site) => JSON.parse(JSON.stringify(s).replace(/"id":"[^"]+"/g, '"id":""'));
// marca cada versão pelo título de SEO da página inicial
const comAviso = (s: Site, texto: string): Site => {
  const n = structuredClone(s);
  n.paginas.inicial.seoTitulo = texto;
  return n;
};
const aviso = (s: Site) => s.paginas.inicial.seoTitulo;
const comImagem = (s: Site, url: string): Site => {
  const n = structuredClone(s);
  const b = n.paginas.inicial.blocos.find((x) => x.tipo === "banner");
  if (b && b.tipo === "banner") b.props.slides[0].imagem = url;
  return n;
};
const imagemDoBanner = (s: Site) => {
  const b = s.paginas.inicial.blocos.find((x) => x.tipo === "banner");
  return b?.tipo === "banner" ? b.props.slides[0].imagem : null;
};

beforeEach(async () => {
  await db().delete(schema.vitrineVersao);
  await db().delete(schema.vitrine);
  await fs.rm(pasta(), { recursive: true, force: true });
});

describe("vitrine no banco", () => {
  it("sem nada guardado, começa do modelo padrão (rascunho = publicado, nunca publicado)", async () => {
    const a = await lerVitrine();
    expect(semIds(a.rascunho)).toEqual(semIds(sitePadrao()));
    expect(a.publicado).toEqual(a.rascunho);
    expect(a).toMatchObject({ revisao: 1, publicadoEm: null, rascunhoPor: null });
    expect(await sitePublicado()).toEqual(a.publicado);
    expect(await listarVersoes()).toEqual([]);
  });

  it("importa o arquivo da Etapa 0 com as versões, e as imagens viram mídia WebP/AVIF", async () => {
    const nome = `${randomUUID()}.png`;
    const sumida = `/api/vitrine/midia/${randomUUID()}.jpg`;
    await fs.mkdir(path.join(pasta(), "vitrine-midia"), { recursive: true });
    // banner de faixa: baixo demais para foto de produto, aceito na vitrine
    await fs.writeFile(path.join(pasta(), "vitrine-midia", nome), await sharp({ create: { width: 1440, height: 232, channels: 3, background: "#e30618" } }).png().toBuffer());
    const publicado = comImagem(sitePadrao(), `/api/vitrine/midia/${nome}`);
    const rascunho = comAviso(comImagem(sitePadrao(), sumida), "Rascunho antigo");
    const antigo = comAviso(sitePadrao(), "Versão de outubro");
    await fs.writeFile(
      path.join(pasta(), "vitrine.json"),
      JSON.stringify({ rascunho, publicado, publicadoEm: "2026-11-20T15:00:00.000Z", versoes: [{ em: "2026-10-01T12:00:00.000Z", site: antigo }] }),
    );

    const a = await lerVitrine();
    expect(aviso(a.rascunho)).toBe("Rascunho antigo");
    expect(a.publicadoEm).toBe("2026-11-20T15:00:00.000Z");
    const url = imagemDoBanner(a.publicado)!;
    const m = /^\/api\/midia\/([0-9a-f-]{36})\/1440\.webp$/.exec(url);
    expect(m).not.toBeNull();
    expect(await lerArquivo(m![1], "1440.avif")).not.toBeNull();
    expect(await lerArquivo(m![1], "480.webp")).not.toBeNull();
    // imagem que não existe mais no disco: fica a URL antiga
    expect(imagemDoBanner(a.rascunho)).toBe(sumida);
    const versoes = await listarVersoes();
    expect(versoes).toHaveLength(1);
    expect(versoes[0]).toMatchObject({ publicadoEm: "2026-10-01T12:00:00.000Z", substituidoEm: "2026-11-20T15:00:00.000Z" });

    // importa uma vez só
    expect((await lerVitrine()).revisao).toBe(a.revisao);
    expect(await db().select().from(schema.vitrine)).toHaveLength(1);
  });

  it("arquivo antigo estragado: começa do padrão", async () => {
    await fs.mkdir(pasta(), { recursive: true });
    await fs.writeFile(path.join(pasta(), "vitrine.json"), "{ quebrado");
    expect(semIds((await lerVitrine()).rascunho)).toEqual(semIds(sitePadrao()));
  });

  it("rascunho de outra aba não é sobrescrito: quem grava com revisão velha recebe aviso com o nome de quem gravou", async () => {
    const ana = await admin();
    const bia = await admin();
    const { revisao, rascunho } = await lerVitrine();
    const r1 = await gravarRascunho(comAviso(rascunho, "Aba da Ana"), revisao, ana);
    expect(r1).toMatchObject({ ok: true, revisao: revisao + 1 });
    const r2 = await gravarRascunho(comAviso(rascunho, "Aba da Bia"), revisao, bia);
    expect(r2).toMatchObject({ ok: false, conflito: true });
    if (!r2.ok) expect(r2.erro).toContain(ana.nome);
    const a = await lerVitrine();
    expect(aviso(a.rascunho)).toBe("Aba da Ana");
    expect(a.rascunhoPor).toBe(ana.nome);
    // o publicado não mexe com rascunho
    expect(aviso(a.publicado)).not.toBe("Aba da Ana");
  });

  it("publicar guarda o que estava no ar como versão; revisão velha não publica", async () => {
    const u = await admin();
    const inicio = await lerVitrine();
    const r = await publicar(comAviso(inicio.rascunho, "Black Friday"), inicio.revisao, u);
    expect(r).toMatchObject({ ok: true, revisao: inicio.revisao + 1 });
    const a = await lerVitrine();
    expect(aviso(a.publicado)).toBe("Black Friday");
    expect(a.rascunho).toEqual(a.publicado);
    expect(a.publicadoPor).toBe(u.nome);
    expect(aviso(await sitePublicado())).toBe("Black Friday");
    const v = await listarVersoes();
    expect(v).toHaveLength(1);
    expect(v[0].publicadoEm).toBeNull(); // a versão inicial, nunca publicada antes
    const [salva] = await db().select().from(schema.vitrineVersao).where(eq(schema.vitrineVersao.id, v[0].id));
    expect(salva.site).toEqual(inicio.publicado);

    expect(await publicar(comAviso(inicio.rascunho, "Atrasada"), inicio.revisao, u)).toMatchObject({ ok: false, conflito: true });
    expect(aviso((await lerVitrine()).publicado)).toBe("Black Friday");
  });

  it("descartar volta o rascunho ao publicado; voltar a uma versão põe ela no rascunho sem publicar", async () => {
    const u = await admin();
    let a = await lerVitrine();
    await publicar(comAviso(a.rascunho, "Natal"), a.revisao, u);
    a = await lerVitrine();
    await publicar(comAviso(a.rascunho, "Ano novo"), a.revisao, u);
    a = await lerVitrine();
    await gravarRascunho(comAviso(a.rascunho, "Mexendo"), a.revisao, u);

    const d = await descartarRascunho(u);
    expect(aviso(d.site)).toBe("Ano novo");
    a = await lerVitrine();
    expect(aviso(a.rascunho)).toBe("Ano novo");
    expect(a.revisao).toBe(d.revisao);

    const natal = (await listarVersoes()).find((v) => v.publicadoEm !== null)!;
    expect(await restaurarVersao(natal.id, u)).toMatchObject({ ok: true });
    a = await lerVitrine();
    expect(aviso(a.rascunho)).toBe("Natal");
    expect(aviso(a.publicado)).toBe("Ano novo");
    expect(await restaurarVersao(randomUUID(), u)).toMatchObject({ ok: false });
  });

  it(`guarda só as ${MAX_VERSOES} versões mais recentes`, async () => {
    const u = await admin();
    for (let i = 1; i <= MAX_VERSOES + 3; i++) {
      const a = await lerVitrine();
      await publicar(comAviso(a.rascunho, `Publicação ${i}`), a.revisao, u);
    }
    const v = await listarVersoes();
    expect(v).toHaveLength(MAX_VERSOES);
    const [maisNova] = await db().select().from(schema.vitrineVersao).where(eq(schema.vitrineVersao.id, v[0].id));
    expect(aviso(maisNova.site as Site)).toBe(`Publicação ${MAX_VERSOES + 2}`);
  });
});
