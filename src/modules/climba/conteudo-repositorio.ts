/*
 * Produtos da loja antiga (Climba) no banco: lê as páginas públicas de produto (uma por segundo, em
 * segundo plano), grava nome, descrição e fotos, sugere o produto novo pelo nome e, quando a equipe
 * confirma, liga o endereço antigo ao produto (301 exato) e copia a descrição se o produto não tem.
 */
import "server-only";
import { and, asc, count, eq, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar, registrarVarios } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { aoMudarProdutos } from "@/modules/busca/repositorio";
import { recalcularNota } from "@/modules/catalogo/repositorio";
import { estaEmMaiusculas } from "@/modules/catalogo/nome";
import { lerPaginaProduto, melhoresCandidatos, nomeParaProduto, provavel, type Candidato } from "./conteudo";
import { limparCacheEnderecos } from "./repositorio";

const log = (nivel: "info" | "erro", evento: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ nivel, evento, ...extra }));

const { conteudoClimba, enderecoClimba, produto, marca, variacao } = schema;
type Quem = Pick<UsuarioSessao, "id" | "nome">;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

const BASE = () => (process.env.CLIMBA_LOJA_URL || "https://www.shopbike.com.br").replace(/\/+$/, "");
const INTERVALO_MS = 1_000;

/* ---------------------------------------------------------------- sugestão */

async function candidatos(): Promise<Candidato[]> {
  return db().select({ id: produto.id, nome: produto.nome, marca: marca.nome }).from(produto).leftJoin(marca, eq(marca.id, produto.marcaId));
}

function sugestao(p: { nome: string; marca: string }, cs: Candidato[]) {
  const melhores = melhoresCandidatos(p, cs);
  return { sugestaoId: melhores[0]?.id ?? null, sugestaoNota: melhores[0] ? Math.round(melhores[0].nota * 100) : null, provavel: provavel(melhores) };
}

/** Recalcula a sugestão das páginas ainda sem par (depois que chegam produtos novos da Bruning). */
export async function recalcularSugestoes() {
  const [cs, linhas] = await Promise.all([
    candidatos(),
    db()
      .select()
      .from(conteudoClimba)
      .where(and(isNull(conteudoClimba.produtoId), eq(conteudoClimba.semPar, false), isNotNull(conteudoClimba.lidoEm))),
  ]);
  for (const l of linhas) await db().update(conteudoClimba).set(sugestao(l, cs)).where(eq(conteudoClimba.climbaId, l.climbaId));
  return linhas.length;
}

/* ---------------------------------------------------------------- leitura */

/** Uma página: lê, grava e sugere. Erro (404, fora do ar) fica gravado na linha. */
export async function lerPagina(climbaId: number, caminho: string, cs: Candidato[], buscar: typeof fetch = fetch) {
  let erro: string | null = null;
  let dados: ReturnType<typeof lerPaginaProduto> = null;
  try {
    const r = await buscar(`${BASE()}${caminho}`, { headers: { "user-agent": "ShopBike-migracao/1.0" }, signal: AbortSignal.timeout(20_000), redirect: "follow", cache: "no-store" });
    if (r.status === 404 || r.status === 410) erro = "não existe mais na loja antiga";
    else if (!r.ok) erro = `a loja antiga respondeu ${r.status}`;
    else {
      dados = lerPaginaProduto(await r.text());
      if (!dados) erro = "a página não tem produto";
    }
  } catch (e) {
    erro = (e as Error).name === "TimeoutError" ? "a loja antiga não respondeu em 20 s" : "sem conexão com a loja antiga";
  }
  const agora = new Date();
  const valores = dados ? { ...dados, ...sugestao(dados, cs), lidoEm: agora, erro: null } : { lidoEm: agora, erro };
  await db()
    .insert(conteudoClimba)
    .values({ climbaId, caminho, ...valores })
    .onConflictDoUpdate({ target: conteudoClimba.climbaId, set: { caminho, ...valores } });
  return !erro;
}

type Estado = { rodando: boolean; lidas: number; erros: number; inicio: number | null };
const estado: Estado = { rodando: false, lidas: 0, erros: 0, inicio: null };
export const estadoLeitura = () => ({ ...estado });

/** Endereços de produto da Climba ainda não lidos (ou com erro, para tentar de novo). */
async function pendentes(limite: number) {
  return db()
    .select({ climbaId: enderecoClimba.climbaId, caminho: enderecoClimba.caminho })
    .from(enderecoClimba)
    .leftJoin(conteudoClimba, eq(conteudoClimba.climbaId, enderecoClimba.climbaId))
    .where(and(eq(enderecoClimba.tipo, "produto"), isNotNull(enderecoClimba.climbaId), or(isNull(conteudoClimba.climbaId), isNotNull(conteudoClimba.erro))))
    .orderBy(asc(enderecoClimba.climbaId))
    .limit(limite);
}

