import { promises as fs } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import { GET } from "@/app/api/midia/[id]/[arquivo]/route";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import { criarUsuario, db } from "@/test/apoio";
import { adicionarFoto, definirImagemCategoria, removerFoto, salvarFotos } from "./fotos";
import { duplicarProduto, excluirCategoria, listarCategorias, listarProdutos, obterProduto, salvarCategoria, salvarProduto } from "./repositorio";

const ctx = { ip: "10.0.0.9" };
let n = 0;
const unico = () => `${Date.now().toString(36)}f${++n}`;
const pasta = (id: string) => path.join(process.env.MIDIA_DIR!, id);
const descricoes = async (acao: string) => (await db().select().from(schema.auditoria).where(eq(schema.auditoria.acao, acao))).map((a) => a.descricao);
const existe = (p: string) => fs.stat(p).then(() => true, () => false);

async function editor(): Promise<UsuarioSessao> {
  const u = await criarUsuario({ perfil: "Cadastro/catálogo" });
  return { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, permissoes: ["catalogo"], deveTrocarSenha: false, sessaoId: "00000000-0000-0000-0000-000000000000" };
}

async function novoProduto(u: UsuarioSessao) {
  const k = unico();
  const r = await salvarProduto(
    {
      nome: `Bike Foto ${k}`, slug: "", codigo: `F${k}`.toUpperCase(), ean: "", marcaId: null, status: "rascunho", descricaoCurta: "", descricao: "x".repeat(200),
      ficha: [{ nome: "Aro", valor: "29" }, { nome: "Quadro", valor: "Alumínio" }, { nome: "Câmbio", valor: "12v" }, { nome: "Freio", valor: "Hidráulico" }],
      garantia: "", disponibilidade: "Pronta entrega", tabelaTamanhos: null, precoCentavos: 300_000, precoDeCentavos: null, sobConsulta: false, limiteParcelas: null, pesoGramas: null,
      alturaCm: null, larguraCm: null, comprimentoCm: null, manuseioDias: 1, seoTitulo: "", seoDescricao: "d".repeat(120), videoUrl: "https://youtu.be/abc", selos: [], tags: [], seminova: null, categorias: [],
      variacoes: [{ sku: `sku-${k}`, ean: "", tamanho: "M", cor: "Preto", corHex: "", aro: "29", estoque: 1, ativo: true }],
    },
    u,
    ctx,
  );
  if (!r.ok) throw new Error(JSON.stringify(r.erros));
  return r.id;
}

/** Imagem de teste. Orientação 6 = foto de celular "deitada" no EXIF. */
const imagem = (largura: number, altura: number, formato: "jpeg" | "png" | "gif" = "jpeg", orientacao?: number) => {
  let s = sharp({ create: { width: largura, height: altura, channels: 3, background: "#c0392b" } });
  if (orientacao) s = s.withMetadata({ orientation: orientacao });
  return s.toFormat(formato).toBuffer();
};
const arquivo = async (nome = "bike.jpg", largura = 1200, altura = 1200, formato: "jpeg" | "png" | "gif" = "jpeg", orientacao?: number) => ({ nome, dados: await imagem(largura, altura, formato, orientacao) });

