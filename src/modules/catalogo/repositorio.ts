/*
 * Catálogo no banco: produtos, variações, categorias e marcas.
 * Toda alteração vai para a auditoria com o que mudou (CLAUDE.md: preço é ação sensível).
 * Produto ligado ao ERP (codigo_erp preenchido) não aceita preço nem estoque pelo painel: vêm da Bruning.
 */
import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, isNull, lt, notInArray, or, sql, type SQL } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar, registrarVarios } from "@/modules/auditoria";
import { apagarSoltas } from "@/modules/midia/servidor";
import { precoVigente } from "@/modules/precos/promocao";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { descreverMudanca, type MudancaLote } from "./lote";
import { nomeEmCaixaNormal } from "./nome";
import { dadosDoCadastro, notaCadastro, LIMITE_CADASTRO_FRACO } from "./qualidade";
import { errosPorCampo, gerarSlug, normalizarEntrada, ProdutoEntrada, problemasParaPublicar, ROTULO_STATUS } from "./regras";

const { produto, variacao, marca, categoria, produtoCategoria, slugAntigoProduto, slugAntigoCategoria, produtoFoto, midia, pedidoItem } = schema;

/*
 * Coluna da consulta de fora citada dentro de subconsulta. Com uma tabela só no FROM, o Drizzle escreve "id"
 * sem a tabela, e o Postgres liga o nome à tabela de dentro (v.id): a conta sai errada sem erro nenhum.
 */
const ID_PRODUTO = sql.raw('"produto"."id"');
const ID_MARCA = sql.raw('"marca"."id"');
const ID_CATEGORIA = sql.raw('"categoria"."id"');

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

type Quem = Pick<UsuarioSessao, "id" | "nome">;
const auditar = (u: Quem, ctx: Contexto, acao: string, descricao: string, alvo: string, detalhe: Record<string, unknown>) =>
  registrar({ categoria: "acao", acao, descricao, usuario: u, alvo, detalhe, ip: ctx.ip });