/**
 * Começa a ler em segundo plano (uma página por segundo) e volta na hora. Se já está lendo, não começa
 * outra. Uma passada só: o que deu erro fica para o próximo "Ler".
 */
export function iniciarLeitura(espera = INTERVALO_MS) {
  if (estado.rodando) return false;
  Object.assign(estado, { rodando: true, lidas: 0, erros: 0, inicio: Date.now() });
  void (async () => {
    try {
      const fila = await pendentes(10_000);
      let cs = await candidatos();
      for (const [i, p] of fila.entries()) {
        if (!estado.rodando) break;
        if (i && i % 200 === 0) cs = await candidatos();
        if (await lerPagina(p.climbaId!, p.caminho, cs)) estado.lidas++;
        else estado.erros++;
        await new Promise((r) => setTimeout(r, espera));
      }
    } catch (e) {
      log("erro", "climba.leitura_falhou", { motivo: (e as Error).message });
    } finally {
      estado.rodando = false;
      log("info", "climba.leitura_terminou", { lidas: estado.lidas, erros: estado.erros });
    }
  })();
  return true;
}

export function pararLeitura() {
  estado.rodando = false;
}

/* ---------------------------------------------------------------- painel */

export type FiltroConteudo = { situacao?: "provaveis" | "escolher" | "ligados" | "sem_par" | "erro" | ""; q?: string; pagina?: number };
const POR_PAGINA = 50;

function onde(f: FiltroConteudo): SQL | undefined {
  const c: SQL[] = [isNotNull(conteudoClimba.lidoEm)];
  const aberto = and(isNull(conteudoClimba.produtoId), eq(conteudoClimba.semPar, false), isNull(conteudoClimba.erro))!;
  if (f.situacao === "provaveis") c.push(and(aberto, eq(conteudoClimba.provavel, true))!);
  if (f.situacao === "escolher") c.push(and(aberto, eq(conteudoClimba.provavel, false))!);
  if (f.situacao === "ligados") c.push(isNotNull(conteudoClimba.produtoId));
  if (f.situacao === "sem_par") c.push(eq(conteudoClimba.semPar, true));
  if (f.situacao === "erro") c.push(isNotNull(conteudoClimba.erro));
  if (f.q?.trim()) {
    const t = `%${f.q.trim().replace(/[%_\\]/g, (x) => "\\" + x)}%`;
    c.push(or(ilike(conteudoClimba.nome, t), ilike(conteudoClimba.caminho, t))!);
  }
  return and(...c);
}

export async function painelConteudo(f: FiltroConteudo = {}) {
  const pagina = Math.max(1, f.pagina ?? 1);
  const sug = sql`(select p.nome from ${produto} p where p.id = ${conteudoClimba.sugestaoId})`;
  const lig = sql`(select p.nome from ${produto} p where p.id = ${conteudoClimba.produtoId})`;
  const [linhas, [{ total }], [{ total: sugeridas }], [resumo]] = await Promise.all([
    db()
      .select({
        climbaId: conteudoClimba.climbaId,
        caminho: conteudoClimba.caminho,
        nome: conteudoClimba.nome,
        marca: conteudoClimba.marca,
        categoria: conteudoClimba.categoria,
        descricao: sql<string>`left(${conteudoClimba.descricao}, 400)`,
        temDescricao: sql<boolean>`${conteudoClimba.descricao} <> ''`,
        fotos: sql<number>`jsonb_array_length(${conteudoClimba.imagens})`,
        erro: conteudoClimba.erro,
        sugestaoId: conteudoClimba.sugestaoId,
        sugestaoNome: sql<string | null>`${sug}`,
        sugestaoNota: conteudoClimba.sugestaoNota,
        provavel: conteudoClimba.provavel,
        produtoId: conteudoClimba.produtoId,
        produtoNome: sql<string | null>`${lig}`,
        semPar: conteudoClimba.semPar,
      })
      .from(conteudoClimba)
      .where(onde(f))
      .orderBy(sql`${conteudoClimba.sugestaoNota} desc nulls last`, asc(conteudoClimba.nome))
      .limit(POR_PAGINA)
      .offset((pagina - 1) * POR_PAGINA),
    db().select({ total: count() }).from(conteudoClimba).where(onde(f)),
    db().select({ total: count() }).from(conteudoClimba).where(and(onde({ situacao: "escolher", q: f.q }), isNotNull(conteudoClimba.sugestaoId))),
    db().execute(sql`
      select
        (select count(*)::int from "endereco_climba" where "tipo" = 'produto') as "enderecos",
        count(*) filter (where "lido_em" is not null)::int as "lidos",
        count(*) filter (where "erro" is not null)::int as "erros",
        count(*) filter (where "produto_id" is not null)::int as "ligados",
        count(*) filter (where "sem_par")::int as "semPar",
        count(*) filter (where "produto_id" is null and not "sem_par" and "erro" is null and "provavel")::int as "provaveis",
        count(*) filter (where "produto_id" is null and not "sem_par" and "erro" is null and "lido_em" is not null and not "provavel")::int as "escolher"
      from "conteudo_climba"`) as unknown as Promise<{ enderecos: number; lidos: number; erros: number; ligados: number; semPar: number; provaveis: number; escolher: number }[]>,
  ]);
  return { linhas, total, sugeridas, pagina, paginas: Math.max(1, Math.ceil(total / POR_PAGINA)), resumo, leitura: estadoLeitura() };
}

