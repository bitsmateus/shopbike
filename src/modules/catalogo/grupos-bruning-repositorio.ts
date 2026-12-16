/*
 * Categorias pelos grupos da Bruning, no banco. A ligação grupo/subgrupo → categoria fica em
 * `categoria_bruning`; produto da Bruning SEM categoria recebe a do subgrupo (ou a do grupo inteiro).
 * Nunca troca a categoria de um produto que já tem uma (escolha da equipe vale mais).
 * Roda ao ligar um grupo na tela e depois de cada sincronização da Bruning (produtos novos).
 */
import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { aoMudarProdutos } from "@/modules/busca/repositorio";
import { lerCaminhoClimba } from "@/modules/climba/regras";
import { nomeDeCategoria, rotuloGrupo, sugerirCategoria, type CategoriaSugerida } from "./grupos-bruning";
import { aplicarPesosPadrao } from "./peso-categoria-repositorio";
import { gerarSlug } from "./regras";
import { salvarCategoria } from "./repositorio";

const { categoria, categoriaBruning, enderecoClimba } = schema;
type Quem = Pick<UsuarioSessao, "id" | "nome">;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

export type LinhaGrupo = {
  grupo: string;
  subgrupo: string;
  rotulo: string;
  produtos: number;
  semCategoria: number;
  /** categoria ligada a este grupo/subgrupo */
  ligada: { id: string; nome: string } | null;
  /** sem ligação própria, mas o grupo inteiro está ligado */
  peloGrupo: { id: string; nome: string } | null;
  sugestao: (CategoriaSugerida & { existe: string | null }) | null;
};

/** Caminhos de categoria da loja antiga (sitemap importado), do mais geral ao mais específico. */
async function caminhosClimba() {
  const rs = await db().select({ caminho: enderecoClimba.caminho }).from(enderecoClimba).where(eq(enderecoClimba.tipo, "categoria"));
  return rs.map((r) => lerCaminhoClimba(r.caminho)?.slugs ?? []).filter((s) => s.length > 0);
}

/** Os grupos/subgrupos que os produtos da Bruning usam, com a ligação e a sugestão de cada um. */
export async function gruposDaBruning(): Promise<LinhaGrupo[]> {
  const [contagem, ligacoes, caminhos, cats] = await Promise.all([
    db().execute(sql`
      select coalesce(p."erp_dados"->>'grupo', '') as "grupo", coalesce(p."erp_dados"->>'subgrupo', '') as "subgrupo", count(*)::int as "produtos",
        count(*) filter (where not exists (select 1 from "produto_categoria" pc where pc."produto_id" = p."id"))::int as "semCategoria"
      from "produto" p where p."erp_dados" is not null group by 1, 2`) as unknown as Promise<{ grupo: string; subgrupo: string; produtos: number; semCategoria: number }[]>,
    db()
      .select({ grupo: categoriaBruning.grupo, subgrupo: categoriaBruning.subgrupo, id: categoria.id, nome: categoria.nome })
      .from(categoriaBruning)
      .innerJoin(categoria, eq(categoria.id, categoriaBruning.categoriaId)),
    caminhosClimba(),
    db().select({ id: categoria.id, slug: categoria.slug }).from(categoria),
  ]);
  const chave = (g: string, s: string) => `${g}\u0000${s}`;
  const lig = new Map(ligacoes.map((l) => [chave(l.grupo, l.subgrupo), { id: l.id, nome: l.nome }]));
  const porSlug = new Map(cats.map((c) => [c.slug, c.id]));
  const nomes = new Map(contagem.filter((c) => c.grupo).map((c) => [gerarSlug(c.grupo), nomeDeCategoria(c.grupo)]));
  return contagem
    .map((c): LinhaGrupo => {
      const s = sugerirCategoria(c.grupo, c.subgrupo, caminhos, nomes);
      return {
        grupo: c.grupo,
        subgrupo: c.subgrupo,
        rotulo: rotuloGrupo(c.grupo, c.subgrupo),
        produtos: c.produtos,
        semCategoria: c.semCategoria,
        ligada: lig.get(chave(c.grupo, c.subgrupo)) ?? null,
        peloGrupo: c.subgrupo ? (lig.get(chave(c.grupo, "")) ?? null) : null,
        sugestao: s ? { ...s, existe: porSlug.get(s.slug) ?? null } : null,
      };
    })
    .sort((a, b) => b.produtos - a.produtos || a.rotulo.localeCompare(b.rotulo, "pt-BR"));
}

/**
 * Dá a categoria do grupo aos produtos da Bruning que ainda não têm nenhuma: a do subgrupo, senão a do
 * grupo inteiro. Devolve quantos produtos ganharam categoria.
 */
export async function aplicarCategoriasDosGrupos(): Promise<number> {
  const rs = (await db().execute(sql`
    insert into "produto_categoria" ("produto_id", "categoria_id", "principal")
    select p."id", coalesce(sub."categoria_id", gr."categoria_id"), true
    from "produto" p
    left join "categoria_bruning" sub on sub."grupo" = coalesce(p."erp_dados"->>'grupo', '') and sub."subgrupo" = coalesce(p."erp_dados"->>'subgrupo', '') and sub."subgrupo" <> ''
    left join "categoria_bruning" gr on gr."grupo" = coalesce(p."erp_dados"->>'grupo', '') and gr."subgrupo" = ''
    where p."erp_dados" is not null
      and coalesce(sub."categoria_id", gr."categoria_id") is not null
      and not exists (select 1 from "produto_categoria" pc where pc."produto_id" = p."id")
    on conflict do nothing
    returning "produto_id"`)) as unknown as { produto_id: string }[];
  const ids = rs.map((r) => r.produto_id);
  if (ids.length) {
    await aplicarPesosPadrao(); // ganhou categoria: recebe o peso padrão dela, se o produto não tem peso
    await aoMudarProdutos(ids);
  }
  return ids.length;
}

