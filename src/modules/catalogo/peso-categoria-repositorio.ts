/*
 * Peso e caixa padrão por categoria, no banco. Produto sem peso (ou com peso estimado) recebe o padrão da
 * sua categoria principal ou da mãe mais próxima que tiver um, e fica com `peso_estimado`. Peso digitado no
 * cadastro nunca é trocado. Medidas: só preenche as que faltam.
 * Roda ao salvar um padrão, ao ligar grupos da Bruning (produto ganhou categoria) e ao salvar um produto.
 */
import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { pesoSugerido, type PesoPadrao } from "./peso-categoria";

const { categoria } = schema;
type Quem = Pick<UsuarioSessao, "id" | "nome">;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

/** Aplica os padrões aos produtos sem peso real. Devolve quantos mudaram. */
export async function aplicarPesosPadrao(): Promise<number> {
  const rs = (await db().execute(sql`
    with recursive sobe as (
      select c."id" as "cat", c."id" as "atual", 0 as "nivel" from "categoria" c
      union all
      select s."cat", c."pai_id", s."nivel" + 1 from sobe s join "categoria" c on c."id" = s."atual" where c."pai_id" is not null and s."nivel" < 10
    ),
    efetivo as (
      select distinct on (s."cat") s."cat", c."peso_padrao_gramas" as "p", c."altura_padrao_cm" as "a", c."largura_padrao_cm" as "l", c."comprimento_padrao_cm" as "co"
      from sobe s join "categoria" c on c."id" = s."atual"
      where c."peso_padrao_gramas" is not null
      order by s."cat", s."nivel"
    )
    update "produto" pr set
      "peso_gramas" = e."p",
      "altura_cm" = coalesce(pr."altura_cm", e."a"),
      "largura_cm" = coalesce(pr."largura_cm", e."l"),
      "comprimento_cm" = coalesce(pr."comprimento_cm", e."co"),
      "peso_estimado" = true
    from "produto_categoria" pc join efetivo e on e."cat" = pc."categoria_id"
    where pc."produto_id" = pr."id" and pc."principal"
      and (
        pr."peso_gramas" is null or pr."peso_gramas" <= 0
        or (pr."peso_estimado" and (pr."peso_gramas" is distinct from e."p"
          or (pr."altura_cm" is null and e."a" is not null) or (pr."largura_cm" is null and e."l" is not null) or (pr."comprimento_cm" is null and e."co" is not null)))
      )
    returning pr."id"`)) as unknown as { id: string }[];
  return rs.length;
}

export type LinhaPeso = {
  id: string;
  nome: string;
  /** "Peças › Pneu" */
  caminho: string;
  nivel: number;
  padrao: PesoPadrao | null;
  sugestao: PesoPadrao | null;
  produtos: number;
  estimados: number;
  semPeso: number;
};

/** Categorias em árvore (mãe, depois as filhas) com o padrão, a sugestão e a situação dos produtos. */
export async function categoriasComPeso(): Promise<{ linhas: LinhaPeso[]; resumo: { produtos: number; reais: number; estimados: number; semPeso: number } }> {
  const [cats, contagem, [resumo]] = await Promise.all([
    db().select().from(categoria).orderBy(asc(categoria.ordem), asc(categoria.nome)),
    db().execute(sql`
      select pc."categoria_id" as "id", count(*)::int as "produtos",
        count(*) filter (where p."peso_estimado")::int as "estimados",
        count(*) filter (where p."peso_gramas" is null or p."peso_gramas" <= 0)::int as "semPeso"
      from "produto_categoria" pc join "produto" p on p."id" = pc."produto_id"
      where pc."principal" and p."status" <> 'inativo' group by 1`) as unknown as Promise<{ id: string; produtos: number; estimados: number; semPeso: number }[]>,
    db().execute(sql`
      select count(*)::int as "produtos",
        count(*) filter (where "peso_gramas" > 0 and not "peso_estimado")::int as "reais",
        count(*) filter (where "peso_estimado")::int as "estimados",
        count(*) filter (where "peso_gramas" is null or "peso_gramas" <= 0)::int as "semPeso"
      from "produto" where "status" <> 'inativo'`) as unknown as Promise<{ produtos: number; reais: number; estimados: number; semPeso: number }[]>,
  ]);
  const porCat = new Map(contagem.map((c) => [c.id, c]));
  const filhas = new Map<string | null, typeof cats>();
  for (const c of cats) filhas.set(c.paiId, [...(filhas.get(c.paiId) ?? []), c]);
  const linhas: LinhaPeso[] = [];
  const andar = (paiId: string | null, nivel: number, prefixo: string) => {
    for (const c of filhas.get(paiId) ?? []) {
      const n = porCat.get(c.id);
      const caminho = prefixo ? `${prefixo} › ${c.nome}` : c.nome;
      linhas.push({
        id: c.id,
        nome: c.nome,
        caminho,
        nivel,
        padrao: c.pesoPadraoGramas ? { pesoGramas: c.pesoPadraoGramas, alturaCm: c.alturaPadraoCm, larguraCm: c.larguraPadraoCm, comprimentoCm: c.comprimentoPadraoCm } : null,
        sugestao: pesoSugerido(`${c.slug} ${c.nome}`),
        produtos: n?.produtos ?? 0,
        estimados: n?.estimados ?? 0,
        semPeso: n?.semPeso ?? 0,
      });
      if (nivel < 10) andar(c.id, nivel + 1, caminho);
    }
  };
  andar(null, 0, "");
  return { linhas, resumo };
}