/** Busca de produto novo para a escolha manual (nome ou código). */
export async function buscarProdutosNovos(q: string) {
  if (q.trim().length < 2) return [];
  const like = (x: string) => `%${x.replace(/[%_\\]/g, (c) => "\\" + c)}%`;
  // cada palavra em qualquer ordem no nome ("Camisa Jersey Feminina" acha "CAMISA JERSEY FURBO ... FEMININA"); ou o código inteiro
  const palavras = q.trim().split(/\s+/).slice(0, 8);
  const t = like(q.trim());
  return db()
    .select({ id: produto.id, nome: produto.nome, codigo: produto.codigo })
    .from(produto)
    .where(or(and(...palavras.map((p) => ilike(produto.nome, like(p)))), ilike(produto.codigo, t), ilike(produto.codigoErp, t)))
    .orderBy(asc(produto.nome))
    .limit(20);
}

/* ---------------------------------------------------------------- confirmar */

/**
 * Liga páginas da Climba a produtos novos: o endereço antigo passa a ir para o produto (301) e, se o
 * produto não tem descrição, ganha a da loja antiga. Descrição já escrita nunca é trocada.
 */
export async function ligar(pares: { climbaId: number; produtoId: string }[], u: Quem, ctx: Contexto) {
  if (!pares.length) return { ligados: 0, descricoes: 0, nomes: 0 };
  const linhas = await db()
    .select()
    .from(conteudoClimba)
    .where(
      inArray(
        conteudoClimba.climbaId,
        pares.map((p) => p.climbaId),
      ),
    );
  const porId = new Map(linhas.map((l) => [l.climbaId, l]));
  const produtos = await db()
    .select({ id: produto.id, nome: produto.nome, descricao: produto.descricao })
    .from(produto)
    .where(inArray(produto.id, [...new Set(pares.map((p) => p.produtoId))]));
  const prodPorId = new Map(produtos.map((p) => [p.id, p]));
  const vars = await db()
    .select({ produtoId: variacao.produtoId, cor: variacao.cor, tamanho: variacao.tamanho })
    .from(variacao)
    .where(inArray(variacao.produtoId, [...prodPorId.keys()]));
  const varsPorProduto = new Map<string, { cor: string; tamanho: string }[]>();
  for (const v of vars) varsPorProduto.set(v.produtoId, [...(varsPorProduto.get(v.produtoId) ?? []), v]);
  const agora = new Date();
  const comDescricao = new Set<string>();
  const comNome = new Set<string>();
  const registros: Parameters<typeof registrarVarios>[0] = [];
  for (const par of pares) {
    const l = porId.get(par.climbaId);
    const p = prodPorId.get(par.produtoId);
    if (!l || !p) continue;
    // nome: só se o produto ainda tem o nome da Bruning (todo em maiúsculas); a primeira página ligada vale
    const novoNome = !comNome.has(p.id) && estaEmMaiusculas(p.nome) ? nomeParaProduto(l.nome, varsPorProduto.get(p.id) ?? []) : null;
    await db().transaction(async (tx) => {
      await tx.update(conteudoClimba).set({ produtoId: p.id, semPar: false, confirmadoEm: agora, confirmadoPor: u.nome }).where(eq(conteudoClimba.climbaId, l.climbaId));
      await tx
        .update(enderecoClimba)
        .set({ produtoId: p.id, atualizadoEm: agora })
        .where(and(eq(enderecoClimba.tipo, "produto"), eq(enderecoClimba.climbaId, l.climbaId)));
      // a mesma descrição vale para todas as cores da loja antiga que caem no mesmo produto: só a primeira copia
      if (l.descricao && !p.descricao.trim() && !comDescricao.has(p.id)) {
        await tx.update(produto).set({ descricao: l.descricao, atualizadoEm: agora }).where(eq(produto.id, p.id));
        comDescricao.add(p.id);
      }
      if (novoNome) {
        await tx.update(produto).set({ nome: novoNome, atualizadoEm: agora }).where(eq(produto.id, p.id));
        comNome.add(p.id);
      }
    });
    const nomeAntes = novoNome ? p.nome : null;
    if (novoNome) p.nome = novoNome;
    registros.push({
      categoria: "acao",
      acao: "produto.loja_antiga",
      descricao: `Ligou o produto ${p.nome} à página da loja antiga ${l.caminho}${comDescricao.has(p.id) && !p.descricao.trim() ? " e copiou a descrição" : ""}${nomeAntes ? ` e trocou o nome "${nomeAntes}" pelo de lá` : ""}`,
      usuario: u,
      alvo: p.nome,
      detalhe: { produtoId: p.id, climbaId: l.climbaId, caminho: l.caminho, ...(nomeAntes ? { nomeAntes } : {}) },
      ip: ctx.ip,
    });
    p.descricao = comDescricao.has(p.id) ? l.descricao : p.descricao;
  }
  await registrarVarios(registros);
  for (const id of comDescricao) await recalcularNota(id);
  limparCacheEnderecos();
  const mudados = [...new Set([...comDescricao, ...comNome])];
  if (mudados.length) await aoMudarProdutos(mudados);
  return { ligados: registros.length, descricoes: comDescricao.size, nomes: comNome.size };
}