async function gravarLigacao(grupo: string, subgrupo: string, categoriaId: string, quem: string) {
  await db()
    .insert(categoriaBruning)
    .values({ grupo, subgrupo, categoriaId, atualizadoPor: quem })
    .onConflictDoUpdate({ target: [categoriaBruning.grupo, categoriaBruning.subgrupo], set: { categoriaId, atualizadoEm: new Date(), atualizadoPor: quem } });
}

/** Liga (ou desliga, com null) um grupo/subgrupo a uma categoria e aplica aos produtos sem categoria. */
export async function ligarGrupo(grupo: string, subgrupo: string, categoriaId: string | null, u: Quem, ctx: Contexto) {
  const rotulo = rotuloGrupo(grupo, subgrupo);
  if (!categoriaId) {
    await db()
      .delete(categoriaBruning)
      .where(sql`${categoriaBruning.grupo} = ${grupo} and ${categoriaBruning.subgrupo} = ${subgrupo}`);
    await registrar({ categoria: "acao", acao: "categoria.bruning", descricao: `Desligou ${rotulo} da categoria`, usuario: u, alvo: rotulo, detalhe: { grupo, subgrupo }, ip: ctx.ip });
    return { ok: true as const, aplicados: 0 };
  }
  const [c] = await db().select({ id: categoria.id, nome: categoria.nome }).from(categoria).where(eq(categoria.id, categoriaId));
  if (!c) return { ok: false as const, erro: "Categoria não encontrada." };
  await gravarLigacao(grupo, subgrupo, c.id, u.nome);
  const aplicados = await aplicarCategoriasDosGrupos();
  await registrar({
    categoria: "acao",
    acao: "categoria.bruning",
    descricao: `Ligou ${rotulo} à categoria ${c.nome}${aplicados ? ` (${aplicados} produto(s) sem categoria receberam)` : ""}`,
    usuario: u,
    alvo: rotulo,
    detalhe: { grupo, subgrupo, categoriaId: c.id, aplicados },
    ip: ctx.ip,
  });
  return { ok: true as const, aplicados };
}

/** Acha a categoria pelo endereço ou cria (com o endereço da loja antiga). */
async function categoriaPorSlug(nome: string, slug: string, paiId: string | null, u: Quem, ctx: Contexto, criadas: string[]) {
  const [atual] = await db().select({ id: categoria.id }).from(categoria).where(eq(categoria.slug, slug));
  if (atual) return atual.id;
  const r = await salvarCategoria({ nome, slug, paiId, ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" }, u, ctx);
  if (!r.ok) throw new Error(`${nome}: ${r.erro}`);
  criadas.push(nome);
  return r.id;
}

/**
 * Para cada grupo/subgrupo ainda sem ligação que tem sugestão: cria a categoria (e a mãe) com o endereço
 * da loja antiga, quando ainda não existe, liga e aplica. Grupo já ligado não é tocado.
 */
export async function criarELigarSugeridas(u: Quem, ctx: Contexto) {
  const linhas = await gruposDaBruning();
  const criadas: string[] = [];
  let ligadas = 0;
  const erros: string[] = [];
  for (const l of linhas) {
    if (l.ligada || !l.sugestao) continue;
    try {
      const s = l.sugestao;
      const paiId = s.pai ? await categoriaPorSlug(s.pai.nome, s.pai.slug, null, u, ctx, criadas) : null;
      const id = await categoriaPorSlug(s.nome, s.slug, paiId, u, ctx, criadas);
      await gravarLigacao(l.grupo, l.subgrupo, id, u.nome);
      ligadas++;
    } catch (e) {
      erros.push(e instanceof Error ? e.message : String(e));
    }
  }
  const aplicados = await aplicarCategoriasDosGrupos();
  await registrar({
    categoria: "acao",
    acao: "categoria.bruning_sugestoes",
    descricao: `Ligou ${ligadas} grupo(s) da Bruning pelas sugestões: ${criadas.length} categoria(s) criada(s), ${aplicados} produto(s) receberam categoria`,
    usuario: u,
    alvo: "Grupos da Bruning",
    detalhe: { ligadas, criadas: criadas.length, aplicados, erros: erros.slice(0, 10) },
    ip: ctx.ip,
  });
  return { ok: true as const, ligadas, criadas: criadas.length, aplicados, erros };
}

/** Categorias para o seletor da tela (com a mãe no nome). */
export async function categoriasParaLigar() {
  const cs = await db().select({ id: categoria.id, nome: categoria.nome, paiId: categoria.paiId }).from(categoria).orderBy(asc(categoria.nome));
  const nome = new Map(cs.map((c) => [c.id, c.nome]));
  return cs.map((c) => ({ id: c.id, nome: c.paiId ? `${nome.get(c.paiId)} › ${c.nome}` : c.nome })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}