const texto = (p: PesoPadrao | null) =>
  p ? `${p.pesoGramas} g${p.alturaCm || p.larguraCm || p.comprimentoCm ? `, ${p.alturaCm ?? "?"}×${p.larguraCm ?? "?"}×${p.comprimentoCm ?? "?"} cm` : ""}` : "sem padrão";

async function gravar(id: string, p: PesoPadrao | null) {
  await db()
    .update(categoria)
    .set({ pesoPadraoGramas: p?.pesoGramas ?? null, alturaPadraoCm: p?.alturaCm ?? null, larguraPadraoCm: p?.larguraCm ?? null, comprimentoPadraoCm: p?.comprimentoCm ?? null })
    .where(eq(categoria.id, id));
}

/** Salva (ou tira, com null) o padrão de uma categoria e aplica. */
export async function salvarPesoPadrao(id: string, p: PesoPadrao | null, u: Quem, ctx: Contexto) {
  const [c] = await db().select().from(categoria).where(eq(categoria.id, id));
  if (!c) return { ok: false as const, erro: "Categoria não encontrada." };
  const antes: PesoPadrao | null = c.pesoPadraoGramas ? { pesoGramas: c.pesoPadraoGramas, alturaCm: c.alturaPadraoCm, larguraCm: c.larguraPadraoCm, comprimentoCm: c.comprimentoPadraoCm } : null;
  await gravar(id, p);
  const aplicados = await aplicarPesosPadrao();
  await registrar({
    categoria: "acao",
    acao: "categoria.peso_padrao",
    descricao: `Peso padrão de ${c.nome}: ${texto(antes)} → ${texto(p)}${aplicados ? ` (${aplicados} produto(s) com peso estimado)` : ""}`,
    usuario: u,
    alvo: c.nome,
    detalhe: { categoriaId: id, antes, depois: p, aplicados },
    ip: ctx.ip,
  });
  return { ok: true as const, aplicados };
}

/** Preenche com a sugestão as categorias sem padrão que têm uma, e aplica. Categoria com padrão não muda. */
export async function preencherPesosSugeridos(u: Quem, ctx: Contexto) {
  const cats = await db().select().from(categoria);
  let preenchidas = 0;
  for (const c of cats) {
    if (c.pesoPadraoGramas) continue;
    const s = pesoSugerido(`${c.slug} ${c.nome}`);
    if (!s) continue;
    await gravar(c.id, s);
    preenchidas++;
  }
  const aplicados = await aplicarPesosPadrao();
  await registrar({
    categoria: "acao",
    acao: "categoria.peso_sugerido",
    descricao: `Preencheu o peso padrão sugerido em ${preenchidas} categoria(s): ${aplicados} produto(s) com peso estimado`,
    usuario: u,
    alvo: "Peso por categoria",
    detalhe: { preenchidas, aplicados },
    ip: ctx.ip,
  });
  return { ok: true as const, preenchidas, aplicados };
}
