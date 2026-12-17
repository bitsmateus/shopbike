"use server";

/* Server functions do catálogo. Todas exigem a permissão "catalogo" (Editar produtos e fotos). */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import { aoMudarCatalogo, aoMudarProdutos } from "@/modules/busca/repositorio";
import { carregarCatalogoExemplo } from "./exemplo";
import * as fotos from "./fotos";
import * as gruposBruning from "./grupos-bruning-repositorio";
import { LIMITE_LOTE, resumoDoLote, type MudancaLote } from "./lote";
import { lerPesoPadrao } from "./peso-categoria";
import * as pesos from "./peso-categoria-repositorio";
import * as repo from "./repositorio";

async function contexto() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, navegador: h.get("user-agent") ?? undefined };
}
const quem = () => exigirUsuarioAcao("catalogo");
const Id = z.string().uuid();

export async function salvarProduto(entrada: unknown) {
  const u = await quem();
  const r = await repo.salvarProduto(entrada, u, await contexto());
  if (r.ok) {
    await pesos.aplicarPesosPadrao(); // sem peso e com categoria: recebe o padrão dela
    await aoMudarProdutos([r.id]); // busca da loja (Passo 15)
    revalidatePath("/admin/catalogo");
    revalidatePath(`/admin/catalogo/${r.id}`);
  }
  return r;
}

export async function duplicarProduto(id: string) {
  const u = await quem();
  const r = await repo.duplicarProduto(Id.parse(id), u, await contexto());
  revalidatePath("/admin/catalogo");
  return r;
}

/* ---------------------------------------------------------------- em lote */

/** Produtos marcados na página, ou todos os do filtro da lista (até LIMITE_LOTE). */
const AlvoLote = z.union([
  z.object({ ids: z.array(Id).min(1).max(LIMITE_LOTE) }),
  z.object({
    filtro: z.object({ q: z.string().max(200), cat: z.union([Id, z.literal("")]), status: z.enum(["", "ativo", "rascunho", "inativo"]), aba: z.enum(["todos", "revisao", "prontos"]) }),
  }),
]);
export type AlvoLote = z.infer<typeof AlvoLote>;

async function idsDoAlvo(bruto: unknown): Promise<{ ok: true; ids: string[] } | { ok: false; erro: string }> {
  const a = AlvoLote.safeParse(bruto);
  if (!a.success) return { ok: false, erro: "Seleção inválida." };
  if ("ids" in a.data) return { ok: true, ids: a.data.ids };
  const f = a.data.filtro;
  const ids = await repo.idsDoFiltro({ busca: f.q, categoriaId: f.cat || undefined, status: f.status || undefined, revisao: f.aba === "revisao", prontos: f.aba === "prontos" }, LIMITE_LOTE);
  if (ids.length > LIMITE_LOTE) return { ok: false, erro: `São mais de ${LIMITE_LOTE.toLocaleString("pt-BR")} produtos. Filtre mais (categoria, situação ou busca).` };
  return { ok: true, ids };
}

export async function mudarStatusEmLote(alvo: AlvoLote, status: "ativo" | "inativo") {
  const u = await quem();
  const st = z.enum(["ativo", "inativo"]).parse(status);
  const a = await idsDoAlvo(alvo);
  if (!a.ok) return { ok: false as const, erro: a.erro };
  const r = await repo.mudarStatusEmLote(a.ids, st, u, await contexto());
  await aoMudarProdutos(a.ids);
  revalidatePath("/admin/catalogo");
  return { ok: true as const, ...r };
}

const MudancaEntrada = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("categoria"), categoriaId: Id, modo: z.enum(["trocar", "adicionar"]) }),
  z.object({ tipo: z.literal("marca"), marcaId: Id.nullable() }),
  z.object({ tipo: z.literal("peso"), peso: z.string().max(10), altura: z.string().max(10), largura: z.string().max(10), comprimento: z.string().max(10) }),
]);