/** Confirma de uma vez todas as sugestões prováveis ainda abertas. */
export async function confirmarProvaveis(u: Quem, ctx: Contexto) {
  const rs = await db()
    .select({ climbaId: conteudoClimba.climbaId, produtoId: conteudoClimba.sugestaoId })
    .from(conteudoClimba)
    .where(and(isNull(conteudoClimba.produtoId), eq(conteudoClimba.semPar, false), isNull(conteudoClimba.erro), eq(conteudoClimba.provavel, true), isNotNull(conteudoClimba.sugestaoId)));
  return ligar(
    rs.map((r) => ({ climbaId: r.climbaId, produtoId: r.produtoId! })),
    u,
    ctx,
  );
}

/**
 * Confirma de uma vez as sugestões da aba "Para escolher" (as que têm sugestão), só as da busca, se houver.
 * A equipe conferiu por amostra; dá para desfazer uma a uma na aba Ligadas.
 */
export async function confirmarSugestoes(q: string, u: Quem, ctx: Contexto) {
  const rs = await db()
    .select({ climbaId: conteudoClimba.climbaId, produtoId: conteudoClimba.sugestaoId })
    .from(conteudoClimba)
    .where(and(onde({ situacao: "escolher", q }), isNotNull(conteudoClimba.sugestaoId)));
  return ligar(
    rs.map((r) => ({ climbaId: r.climbaId, produtoId: r.produtoId! })),
    u,
    ctx,
  );
}

/** "Não existe na loja nova" (o endereço antigo segue no 302 provisório) ou desfaz isso. */
export async function marcarSemPar(climbaId: number, semPar: boolean, u: Quem, ctx: Contexto) {
  const [l] = await db()
    .update(conteudoClimba)
    .set({ semPar, confirmadoEm: new Date(), confirmadoPor: u.nome })
    .where(and(eq(conteudoClimba.climbaId, climbaId), isNull(conteudoClimba.produtoId)))
    .returning();
  if (!l) return { ok: false as const, erro: "Página não encontrada ou já ligada." };
  await registrar({
    categoria: "acao",
    acao: "produto.loja_antiga",
    descricao: `${semPar ? "Marcou sem par na loja nova" : "Reabriu"} a página da loja antiga ${l.caminho}`,
    usuario: u,
    alvo: l.nome,
    detalhe: { climbaId },
    ip: ctx.ip,
  });
  return { ok: true as const };
}

/** Desfaz a ligação (o endereço volta ao 302). A descrição copiada fica no produto. */
export async function desligar(climbaId: number, u: Quem, ctx: Contexto) {
  const [l] = await db().select().from(conteudoClimba).where(eq(conteudoClimba.climbaId, climbaId));
  if (!l?.produtoId) return { ok: false as const, erro: "Essa página não está ligada." };
  const produtoId = l.produtoId;
  await db().transaction(async (tx) => {
    await tx.update(conteudoClimba).set({ produtoId: null, confirmadoEm: null, confirmadoPor: null }).where(eq(conteudoClimba.climbaId, climbaId));
    await tx
      .update(enderecoClimba)
      .set({ produtoId: null, atualizadoEm: new Date() })
      .where(and(eq(enderecoClimba.tipo, "produto"), eq(enderecoClimba.climbaId, climbaId)));
  });
  limparCacheEnderecos();
  await registrar({
    categoria: "acao",
    acao: "produto.loja_antiga",
    descricao: `Desfez a ligação com a página da loja antiga ${l.caminho}`,
    usuario: u,
    alvo: l.nome,
    detalhe: { produtoId, climbaId },
    ip: ctx.ip,
  });
  return { ok: true as const };
}