describe("fotos do produto", () => {
  it("envio gera WebP e AVIF em vários tamanhos, endireita pela orientação e tira os metadados", async () => {
    const u = await editor();
    const id = await novoProduto(u);
    const r = await adicionarFoto(id, await arquivo("celular.jpg", 1200, 800, "jpeg", 6), "", u, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [f] = r.fotos;
    // deitada no EXIF: a foto de verdade é em pé
    expect([f.largura, f.altura]).toEqual([800, 1200]);
    expect(f.larguras).toEqual([160, 480, 800]);
    expect(f.alt).toMatch(/^Bike Foto/);
    const arquivos = (await fs.readdir(pasta(f.midiaId))).sort();
    expect(arquivos).toEqual(["160.avif", "160.webp", "480.avif", "480.webp", "800.avif", "800.webp", "original.jpg"]);
    const meta = await sharp(await fs.readFile(path.join(pasta(f.midiaId), "480.webp"))).metadata();
    expect([meta.width, meta.height, meta.exif, meta.orientation]).toEqual([480, 720, undefined, undefined]);
    expect(r.avisos).toEqual([]);
    // foto pequena (lado maior abaixo de 1000 px) entra com aviso de nitidez
    const pequena = await adicionarFoto(id, await arquivo("p.jpg", 700, 500), "", u, ctx);
    expect(pequena.ok && pequena.avisos.join()).toMatch(/nitidez/);
  });

  it("recusa o que não é imagem, formato fora da lista e imagem pequena, sem deixar arquivo nem registro", async () => {
    const u = await editor();
    const id = await novoProduto(u);
    const contar = async () => (await db().select().from(schema.midia)).length;
    const total = await contar();
    const textos = await adicionarFoto(id, { nome: "nota.pdf", dados: Buffer.from("%PDF-1.4 não sou imagem") }, "", u, ctx);
    expect(textos).toEqual({ ok: false, erro: "nota.pdf: O arquivo não é uma imagem válida." });
    expect((await adicionarFoto(id, await arquivo("a.gif", 800, 800, "gif"), "", u, ctx)).ok).toBe(false);
    const pequena = await adicionarFoto(id, await arquivo("p.png", 200, 200, "png"), "", u, ctx);
    expect(pequena.ok === false && pequena.erro).toMatch(/pequena demais/);
    expect(await contar()).toBe(total);
    expect((await obterProduto(id))!.fotos).toHaveLength(0);
  });

  it("produto que não existe não recebe foto", async () => {
    const u = await editor();
    const r = await adicionarFoto("00000000-0000-4000-8000-000000000000", await arquivo(), "", u, ctx);
    expect(r.ok).toBe(false);
  });

  it("ordem, capa, texto alternativo e cor; a lista mostra a capa e a nota conta as fotos", async () => {
    const u = await editor();
    const id = await novoProduto(u);
    const notaSem = (await obterProduto(id))!.notaCadastro;
    for (let i = 0; i < 5; i++) await adicionarFoto(id, await arquivo(`f${i}.jpg`, 1600, 1200), i === 4 ? "Preto" : "", u, ctx);
    const p = await obterProduto(id);
    expect(p!.fotos.map((f) => f.ordem)).toEqual([0, 1, 2, 3, 4]);
    expect(p!.fotos[4].cor).toBe("Preto");
    expect(p!.notaCadastro).toBe(notaSem + 20); // 5 fotos = um dos 5 itens do checklist

    const invertida = [...p!.fotos].reverse().map((f) => ({ id: f.id, alt: f.alt, cor: f.cor }));
    invertida[0].alt = "Bike vista de lado, fundo branco";
    const r = await salvarFotos(id, invertida, u, ctx);
    expect(r.ok).toBe(true);
    const depois = await obterProduto(id);
    expect(depois!.fotos[0].id).toBe(p!.fotos[4].id);
    expect(depois!.fotos[0].alt).toBe("Bike vista de lado, fundo branco");
    const lista = await listarProdutos({ busca: p!.codigo });
    expect(lista.itens[0].capa).toBe(p!.fotos[4].midiaId);
    expect(lista.itens[0].problemas.join()).not.toMatch(/fotos/);
    expect((await descricoes("produto.foto")).some((d) => d.includes("ordem e capa") && d.includes("texto alternativo"))).toBe(true);

    // sem texto alternativo, ou com a lista desatualizada (outra aba), não grava
    expect((await salvarFotos(id, invertida.map((f, i) => (i === 1 ? { ...f, alt: " " } : f)), u, ctx)).ok).toBe(false);
    expect((await salvarFotos(id, invertida.slice(1), u, ctx)).ok).toBe(false);
  });

  it("remover apaga os arquivos, refaz a ordem e recalcula a nota", async () => {
    const u = await editor();
    const id = await novoProduto(u);
    for (let i = 0; i < 3; i++) await adicionarFoto(id, await arquivo(`f${i}.jpg`, 1000, 1000), "", u, ctx);
    const p = await obterProduto(id);
    const meio = p!.fotos[1];
    const r = await removerFoto(id, meio.id, u, ctx);
    expect(r.ok && r.fotos.map((f) => f.ordem)).toEqual([0, 1]);
    expect(await existe(pasta(meio.midiaId))).toBe(false);
    expect(await db().select().from(schema.midia).where(eq(schema.midia.id, meio.midiaId))).toHaveLength(0);
    expect((await removerFoto(id, meio.id, u, ctx)).ok).toBe(false);
  });

  it("a cópia do produto usa as mesmas imagens; o arquivo só some quando ninguém mais usa", async () => {
    const u = await editor();
    const id = await novoProduto(u);
    await adicionarFoto(id, await arquivo(), "", u, ctx);
    const original = (await obterProduto(id))!.fotos[0];
    const c = await duplicarProduto(id, u, ctx);
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    const copia = (await obterProduto(c.id))!.fotos[0];
    expect(copia.midiaId).toBe(original.midiaId);
    await removerFoto(id, original.id, u, ctx);
    expect(await existe(pasta(original.midiaId))).toBe(true);
    await removerFoto(c.id, copia.id, u, ctx);
    expect(await existe(pasta(original.midiaId))).toBe(false);
  });
});

describe("entrega das imagens (/api/midia)", () => {
  it("serve as versões com cache longo e nunca o original nem caminhos estranhos", async () => {
    const u = await editor();
    const id = await novoProduto(u);
    const r = await adicionarFoto(id, await arquivo("b.png", 600, 400, "png"), "", u, ctx);
    if (!r.ok) throw new Error(r.erro);
    const m = r.fotos[0].midiaId;
    const pedir = (arquivo: string, mid = m) => GET(new Request("http://teste.local"), { params: Promise.resolve({ id: mid, arquivo }) });
    const ok = await pedir("480.avif");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/avif");
    expect(ok.headers.get("cache-control")).toContain("immutable");
    expect((await pedir("original.png")).status).toBe(404);
    expect((await pedir("960.webp")).status).toBe(404); // não foi gerada (a foto tem 600 px)
    expect((await pedir("480.webp", "../etc")).status).toBe(404);
  });
});

describe("imagem da categoria", () => {
  it("pôr, trocar (a antiga é apagada), tirar e excluir a categoria", async () => {
    const u = await editor();
    const r = await salvarCategoria({ nome: `Cat ${unico()}`, slug: "", paiId: null, ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" }, u, ctx);
    if (!r.ok) throw new Error(r.erro);
    const um = await definirImagemCategoria(r.id, await arquivo(), u, ctx);
    if (!um.ok || !um.imagemId) throw new Error("sem imagem");
    expect((await listarCategorias()).find((c) => c.id === r.id)!.imagemId).toBe(um.imagemId);
    const dois = await definirImagemCategoria(r.id, await arquivo(), u, ctx);
    if (!dois.ok || !dois.imagemId) throw new Error("sem imagem");
    expect(await existe(pasta(um.imagemId))).toBe(false);
    const tres = await definirImagemCategoria(r.id, null, u, ctx);
    expect(tres.ok && tres.imagemId).toBeNull();
    expect(await existe(pasta(dois.imagemId))).toBe(false);

    const quatro = await definirImagemCategoria(r.id, await arquivo(), u, ctx);
    if (!quatro.ok || !quatro.imagemId) throw new Error("sem imagem");
    expect((await excluirCategoria(r.id, u, ctx)).ok).toBe(true);
    expect(await existe(pasta(quatro.imagemId))).toBe(false);
    expect((await descricoes("categoria.alterada")).some((d) => d.startsWith("Trocou a imagem"))).toBe(true);
  });
});