/** Categoria, marca ou peso de vários produtos. Peso aqui é o real (tira a marca de estimado). */
export async function editarEmLote(alvo: AlvoLote, mudanca: z.input<typeof MudancaEntrada>) {
  const u = await quem();
  const e = MudancaEntrada.safeParse(mudanca);
  if (!e.success) return { ok: false as const, erro: "Dados inválidos." };
  let m: MudancaLote;
  if (e.data.tipo === "peso") {
    const lido = lerPesoPadrao(e.data);
    if (!lido.ok) return lido;
    if (!lido.padrao) return { ok: false as const, erro: "Digite o peso em gramas." };
    m = { tipo: "peso", peso: lido.padrao };
  } else m = e.data;
  const a = await idsDoAlvo(alvo);
  if (!a.ok) return { ok: false as const, erro: a.erro };
  const r = await repo.editarEmLote(a.ids, m, u, await contexto());
  if (!r.ok) return r;
  if (m.tipo === "categoria") await pesos.aplicarPesosPadrao(); // categoria nova: peso estimado de novo
  await aoMudarProdutos(a.ids);
  revalidatePath("/admin/catalogo");
  return { ok: true as const, alterados: r.alterados, aviso: resumoDoLote(m, r.alterados, r.nome) };
}

export async function salvarCategoria(c: repo.CategoriaEntrada) {
  const u = await quem();
  const r = await repo.salvarCategoria(
    {
      id: c.id ? Id.parse(c.id) : undefined,
      nome: String(c.nome ?? ""),
      slug: String(c.slug ?? ""),
      paiId: c.paiId ? Id.parse(c.paiId) : null,
      ativo: Boolean(c.ativo),
      noMenu: Boolean(c.noMenu),
      descricao: String(c.descricao ?? "").slice(0, 2000),
      seoTitulo: String(c.seoTitulo ?? "").slice(0, 70),
      seoDescricao: String(c.seoDescricao ?? "").slice(0, 170),
    },
    u,
    await contexto(),
  );
  if (r.ok) aoMudarCatalogo(); // nome e árvore entram na busca
  revalidatePath("/admin/categorias");
  return r;
}

export async function excluirCategoria(id: string) {
  const u = await quem();
  const r = await repo.excluirCategoria(Id.parse(id), u, await contexto());
  if (r.ok) aoMudarCatalogo();
  revalidatePath("/admin/categorias");
  return r;
}

export async function moverCategoria(id: string, direcao: -1 | 1) {
  const u = await quem();
  await repo.moverCategoria(Id.parse(id), direcao === -1 ? -1 : 1, u, await contexto());
  revalidatePath("/admin/categorias");
}

export async function salvarMarca(m: { id?: string; nome: string; ativo: boolean }) {
  const u = await quem();
  const r = await repo.salvarMarca({ id: m.id ? Id.parse(m.id) : undefined, nome: String(m.nome ?? ""), ativo: Boolean(m.ativo) }, u, await contexto());
  if (r.ok) aoMudarCatalogo();
  revalidatePath("/admin/categorias");
  return r;
}

export async function excluirMarca(id: string) {
  const u = await quem();
  const r = await repo.excluirMarca(Id.parse(id), u, await contexto());
  revalidatePath("/admin/categorias");
  return r;
}

export async function carregarExemplo() {
  const u = await quem();
  const r = await carregarCatalogoExemplo(u, await contexto());
  if (r.ok) aoMudarCatalogo();
  revalidatePath("/admin/catalogo");
  revalidatePath("/admin/categorias");
  return r;
}

/* ---------------------------------------------------------------- fotos (Passo 9) */

/** Arquivo do formulário → bytes. O tamanho e o formato reais são conferidos depois, ao ler a imagem. */
async function arquivoDo(dados: FormData) {
  const a = dados.get("arquivo");
  if (!(a instanceof File) || !a.size) return null;
  return { dados: Buffer.from(await a.arrayBuffer()), nome: a.name || "imagem" };
}

export async function enviarFotoProduto(produtoId: string, dados: FormData) {
  const u = await quem();
  const arquivo = await arquivoDo(dados);
  if (!arquivo) return { ok: false as const, erro: "Nenhum arquivo enviado." };
  const r = await fotos.adicionarFoto(Id.parse(produtoId), arquivo, String(dados.get("cor") ?? ""), u, await contexto());
  revalidatePath("/admin/catalogo");
  return r;
}

export async function salvarFotos(produtoId: string, lista: unknown) {
  const u = await quem();
  const r = await fotos.salvarFotos(Id.parse(produtoId), lista, u, await contexto());
  revalidatePath("/admin/catalogo");
  return r;
}