const reaisTexto = (c: number | null) => (c === null ? "—" : (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

/* ---------------------------------------------------------------- lista */

export type FiltroProdutos = { busca?: string; categoriaId?: string; status?: string; revisao?: boolean; prontos?: boolean; pagina?: number; porPagina?: number };

/**
 * Pronto para ativar: rascunho que passa nas regras de publicação (`problemasParaPublicar`: preço ou
 * sob consulta, categoria, variação ativa, descrição) e tem estoque disponível. Mesma conta em SQL.
 */
const PODE_PUBLICAR = sql`(
  (${produto.precoCentavos} > 0 or ${produto.sobConsulta})
  and exists (select 1 from ${produtoCategoria} pc where pc.produto_id = ${ID_PRODUTO})
  and exists (select 1 from ${variacao} v where v.produto_id = ${ID_PRODUTO} and v.ativo)
  and (${produto.descricaoCurta} ~ '\\S' or ${produto.descricao} ~ '\\S')
)`;
const PRONTO_PARA_ATIVAR = sql`(${produto.status} = 'rascunho' and ${PODE_PUBLICAR}
  and exists (select 1 from ${variacao} v where v.produto_id = ${ID_PRODUTO} and v.ativo and v.estoque - v.reservado > 0))`;

function condicoesDaLista(f: FiltroProdutos): SQL | undefined {
  const conds: SQL[] = [];
  if (f.busca?.trim()) {
    const t = `%${f.busca.trim().replace(/[%_\\]/g, (c) => "\\" + c)}%`;
    conds.push(
      or(
        ilike(produto.nome, t),
        ilike(produto.codigo, t),
        ilike(produto.codigoErp, t),
        ilike(marca.nome, t),
        sql`exists (select 1 from ${variacao} v where v.produto_id = ${ID_PRODUTO} and (v.sku ilike ${t} or v.ean ilike ${t}))`,
      )!,
    );
  }
  if (f.categoriaId) conds.push(sql`exists (select 1 from ${produtoCategoria} pc where pc.produto_id = ${ID_PRODUTO} and pc.categoria_id = ${f.categoriaId})`);
  if (f.status) conds.push(eq(produto.status, f.status));
  if (f.revisao) conds.push(lt(produto.notaCadastro, LIMITE_CADASTRO_FRACO));
  if (f.prontos) conds.push(PRONTO_PARA_ATIVAR);
  return conds.length ? and(...conds) : undefined;
}

/** Ids de todos os produtos do filtro (seleção "todos do filtro" da ação em lote), até `limite`. */
export async function idsDoFiltro(f: FiltroProdutos, limite: number) {
  const rs = await db()
    .select({ id: produto.id })
    .from(produto)
    .leftJoin(marca, eq(marca.id, produto.marcaId))
    .where(condicoesDaLista(f))
    .orderBy(desc(produto.atualizadoEm))
    .limit(limite + 1);
  return rs.map((r) => r.id);
}

export async function listarProdutos(f: FiltroProdutos = {}) {
  const porPagina = Math.min(Math.max(f.porPagina ?? 50, 10), 200);
  const pagina = Math.max(f.pagina ?? 1, 1);
  const onde = condicoesDaLista(f);

  const linhas = await db()
    .select({
      id: produto.id,
      nome: produto.nome,
      slug: produto.slug,
      codigo: produto.codigo,
      status: produto.status,
      precoCentavos: produto.precoCentavos,
      precoDeCentavos: produto.precoDeCentavos,
      marca: marca.nome,
      atualizadoEm: produto.atualizadoEm,
      descricao: produto.descricao,
      seoDescricao: produto.seoDescricao,
      videoUrl: produto.videoUrl,
      ficha: produto.ficha,
      notaCadastro: produto.notaCadastro,
      categoria: sql<string | null>`(select c.nome from ${produtoCategoria} pc join ${categoria} c on c.id = pc.categoria_id where pc.produto_id = ${ID_PRODUTO} order by pc.principal desc limit 1)`,
      variacoes: sql<number>`(select count(*)::int from ${variacao} v where v.produto_id = ${ID_PRODUTO})`,
      estoque: sql<number>`(select coalesce(sum(v.estoque - v.reservado), 0)::int from ${variacao} v where v.produto_id = ${ID_PRODUTO} and v.ativo)`,
      cor: sql<string | null>`(select v.cor_hex from ${variacao} v where v.produto_id = ${ID_PRODUTO} and v.cor_hex is not null order by v.ordem limit 1)`,
      fotos: sql<number>`(select count(*)::int from ${produtoFoto} f where f.produto_id = ${ID_PRODUTO})`,
      promo: sql<number | null>`(select pi.preco_promocional_centavos from ${schema.promocaoItem} pi join ${schema.promocao} pr on pr.id = pi.promocao_id where pi.produto_id = ${ID_PRODUTO} and pi.removido_em is null and pr.cancelada_em is null and pr.inicio <= now() and pr.fim > now() order by pr.criado_em desc limit 1)`,
      sobConsulta: produto.sobConsulta,
      capa: sql<string | null>`(select f.midia_id from ${produtoFoto} f where f.produto_id = ${ID_PRODUTO} order by f.ordem limit 1)`,
    })
    .from(produto)
    .leftJoin(marca, eq(marca.id, produto.marcaId))
    .where(onde)
    .orderBy(desc(produto.atualizadoEm))
    .limit(porPagina)
    .offset((pagina - 1) * porPagina);

  const itens = linhas.map((l) => {
    const dados = dadosDoCadastro({ fotos: l.fotos, videoUrl: l.videoUrl, descricao: l.descricao, ficha: l.ficha, seoDescricao: l.seoDescricao });
    return {
      // preço que o cliente vê agora (com a promoção que estiver valendo)
      ...precoAgora(l),
      id: l.id, nome: l.nome, slug: l.slug, codigo: l.codigo, status: l.status, sobConsulta: l.sobConsulta, marca: l.marca, atualizadoEm: l.atualizadoEm,
      categoria: l.categoria, variacoes: l.variacoes, estoque: l.estoque, cor: l.cor, capa: l.capa, nota: l.notaCadastro, problemas: problemasDoCadastro(dados),
    };
  });
  const [{ total }] = await db().select({ total: count() }).from(produto).leftJoin(marca, eq(marca.id, produto.marcaId)).where(onde);
  return { itens, total, pagina, porPagina };
}

function precoAgora(l: { precoCentavos: number; precoDeCentavos: number | null; promo: number | null }) {
  const v = precoVigente(l, l.promo === null ? null : { precoPromocionalCentavos: l.promo, inicio: new Date(0), fim: new Date(8.64e15), cancelada: false }, new Date());
  return { precoCentavos: v.precoCentavos, precoDeCentavos: v.precoDeCentavos, emPromocao: v.emPromocao };
}

function problemasDoCadastro(d: ReturnType<typeof dadosDoCadastro>) {
  return [d.fotos < 5 && `${d.fotos}/5 fotos`, !d.video && "sem vídeo", !d.descricaoCompleta && "descrição curta", d.itensFicha < 4 && "ficha incompleta"].filter(Boolean) as string[];
}

export async function resumoCatalogo() {
  const [r] = await db()
    .select({
      total: sql<number>`count(*)::int`,
      ativos: sql<number>`count(*) filter (where ${produto.status} = 'ativo')::int`,
      rascunhos: sql<number>`count(*) filter (where ${produto.status} = 'rascunho')::int`,
      semEstoque: sql<number>`count(*) filter (where ${produto.status} = 'ativo' and not exists (select 1 from ${variacao} v where v.produto_id = ${ID_PRODUTO} and v.ativo and v.estoque - v.reservado > 0))::int`,
    })
    .from(produto);
  return r;
}

/* ---------------------------------------------------------------- um produto */

export async function obterProduto(id: string) {
  const [p] = await db().select().from(produto).where(eq(produto.id, id)).limit(1);
  if (!p) return null;
  const [cats, vars, fotos] = await Promise.all([
    db().select({ id: produtoCategoria.categoriaId, principal: produtoCategoria.principal }).from(produtoCategoria).where(eq(produtoCategoria.produtoId, id)),
    db().select().from(variacao).where(eq(variacao.produtoId, id)).orderBy(asc(variacao.ordem), asc(variacao.sku)),
    listarFotos(id),
  ]);
  return { ...p, categorias: cats.sort((a, b) => Number(b.principal) - Number(a.principal)), variacoes: vars, fotos };
}

export type ProdutoCompleto = NonNullable<Awaited<ReturnType<typeof obterProduto>>>;

/** Fotos do produto em ordem (a primeira é a capa), com os dados da imagem. */
export async function listarFotos(produtoId: string) {
  return db()
    .select({ id: produtoFoto.id, midiaId: produtoFoto.midiaId, ordem: produtoFoto.ordem, alt: produtoFoto.alt, cor: produtoFoto.cor, larguras: midia.larguras, largura: midia.largura, altura: midia.altura })
    .from(produtoFoto)
    .innerJoin(midia, eq(midia.id, produtoFoto.midiaId))
    .where(eq(produtoFoto.produtoId, produtoId))
    .orderBy(asc(produtoFoto.ordem), asc(produtoFoto.criadoEm));
}

export type FotoProduto = Awaited<ReturnType<typeof listarFotos>>[number];

/** Recalcula a nota do cadastro (depois de mexer nas fotos, que não passam pelo salvar do formulário). */
export async function recalcularNota(produtoId: string) {
  const [p] = await db().select().from(produto).where(eq(produto.id, produtoId)).limit(1);
  if (!p) return;
  const [{ fotos }] = await db().select({ fotos: count() }).from(produtoFoto).where(eq(produtoFoto.produtoId, produtoId));
  const nota = notaCadastro(dadosDoCadastro({ fotos, videoUrl: p.videoUrl, descricao: p.descricao, ficha: p.ficha, seoDescricao: p.seoDescricao }));
  await db().update(produto).set({ notaCadastro: nota }).where(eq(produto.id, produtoId));
}

export async function historicoDoProduto(id: string) {
  return db()
    .select({ quando: schema.auditoria.quando, quem: schema.auditoria.usuarioNome, descricao: schema.auditoria.descricao })
    .from(schema.auditoria)
    .where(sql`${schema.auditoria.detalhe}->>'produtoId' = ${id}`)
    .orderBy(desc(schema.auditoria.quando))
    .limit(30);
}

/* ---------------------------------------------------------------- salvar */

export type ResultadoSalvar = { ok: true; id: string; avisos: string[] } | { ok: false; erros: Record<string, string> };

/** Erros de valor único do banco → campo do formulário. */
function campoDoConflito(e: unknown): Record<string, string> | null {
  const c = e as { code?: string; constraint_name?: string; constraint?: string; cause?: { code?: string; constraint_name?: string } };
  const codigo = c.code ?? c.cause?.code;
  const nome = c.constraint_name ?? c.constraint ?? c.cause?.constraint_name ?? "";
  if (codigo !== "23505") return null;
  if (nome.includes("slug")) return { slug: "Já existe um produto com esse endereço." };
  if (nome.includes("codigo_erp")) return { codigo: "Já existe um produto com esse código no ERP." };
  if (nome.includes("codigo")) return { codigo: "Já existe um produto com esse código." };
  if (nome.includes("sku")) return { variacoes: "Algum SKU já está em outro produto." };
  return { _: "Já existe um registro com esses dados." };
}

export async function salvarProduto(bruto: unknown, u: Quem, ctx: Contexto): Promise<ResultadoSalvar> {
  const lido = ProdutoEntrada.safeParse(bruto);
  if (!lido.success) return { ok: false, erros: errosPorCampo(lido.error) };
  const e = normalizarEntrada(lido.data);
  if (e.status === "ativo") {
    const falta = problemasParaPublicar(e);
    if (falta.length) return { ok: false, erros: { status: `Para ativar: ${falta.join(" ")}` } };
  }
  const antes = e.id ? await obterProduto(e.id) : null;
  if (e.id && !antes) return { ok: false, erros: { _: "Produto não encontrado." } };
  const doErp = Boolean(antes?.codigoErp);

  // slug que já foi de outro produto continua apontando para ele (não sequestra o 301)
  const [slugDeOutro] = await db().select().from(slugAntigoProduto).where(eq(slugAntigoProduto.slug, e.slug)).limit(1);
  if (slugDeOutro && slugDeOutro.produtoId !== e.id) return { ok: false, erros: { slug: "Esse endereço já foi de outro produto. Escolha outro." } };

  const campos = {
    nome: e.nome,
    slug: e.slug,
    codigo: e.codigo,
    ean: e.ean || null,
    marcaId: e.marcaId,
    status: e.status,
    descricaoCurta: e.descricaoCurta,
    descricao: e.descricao,
    ficha: e.ficha,
    garantia: e.garantia,
    disponibilidade: e.disponibilidade,
    tabelaTamanhos: e.tabelaTamanhos,
    // ligado ao ERP: preço vem da Bruning
    precoCentavos: doErp ? antes!.precoCentavos : e.precoCentavos,
    precoDeCentavos: e.precoDeCentavos,
    sobConsulta: e.sobConsulta,
    limiteParcelas: e.limiteParcelas,
    pesoGramas: e.pesoGramas,
    // peso estimado pela categoria continua estimado até alguém digitar outro valor
    pesoEstimado: Boolean(antes?.pesoEstimado && e.pesoGramas === antes.pesoGramas),
    alturaCm: e.alturaCm,
    larguraCm: e.larguraCm,
    comprimentoCm: e.comprimentoCm,
    manuseioDias: e.manuseioDias,
    seoTitulo: e.seoTitulo,
    seoDescricao: e.seoDescricao,
    videoUrl: e.videoUrl || null,
    selos: e.selos,
    tags: e.tags,
    seminova: e.seminova,
    notaCadastro: notaCadastro(dadosDoCadastro({ fotos: antes?.fotos.length ?? 0, videoUrl: e.videoUrl || null, descricao: e.descricao, ficha: e.ficha, seoDescricao: e.seoDescricao })),
    atualizadoEm: new Date(),
    // entrou na loja agora: conta como lançamento
    ...(e.status === "ativo" && antes?.status !== "ativo" ? { ativadoEm: new Date() } : {}),
  };

  let id = e.id ?? "";
  try {
    await db().transaction(async (tx) => {
      if (antes) {
        await tx.update(produto).set(campos).where(eq(produto.id, antes.id));
        if (antes.slug !== e.slug) {
          await tx.delete(slugAntigoProduto).where(eq(slugAntigoProduto.slug, e.slug));
          await tx.insert(slugAntigoProduto).values({ slug: antes.slug, produtoId: antes.id }).onConflictDoUpdate({ target: slugAntigoProduto.slug, set: { produtoId: antes.id } });
        }
      } else {
        const [novo] = await tx.insert(produto).values(campos).returning({ id: produto.id });
        id = novo.id;
      }

      await tx.delete(produtoCategoria).where(eq(produtoCategoria.produtoId, id));
      if (e.categorias.length) await tx.insert(produtoCategoria).values(e.categorias.map((c) => ({ produtoId: id, categoriaId: c.id, principal: c.principal })));

      // variações: atualiza as que vieram com id, cria as novas, apaga as que saíram (só sem estoque nem reserva)
      const mantidas = e.variacoes.filter((v) => v.id).map((v) => v.id!);
      const saindo = (antes?.variacoes ?? []).filter((v) => !mantidas.includes(v.id));
      const presas = saindo.filter((v) => v.estoque > 0 || v.reservado > 0);
      if (presas.length) throw new ErroDeCampo({ variacoes: `Não dá para remover variação com estoque ou reserva: ${presas.map((v) => v.sku).join(", ")}.` });
      // vendida (está em algum pedido): o pedido continua apontando para o SKU, então só desativa
      const vendidas = saindo.length
        ? await tx
            .selectDistinct({ id: pedidoItem.variacaoId })
            .from(pedidoItem)
            .where(
              inArray(
                pedidoItem.variacaoId,
                saindo.map((v) => v.id),
              ),
            )
        : [];
      if (vendidas.length) throw new ErroDeCampo({ variacoes: `Variação que já está em pedido não pode ser removida, só desativada: ${saindo.filter((v) => vendidas.some((x) => x.id === v.id)).map((v) => v.sku).join(", ")}.` });
      if (saindo.length) await tx.delete(variacao).where(and(eq(variacao.produtoId, id), notInArray(variacao.id, mantidas.length ? mantidas : ["00000000-0000-0000-0000-000000000000"])));
      for (const [i, v] of e.variacoes.entries()) {
        const anterior = antes?.variacoes.find((x) => x.id === v.id);
        const dados = { sku: v.sku, ean: v.ean || null, tamanho: v.tamanho, cor: v.cor, corHex: v.corHex || null, aro: v.aro || null, ativo: v.ativo, ordem: i, estoque: doErp && anterior ? anterior.estoque : v.estoque };
        if (anterior) await tx.update(variacao).set(dados).where(eq(variacao.id, anterior.id));
        else await tx.insert(variacao).values({ ...dados, produtoId: id });
      }
    });
  } catch (err) {
    if (err instanceof ErroDeCampo) return { ok: false, erros: err.erros };
    const conflito = campoDoConflito(err);
    if (conflito) return { ok: false, erros: conflito };
    throw err;
  }

  const mudancas = descreverMudancas(antes, e, doErp);
  await auditar(u, ctx, antes ? "produto.alterado" : "produto.criado", antes ? `Alterou o produto ${e.nome}${mudancas.length ? `: ${mudancas.join("; ")}` : ""}` : `Criou o produto ${e.nome} (${ROTULO_STATUS[e.status]})`, e.nome, {
    produtoId: id,
    mudancas,
  });
  const avisos = doErp && (e.precoCentavos !== antes!.precoCentavos || e.variacoes.some((v) => antes!.variacoes.find((x) => x.id === v.id && x.estoque !== v.estoque))) ? ["Preço e estoque deste produto vêm da Bruning: as mudanças nesses campos foram ignoradas."] : [];
  return { ok: true, id, avisos };
}

class ErroDeCampo extends Error {
  constructor(public erros: Record<string, string>) {
    super("erro de campo");
  }
}

function descreverMudancas(antes: ProdutoCompleto | null, e: ProdutoEntrada, doErp: boolean) {
  if (!antes) return [];
  const m: string[] = [];
  if (antes.nome !== e.nome) m.push(`nome “${antes.nome}” → “${e.nome}”`);
  if (antes.slug !== e.slug) m.push(`endereço /p/${antes.slug} → /p/${e.slug} (301 criado)`);
  if (antes.status !== e.status) m.push(`status ${ROTULO_STATUS[antes.status as keyof typeof ROTULO_STATUS]} → ${ROTULO_STATUS[e.status]}`);
  if (!doErp && antes.precoCentavos !== e.precoCentavos) m.push(`preço ${reaisTexto(antes.precoCentavos)} → ${reaisTexto(e.precoCentavos)}`);
  if (antes.sobConsulta !== e.sobConsulta) m.push(e.sobConsulta ? "passou a preço sob consulta" : "deixou de ser sob consulta");
  if (antes.precoDeCentavos !== e.precoDeCentavos) m.push(`preço “de” ${reaisTexto(antes.precoDeCentavos)} → ${reaisTexto(e.precoDeCentavos)}`);
  if (antes.limiteParcelas !== e.limiteParcelas) m.push(`parcelas ${antes.limiteParcelas ?? "regra geral"} → ${e.limiteParcelas ?? "regra geral"}`);
  if (!doErp)
    for (const v of e.variacoes) {
      const a = antes.variacoes.find((x) => x.id === v.id);
      if (a && a.estoque !== v.estoque) m.push(`estoque ${v.sku} ${a.estoque} → ${v.estoque}`);
    }
  const novas = e.variacoes.filter((v) => !v.id).map((v) => v.sku);
  if (novas.length) m.push(`variações novas: ${novas.join(", ")}`);
  const removidas = antes.variacoes.filter((a) => !e.variacoes.some((v) => v.id === a.id)).map((a) => a.sku);
  if (removidas.length) m.push(`variações removidas: ${removidas.join(", ")}`);
  const textos: [string, string, string][] = [
    ["descrição", antes.descricao, e.descricao],
    ["descrição curta", antes.descricaoCurta, e.descricaoCurta],
    ["SEO", antes.seoTitulo + antes.seoDescricao, e.seoTitulo + e.seoDescricao],
    ["ficha técnica", JSON.stringify(antes.ficha), JSON.stringify(e.ficha)],
    ["categorias", JSON.stringify(antes.categorias.map((c) => c.id).sort()), JSON.stringify(e.categorias.map((c) => c.id).sort())],
    ["selos", JSON.stringify(antes.selos), JSON.stringify(e.selos)],
  ];
  for (const [rot, a, b] of textos) if (a !== b) m.push(`${rot} alterada`.replace("categorias alterada", "categorias alteradas").replace("selos alterada", "selos alterados"));
  return m;
}

export async function duplicarProduto(id: string, u: Quem, ctx: Contexto) {
  const p = await obterProduto(id);
  if (!p) return { ok: false as const, erro: "Produto não encontrado." };
  let n = 1;
  while ((await db().select({ id: produto.id }).from(produto).where(or(eq(produto.slug, `${p.slug}-copia-${n}`), eq(produto.codigo, `${p.codigo}-C${n}`))).limit(1)).length) n++;
  const sufixo = `-C${n}`;
  const r = await salvarProduto(
    {
      ...entradaDoProduto(p),
      id: undefined,
      nome: `${p.nome} (cópia)`,
      slug: `${p.slug}-copia-${n}`,
      codigo: `${p.codigo}${sufixo}`,
      status: "rascunho",
      variacoes: p.variacoes.map((v) => ({ sku: `${v.sku}${sufixo}`.slice(0, 60), ean: "", tamanho: v.tamanho, cor: v.cor, corHex: v.corHex ?? "", aro: v.aro ?? "", estoque: 0, ativo: v.ativo })),
    },
    u,
    ctx,
  );
  if (!r.ok) return { ok: false as const, erro: Object.values(r.erros)[0] };
  // a cópia usa as mesmas imagens (a mídia só é apagada quando nenhum produto usa mais)
  if (p.fotos.length) {
    await db().insert(produtoFoto).values(p.fotos.map((f) => ({ produtoId: r.id, midiaId: f.midiaId, ordem: f.ordem, alt: f.alt, cor: f.cor })));
    await recalcularNota(r.id);
  }
  return { ok: true as const, id: r.id };
}

/** Produto do banco no formato do formulário. */
export function entradaDoProduto(p: ProdutoCompleto): ProdutoEntrada {
  return {
    id: p.id,
    nome: p.nome,
    slug: p.slug,
    codigo: p.codigo,
    ean: p.ean ?? "",
    marcaId: p.marcaId,
    status: p.status as ProdutoEntrada["status"],
    descricaoCurta: p.descricaoCurta,
    descricao: p.descricao,
    ficha: p.ficha,
    garantia: p.garantia,
    disponibilidade: p.disponibilidade as ProdutoEntrada["disponibilidade"],
    tabelaTamanhos: p.tabelaTamanhos as ProdutoEntrada["tabelaTamanhos"],
    precoCentavos: p.precoCentavos,
    precoDeCentavos: p.precoDeCentavos,
    sobConsulta: p.sobConsulta,
    limiteParcelas: p.limiteParcelas,
    pesoGramas: p.pesoGramas,
    alturaCm: p.alturaCm,
    larguraCm: p.larguraCm,
    comprimentoCm: p.comprimentoCm,
    manuseioDias: p.manuseioDias,
    seoTitulo: p.seoTitulo,
    seoDescricao: p.seoDescricao,
    videoUrl: p.videoUrl ?? "",
    selos: p.selos as ProdutoEntrada["selos"],
    tags: p.tags,
    seminova: p.seminova as ProdutoEntrada["seminova"],
    categorias: p.categorias,
    variacoes: p.variacoes.map((v) => ({ id: v.id, sku: v.sku, ean: v.ean ?? "", tamanho: v.tamanho, cor: v.cor, corHex: v.corHex ?? "", aro: v.aro ?? "", estoque: v.estoque, ativo: v.ativo })),
  };
}

/**
 * Pausar ou ativar vários de uma vez (barra de ações em lote). Ativar só os que passam nas regras de
 * publicação; os outros voltam em `recusados`. Um registro de auditoria por produto (histórico de cada um).
 */
export async function mudarStatusEmLote(ids: string[], status: "ativo" | "inativo", u: Quem, ctx: Contexto) {
  if (!ids.length) return { alterados: 0, recusados: [] as string[], totalRecusados: 0 };
  const alvo = and(inArray(produto.id, ids), sql`${produto.status} <> ${status}`);
  const antes = await db()
    .select({ id: produto.id, nome: produto.nome, status: produto.status, pode: sql<boolean>`${PODE_PUBLICAR}` })
    .from(produto)
    .where(alvo);
  const mudam = antes.filter((p) => status === "inativo" || p.pode);
  const recusados = antes.filter((p) => status === "ativo" && !p.pode).map((p) => p.nome);
  if (mudam.length) {
    const agora = new Date();
    await db()
      .update(produto)
      .set({ status, atualizadoEm: agora, ...(status === "ativo" ? { ativadoEm: agora } : {}) })
      .where(inArray(produto.id, mudam.map((p) => p.id)));
    await registrarVarios(
      mudam.map((p) => ({
        categoria: "acao",
        acao: "produto.alterado",
        descricao: `Alterou o produto ${p.nome}: status ${ROTULO_STATUS[p.status as keyof typeof ROTULO_STATUS] ?? p.status} → ${ROTULO_STATUS[status]} (em lote)`,
        usuario: u,
        alvo: p.nome,
        detalhe: { produtoId: p.id },
        ip: ctx.ip,
      })),
    );
  }
  return { alterados: mudam.length, recusados: recusados.slice(0, 20), totalRecusados: recusados.length };
}

/**
 * Categoria, marca ou peso de vários produtos numa transação. Devolve quantos mudaram e o nome usado
 * no aviso. Um registro de auditoria por produto, com "(em lote)".
 */
export async function editarEmLote(ids: string[], m: MudancaLote, u: Quem, ctx: Contexto): Promise<{ ok: true; alterados: number; nome: string | null } | { ok: false; erro: string }> {
  if (!ids.length) return { ok: true, alterados: 0, nome: null };
  let nome: string | null = null;
  if (m.tipo === "categoria") {
    const [c] = await db().select({ nome: categoria.nome }).from(categoria).where(eq(categoria.id, m.categoriaId));
    if (!c) return { ok: false, erro: "Categoria não encontrada." };
    nome = c.nome;
  }
  if (m.tipo === "marca" && m.marcaId) {
    const [c] = await db().select({ nome: marca.nome }).from(marca).where(eq(marca.id, m.marcaId));
    if (!c) return { ok: false, erro: "Marca não encontrada." };
    nome = c.nome;
  }
  const produtos = await db().select({ id: produto.id, nome: produto.nome }).from(produto).where(inArray(produto.id, ids));
  const lista = produtos.map((p) => p.id);
  if (!lista.length) return { ok: true, alterados: 0, nome };
  const agora = new Date();
  await db().transaction(async (tx) => {
    if (m.tipo === "categoria") {
      if (m.modo === "trocar") {
        await tx.delete(produtoCategoria).where(inArray(produtoCategoria.produtoId, lista));
        await tx.insert(produtoCategoria).values(lista.map((produtoId) => ({ produtoId, categoriaId: m.categoriaId, principal: true })));
      } else {
        await tx.execute(sql`
          insert into "produto_categoria" ("produto_id", "categoria_id", "principal")
          select p."id", ${m.categoriaId}, not exists (select 1 from "produto_categoria" x where x."produto_id" = p."id" and x."principal")
          from "produto" p where p."id" in (${sql.join(lista.map((id) => sql`${id}`), sql`, `)})
          on conflict do nothing`);
      }
      await tx.update(produto).set({ atualizadoEm: agora }).where(inArray(produto.id, lista));
    } else if (m.tipo === "marca") {
      await tx.update(produto).set({ marcaId: m.marcaId, atualizadoEm: agora }).where(inArray(produto.id, lista));
    } else {
      const { pesoGramas, alturaCm, larguraCm, comprimentoCm } = m.peso;
      await tx
        .update(produto)
        .set({
          pesoGramas,
          pesoEstimado: false,
          atualizadoEm: agora,
          ...(alturaCm ? { alturaCm } : {}),
          ...(larguraCm ? { larguraCm } : {}),
          ...(comprimentoCm ? { comprimentoCm } : {}),
        })
        .where(inArray(produto.id, lista));
    }
  });
  const texto = descreverMudanca(m, nome);
  await registrarVarios(
    produtos.map((p) => ({ categoria: "acao", acao: "produto.alterado", descricao: `Alterou o produto ${p.nome}: ${texto} (em lote)`, usuario: u, alvo: p.nome, detalhe: { produtoId: p.id, lote: m }, ip: ctx.ip })),
  );
  return { ok: true, alterados: lista.length, nome };
}

/* ---------------------------------------------------------------- nomes em maiúsculas */

/** Nomes que mudariam (só os inteiros em maiúsculas), com exemplos para a equipe conferir. */
export async function previaNomes(ids: string[], exemplos = 30) {
  if (!ids.length) return { total: 0, mudam: 0, exemplos: [] as { id: string; antes: string; depois: string }[] };
  const produtos = await db().select({ id: produto.id, nome: produto.nome }).from(produto).where(inArray(produto.id, ids));
  const mudam = produtos.flatMap((p) => {
    const depois = nomeEmCaixaNormal(p.nome);
    return depois ? [{ id: p.id, antes: p.nome, depois }] : [];
  });
  return { total: produtos.length, mudam: mudam.length, exemplos: mudam.slice(0, exemplos) };
}

/**
 * Passa os nomes inteiros em maiúsculas para caixa normal. Nome com minúsculas (escrito por alguém)
 * não muda. O endereço (slug) não muda. Um registro de auditoria por produto (histórico dele).
 */
export async function arrumarNomes(ids: string[], u: Quem, ctx: Contexto): Promise<{ alterados: number }> {
  if (!ids.length) return { alterados: 0 };
  const produtos = await db().select({ id: produto.id, nome: produto.nome }).from(produto).where(inArray(produto.id, ids));
  const mudam = produtos.flatMap((p) => {
    const depois = nomeEmCaixaNormal(p.nome);
    return depois ? [{ id: p.id, antes: p.nome, depois }] : [];
  });
  if (!mudam.length) return { alterados: 0 };
  const agora = new Date();
  await db().transaction(async (tx) => {
    // confere de novo dentro da transação: só troca se o nome ainda é o mesmo que foi lido
    for (const m of mudam) await tx.update(produto).set({ nome: m.depois, atualizadoEm: agora }).where(and(eq(produto.id, m.id), eq(produto.nome, m.antes)));
  });
  await registrarVarios(
    mudam.map((m) => ({ categoria: "acao", acao: "produto.alterado", descricao: `Alterou o produto ${m.depois}: nome "${m.antes}" → "${m.depois}" (em lote)`, usuario: u, alvo: m.depois, detalhe: { produtoId: m.id, nomeAntes: m.antes }, ip: ctx.ip })),
  );
  return { alterados: mudam.length };
}

/* ---------------------------------------------------------------- categorias */

export async function listarCategorias() {
  return db()
    .select({
      id: categoria.id,
      nome: categoria.nome,
      slug: categoria.slug,
      paiId: categoria.paiId,
      ordem: categoria.ordem,
      ativo: categoria.ativo,
      noMenu: categoria.noMenu,
      descricao: categoria.descricao,
      seoTitulo: categoria.seoTitulo,
      seoDescricao: categoria.seoDescricao,
      imagemId: categoria.imagemId,
      produtos: sql<number>`(select count(*)::int from ${produtoCategoria} pc where pc.categoria_id = ${ID_CATEGORIA})`,
    })
    .from(categoria)
    .orderBy(asc(categoria.ordem), asc(categoria.nome));
}

export type CategoriaEntrada = { id?: string; nome: string; slug: string; paiId: string | null; ativo: boolean; noMenu: boolean; descricao: string; seoTitulo: string; seoDescricao: string };

export async function salvarCategoria(c: CategoriaEntrada, u: Quem, ctx: Contexto): Promise<{ ok: true; id: string } | { ok: false; erro: string }> {
  const nome = c.nome.trim().replace(/\s+/g, " ");
  if (nome.length < 2 || nome.length > 80) return { ok: false, erro: "Nome da categoria com 2 a 80 caracteres." };
  const slug = gerarSlug(c.slug || nome);
  if (!slug) return { ok: false, erro: "Endereço inválido." };
  if (c.id && c.paiId === c.id) return { ok: false, erro: "Uma categoria não pode ficar dentro dela mesma." };
  if (c.id && c.paiId) {
    // não pode virar filha de uma das suas descendentes
    const todas = await listarCategorias();
    let atual: string | null = c.paiId;
    while (atual) {
      if (atual === c.id) return { ok: false, erro: "Não dá para pôr a categoria dentro de uma subcategoria dela." };
      atual = todas.find((x) => x.id === atual)?.paiId ?? null;
    }
  }
  const dados = { nome, slug, paiId: c.paiId, ativo: c.ativo, noMenu: c.noMenu, descricao: c.descricao.trim() || null, seoTitulo: c.seoTitulo.trim() || null, seoDescricao: c.seoDescricao.trim() || null };
  try {
    let id = c.id ?? "";
    if (c.id) {
      const [antes] = await db().select().from(categoria).where(eq(categoria.id, c.id));
      if (!antes) return { ok: false, erro: "Categoria não encontrada." };
      await db().transaction(async (tx) => {
        await tx.update(categoria).set(dados).where(eq(categoria.id, c.id!));
        if (antes.slug !== slug) {
          // SEO: o endereço antigo passa a redirecionar (301) para o novo
          await tx.delete(slugAntigoCategoria).where(eq(slugAntigoCategoria.slug, slug));
          await tx.insert(slugAntigoCategoria).values({ slug: antes.slug, categoriaId: c.id! }).onConflictDoUpdate({ target: slugAntigoCategoria.slug, set: { categoriaId: c.id! } });
        }
      });
      await auditar(u, ctx, "categoria.alterada", `Alterou a categoria ${nome}${antes.slug !== slug ? ` (endereço /c/${antes.slug} → /c/${slug})` : ""}`, nome, { categoriaId: c.id });
    } else {
      const [{ ordem }] = await db().select({ ordem: sql<number>`coalesce(max(${categoria.ordem}), 0)::int + 1` }).from(categoria).where(c.paiId ? eq(categoria.paiId, c.paiId) : isNull(categoria.paiId));
      [{ id }] = await db().insert(categoria).values({ ...dados, ordem }).returning({ id: categoria.id });
      await db().delete(slugAntigoCategoria).where(eq(slugAntigoCategoria.slug, slug)); // o endereço volta a ser de uma categoria viva
      await auditar(u, ctx, "categoria.criada", `Criou a categoria ${nome}`, nome, { categoriaId: id });
    }
    return { ok: true, id };
  } catch (e) {
    if (campoDoConflito(e)) return { ok: false, erro: "Já existe uma categoria com esse endereço." };
    throw e;
  }
}

export async function excluirCategoria(id: string, u: Quem, ctx: Contexto): Promise<{ ok: true } | { ok: false; erro: string }> {
  const [c] = await db().select().from(categoria).where(eq(categoria.id, id));
  if (!c) return { ok: false, erro: "Categoria não encontrada." };
  const [{ filhas }] = await db().select({ filhas: count() }).from(categoria).where(eq(categoria.paiId, id));
  if (filhas) return { ok: false, erro: "Tire ou mova as subcategorias antes." };
  const [{ produtos }] = await db().select({ produtos: count() }).from(produtoCategoria).where(eq(produtoCategoria.categoriaId, id));
  if (produtos) return { ok: false, erro: `Há ${produtos} produto(s) nesta categoria. Mova-os antes.` };
  await db().delete(categoria).where(eq(categoria.id, id));
  if (c.imagemId) await apagarSoltas([c.imagemId]);
  await auditar(u, ctx, "categoria.excluida", `Excluiu a categoria ${c.nome}`, c.nome, { categoriaId: id });
  return { ok: true };
}

/** Sobe ou desce a categoria entre as irmãs (ordem do menu da loja). */
export async function moverCategoria(id: string, direcao: -1 | 1, u: Quem, ctx: Contexto) {
  const [c] = await db().select().from(categoria).where(eq(categoria.id, id));
  if (!c) return;
  const irmas = await db()
    .select()
    .from(categoria)
    .where(c.paiId ? eq(categoria.paiId, c.paiId) : isNull(categoria.paiId))
    .orderBy(asc(categoria.ordem), asc(categoria.nome));
  const i = irmas.findIndex((x) => x.id === id);
  const j = i + direcao;
  if (j < 0 || j >= irmas.length) return;
  [irmas[i], irmas[j]] = [irmas[j], irmas[i]];
  await db().transaction(async (tx) => {
    for (const [k, x] of irmas.entries()) await tx.update(categoria).set({ ordem: k + 1 }).where(eq(categoria.id, x.id));
  });
  await auditar(u, ctx, "categoria.ordem", `Mudou a ordem da categoria ${c.nome} no menu`, c.nome, { categoriaId: id });
}

/* ---------------------------------------------------------------- marcas */

export async function listarMarcas() {
  return db()
    .select({ id: marca.id, nome: marca.nome, slug: marca.slug, ativo: marca.ativo, produtos: sql<number>`(select count(*)::int from ${produto} p where p.marca_id = ${ID_MARCA})` })
    .from(marca)
    .orderBy(asc(marca.nome));
}

export async function salvarMarca(m: { id?: string; nome: string; ativo: boolean }, u: Quem, ctx: Contexto): Promise<{ ok: true; id: string } | { ok: false; erro: string }> {
  const nome = m.nome.trim().replace(/\s+/g, " ");
  if (nome.length < 2 || nome.length > 60) return { ok: false, erro: "Nome da marca com 2 a 60 caracteres." };
  try {
    if (m.id) {
      await db().update(marca).set({ nome, slug: gerarSlug(nome), ativo: m.ativo }).where(eq(marca.id, m.id));
      await auditar(u, ctx, "marca.alterada", `Alterou a marca ${nome}`, nome, { marcaId: m.id });
      return { ok: true, id: m.id };
    }
    const [{ id }] = await db().insert(marca).values({ nome, slug: gerarSlug(nome), ativo: m.ativo }).returning({ id: marca.id });
    await auditar(u, ctx, "marca.criada", `Criou a marca ${nome}`, nome, { marcaId: id });
    return { ok: true, id };
  } catch (e) {
    if (campoDoConflito(e)) return { ok: false, erro: "Já existe uma marca com esse nome." };
    throw e;
  }
}

export async function excluirMarca(id: string, u: Quem, ctx: Contexto): Promise<{ ok: true } | { ok: false; erro: string }> {
  const [m] = await db().select().from(marca).where(eq(marca.id, id));
  if (!m) return { ok: false, erro: "Marca não encontrada." };
  const [{ produtos }] = await db().select({ produtos: count() }).from(produto).where(eq(produto.marcaId, id));
  if (produtos) return { ok: false, erro: `Há ${produtos} produto(s) desta marca. Troque a marca deles antes.` };
  await db().delete(marca).where(eq(marca.id, id));
  await auditar(u, ctx, "marca.excluida", `Excluiu a marca ${m.nome}`, m.nome, { marcaId: id });
  return { ok: true };
}

/** Para o filtro e o formulário. */
export async function opcoesCatalogo() {
  const [cats, marcas] = await Promise.all([listarCategorias(), listarMarcas()]);
  return { categorias: cats, marcas };
}


/** Quantos produtos usam cada selo e cada tag (aba "Etiquetas e tags"). */
export async function contagemSelosETags() {
  const contar = (coluna: typeof produto.selos | typeof produto.tags) =>
    db()
      .select({ nome: sql<string>`x.valor`, produtos: sql<number>`count(*)::int` })
      .from(sql`${produto} cross join lateral jsonb_array_elements_text(${coluna}) as x(valor)`)
      .groupBy(sql`x.valor`)
      .orderBy(sql`count(*) desc`, sql`x.valor`);
  const [selos, tags] = await Promise.all([contar(produto.selos), contar(produto.tags)]);
  return { selos, tags };
}