export async function removerFoto(produtoId: string, fotoId: string) {
  const u = await quem();
  const r = await fotos.removerFoto(Id.parse(produtoId), Id.parse(fotoId), u, await contexto());
  revalidatePath("/admin/catalogo");
  return r;
}

export async function enviarImagemCategoria(categoriaId: string, dados: FormData) {
  const u = await quem();
  const arquivo = await arquivoDo(dados);
  if (!arquivo) return { ok: false as const, erro: "Nenhum arquivo enviado." };
  const r = await fotos.definirImagemCategoria(Id.parse(categoriaId), arquivo, u, await contexto());
  revalidatePath("/admin/categorias");
  return r;
}

export async function removerImagemCategoria(categoriaId: string) {
  const u = await quem();
  const r = await fotos.definirImagemCategoria(Id.parse(categoriaId), null, u, await contexto());
  revalidatePath("/admin/categorias");
  return r;
}

/* ---------------------------------------------------------------- categorias pelos grupos da Bruning */

const Ligacao = z.object({ grupo: z.string().max(120), subgrupo: z.string().max(120), categoriaId: z.string().uuid().nullable() });

export async function ligarGrupoBruning(entrada: { grupo: string; subgrupo: string; categoriaId: string | null }) {
  const u = await quem();
  const e = Ligacao.safeParse(entrada);
  if (!e.success) return { ok: false as const, erro: "Dados inválidos." };
  const r = await gruposBruning.ligarGrupo(e.data.grupo, e.data.subgrupo, e.data.categoriaId, u, await contexto());
  revalidatePath("/admin/categorias");
  revalidatePath("/admin/catalogo");
  return r;
}

export async function criarELigarSugestoesBruning() {
  const u = await quem();
  const r = await gruposBruning.criarELigarSugeridas(u, await contexto());
  await aoMudarCatalogo();
  revalidatePath("/admin/categorias");
  revalidatePath("/admin/catalogo");
  return r;
}

/* ---------------------------------------------------------------- peso padrão por categoria */

const PesoEntrada = z.object({ categoriaId: z.string().uuid(), peso: z.string().max(10), altura: z.string().max(10), largura: z.string().max(10), comprimento: z.string().max(10) });

export async function salvarPesoPadrao(entrada: { categoriaId: string; peso: string; altura: string; largura: string; comprimento: string }) {
  const u = await quem();
  const e = PesoEntrada.safeParse(entrada);
  if (!e.success) return { ok: false as const, erro: "Dados inválidos." };
  const lido = lerPesoPadrao(e.data);
  if (!lido.ok) return lido;
  const r = await pesos.salvarPesoPadrao(e.data.categoriaId, lido.padrao, u, await contexto());
  revalidatePath("/admin/categorias");
  revalidatePath("/admin/catalogo");
  return r;
}

export async function preencherPesosSugeridos() {
  const u = await quem();
  const r = await pesos.preencherPesosSugeridos(u, await contexto());
  revalidatePath("/admin/categorias");
  revalidatePath("/admin/catalogo");
  return r;
}

/** Prévia dos nomes em maiúsculas que passariam para caixa normal (nada muda). */
export async function previaNomesEmLote(alvo: AlvoLote) {
  await quem();
  const a = await idsDoAlvo(alvo);
  if (!a.ok) return { ok: false as const, erro: a.erro };
  return { ok: true as const, ...(await repo.previaNomes(a.ids)) };
}

/** Passa para caixa normal os nomes inteiros em maiúsculas (os escritos por alguém não mudam). */
export async function arrumarNomesEmLote(alvo: AlvoLote) {
  const u = await quem();
  const a = await idsDoAlvo(alvo);
  if (!a.ok) return { ok: false as const, erro: a.erro };
  const r = await repo.arrumarNomes(a.ids, u, await contexto());
  if (r.alterados) await aoMudarProdutos(a.ids);
  revalidatePath("/admin/catalogo");
  return { ok: true as const, alterados: r.alterados, aviso: r.alterados ? `${r.alterados.toLocaleString("pt-BR")} nome${r.alterados === 1 ? "" : "s"} em caixa normal` : "Nenhum nome em maiúsculas na seleção" };
}
