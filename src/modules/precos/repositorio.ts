/*
 * Preços no banco: configuração da loja (parcelas e desconto à vista), regras de parcelamento,
 * promoções com início e fim e reajuste em massa. Tudo que muda preço vai para a auditoria
 * (CLAUDE.md: preço é ação sensível), com um registro por produto para o histórico dele.
 */
import "server-only";
import { and, asc, desc, eq, gt, inArray, isNull, lt, lte, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { banco, schema } from "@/db";
import { registrar, registrarVarios } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { CONFIG_PADRAO, LIMITE_GLOBAL_PARCELAS, regraDoProduto, type ConfigPrecos, type RegraParcelamento } from "./parcelamento";
import {
  conferirDesconto,
  periodoDeDatas,
  precoVigente,
  REAJUSTE_MAXIMO_PCT,
  situacaoPromocao,
  situacaoReajuste,
  statusPromocao,
  type Desconto,
  type PromocaoAtiva,
  type Reajuste,
  type SituacaoItem,
} from "./promocao";

const { configuracao, regraParcelamento, promocao, promocaoItem, produto, marca, categoria, produtoCategoria } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

type Quem = Pick<UsuarioSessao, "id" | "nome">;
const auditar = (u: Quem, ctx: Contexto, acao: string, descricao: string, alvo: string, detalhe: Record<string, unknown> = {}) =>
  registrar({ categoria: "acao", acao, descricao, usuario: u, alvo, detalhe, ip: ctx.ip });

const reais = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });

/* ---------------------------------------------------------------- configuração */

/** 13x a 21x só depois de a Rede confirmar no PV da ShopBike: quem liga é a NX, no ambiente do servidor. */
export function redeAcimaDe12x() {
  return process.env.REDE_PARCELAS_ACIMA_12X === "sim";
}

export const ConfigEntrada = z.object({
  limiteParcelas: z.number().int().min(1, "Parcelas de 1 a 21.").max(LIMITE_GLOBAL_PARCELAS, "Parcelas de 1 a 21."),
  parcelaMinimaCentavos: z.number().int().min(0, "Parcela mínima não pode ser negativa.").max(10_000_000),
  descontoPix: z.number().int("Use um percentual inteiro.").min(0).max(30, "Desconto à vista até 30%."),
  descontoCartao1x: z.number().int("Use um percentual inteiro.").min(0).max(30, "Desconto à vista até 30%."),
});

export async function obterConfig(): Promise<ConfigPrecos> {
  const [c] = await db().select().from(configuracao).where(eq(configuracao.chave, "precos")).limit(1);
  const lido = ConfigEntrada.safeParse({ ...CONFIG_PADRAO, ...((c?.valor as object) ?? {}) });
  return lido.success ? lido.data : CONFIG_PADRAO;
}

export async function salvarConfig(bruto: unknown, u: Quem, ctx: Contexto): Promise<{ ok: true } | { ok: false; erro: string }> {
  const lido = ConfigEntrada.safeParse(bruto);
  if (!lido.success) return { ok: false, erro: lido.error.issues[0]?.message ?? "Dados inválidos." };
  const antes = await obterConfig();
  const novo = lido.data;
  await db()
    .insert(configuracao)
    .values({ chave: "precos", valor: novo, atualizadoPor: u.nome })
    .onConflictDoUpdate({ target: configuracao.chave, set: { valor: novo, atualizadoEm: new Date(), atualizadoPor: u.nome } });
  const m: string[] = [];
  if (antes.limiteParcelas !== novo.limiteParcelas) m.push(`parcelas ${antes.limiteParcelas}x → ${novo.limiteParcelas}x`);
  if (antes.parcelaMinimaCentavos !== novo.parcelaMinimaCentavos) m.push(`parcela mínima ${reais(antes.parcelaMinimaCentavos)} → ${reais(novo.parcelaMinimaCentavos)}`);
  if (antes.descontoPix !== novo.descontoPix) m.push(`desconto no Pix ${antes.descontoPix}% → ${novo.descontoPix}%`);
  if (antes.descontoCartao1x !== novo.descontoCartao1x) m.push(`desconto no cartão 1x ${antes.descontoCartao1x}% → ${novo.descontoCartao1x}%`);
  if (m.length) await auditar(u, ctx, "precos.configuracao", `Alterou as regras de preço da loja: ${m.join("; ")}`, "Preços e parcelamento");
  return { ok: true };
}

/* ---------------------------------------------------------------- regras de parcelamento */

export async function listarRegras() {
  const linhas = await db()
    .select({
      id: regraParcelamento.id,
      tipo: regraParcelamento.tipo,
      categoriaId: regraParcelamento.categoriaId,
      marcaId: regraParcelamento.marcaId,
      maxParcelas: regraParcelamento.maxParcelas,
      parcelaMinimaCentavos: regraParcelamento.parcelaMinimaCentavos,
      ativo: regraParcelamento.ativo,
      alvo: sql<string>`coalesce(${categoria.nome}, ${marca.nome}, '')`,
    })
    .from(regraParcelamento)
    .leftJoin(categoria, eq(categoria.id, regraParcelamento.categoriaId))
    .leftJoin(marca, eq(marca.id, regraParcelamento.marcaId))
    .orderBy(asc(regraParcelamento.tipo), asc(sql`coalesce(${categoria.nome}, ${marca.nome})`));
  return linhas.map((r) => ({ ...r, tipo: r.tipo as "categoria" | "marca", alvoId: (r.categoriaId ?? r.marcaId)! }));
}

export type RegraLista = Awaited<ReturnType<typeof listarRegras>>[number];

export const paraRegra = (r: RegraLista): RegraParcelamento => ({ id: r.id, tipo: r.tipo, alvoId: r.alvoId, maxParcelas: r.maxParcelas, parcelaMinimaCentavos: r.parcelaMinimaCentavos, ativo: r.ativo });

export const RegraEntrada = z.object({
  id: z.string().uuid().optional(),
  tipo: z.enum(["categoria", "marca"]),
  alvoId: z.string().uuid("Escolha a categoria ou a marca."),
  maxParcelas: z.number().int().min(1, "Parcelas de 1 a 21.").max(LIMITE_GLOBAL_PARCELAS, "Parcelas de 1 a 21."),
  parcelaMinimaCentavos: z.number().int().min(0).max(10_000_000).nullable(),
  ativo: z.boolean(),
});

export async function salvarRegra(bruto: unknown, u: Quem, ctx: Contexto): Promise<{ ok: true; id: string } | { ok: false; erro: string }> {
  const lido = RegraEntrada.safeParse(bruto);
  if (!lido.success) return { ok: false, erro: lido.error.issues[0]?.message ?? "Dados inválidos." };
  const r = lido.data;
  const alvo = r.tipo === "categoria" ? { categoriaId: r.alvoId, marcaId: null } : { categoriaId: null, marcaId: r.alvoId };
  const nomeAlvo =
    r.tipo === "categoria"
      ? (await db().select({ n: categoria.nome }).from(categoria).where(eq(categoria.id, r.alvoId)))[0]?.n
      : (await db().select({ n: marca.nome }).from(marca).where(eq(marca.id, r.alvoId)))[0]?.n;
  if (!nomeAlvo) return { ok: false, erro: r.tipo === "categoria" ? "Categoria não encontrada." : "Marca não encontrada." };
  const dados = { tipo: r.tipo, ...alvo, maxParcelas: r.maxParcelas, parcelaMinimaCentavos: r.parcelaMinimaCentavos, ativo: r.ativo };
  const texto = `${r.tipo === "categoria" ? "categoria" : "marca"} ${nomeAlvo}: até ${r.maxParcelas}x${r.parcelaMinimaCentavos !== null ? `, parcela mínima ${reais(r.parcelaMinimaCentavos)}` : ""}${r.ativo ? "" : " (desligada)"}`;
  try {
    let id = r.id ?? "";
    if (r.id) {
      const feito = await db().update(regraParcelamento).set(dados).where(eq(regraParcelamento.id, r.id)).returning({ id: regraParcelamento.id });
      if (!feito.length) return { ok: false, erro: "Regra não encontrada." };
      await auditar(u, ctx, "precos.regra", `Alterou a regra de parcelamento da ${texto}`, nomeAlvo);
    } else {
      [{ id }] = await db().insert(regraParcelamento).values(dados).returning({ id: regraParcelamento.id });
      await auditar(u, ctx, "precos.regra", `Criou regra de parcelamento para a ${texto}`, nomeAlvo);
    }
    return { ok: true, id };
  } catch (e) {
    const c = e as { code?: string; cause?: { code?: string } };
    if ((c.code ?? c.cause?.code) === "23505") return { ok: false, erro: `Já existe uma regra para essa ${r.tipo}. Edite a que existe.` };
    throw e;
  }
}

export async function excluirRegra(id: string, u: Quem, ctx: Contexto) {
  const [r] = (await listarRegras()).filter((x) => x.id === id);
  if (!r) return { ok: false as const, erro: "Regra não encontrada." };
  await db().delete(regraParcelamento).where(eq(regraParcelamento.id, id));
  await auditar(u, ctx, "precos.regra", `Excluiu a regra de parcelamento da ${r.tipo} ${r.alvo} (era até ${r.maxParcelas}x)`, r.alvo);
  return { ok: true as const };
}

/** Categorias do produto para a regra: a principal e as de cima dela, até a raiz. */
async function caminhoDaPrincipal(produtoId: string) {
  const [principal] = await db()
    .select({ id: produtoCategoria.categoriaId })
    .from(produtoCategoria)
    .where(eq(produtoCategoria.produtoId, produtoId))
    .orderBy(desc(produtoCategoria.principal))
    .limit(1);
  if (!principal) return [];
  const todas = await db().select({ id: categoria.id, paiId: categoria.paiId }).from(categoria);
  const caminho: string[] = [];
  let atual: string | null = principal.id;
  while (atual && !caminho.includes(atual)) {
    caminho.push(atual);
    atual = todas.find((c) => c.id === atual)?.paiId ?? null;
  }
  return caminho;
}

/** Regra que vale para o produto, com o nome de onde veio (para o editor mostrar). */
export async function regraParaProduto(produtoId: string, limiteNoCadastro: number | null, marcaId: string | null) {
  const [cfg, regras, categorias] = await Promise.all([obterConfig(), listarRegras(), caminhoDaPrincipal(produtoId)]);
  const r = regraDoProduto({ limiteParcelas: limiteNoCadastro, marcaId, categorias }, regras.map(paraRegra), cfg, redeAcimaDe12x());
  const daRegra = regras.find((x) => x.id === r.origem.regraId);
  return { ...r, origemNome: daRegra ? `${daRegra.tipo === "marca" ? "Marca" : "Categoria"} ${daRegra.alvo}` : r.origem.tipo === "produto" ? "Limite deste produto" : "Regra geral da loja" };
}

/* ---------------------------------------------------------------- promoções */

/** Promoção valendo agora em cada produto (a mais recente, se houver mais de uma). */
export async function promocoesValendo(produtoIds: string[], agora = new Date()) {
  const r = new Map<string, PromocaoAtiva & { promocaoId: string; nome: string }>();
  if (!produtoIds.length) return r;
  const linhas = await db()
    .select({ produtoId: promocaoItem.produtoId, preco: promocaoItem.precoPromocionalCentavos, inicio: promocao.inicio, fim: promocao.fim, promocaoId: promocao.id, nome: promocao.nome })
    .from(promocaoItem)
    .innerJoin(promocao, eq(promocao.id, promocaoItem.promocaoId))
    .where(and(inArray(promocaoItem.produtoId, produtoIds), isNull(promocaoItem.removidoEm), isNull(promocao.canceladaEm), lte(promocao.inicio, agora), gt(promocao.fim, agora)))
    .orderBy(desc(promocao.criadoEm));
  for (const l of linhas) if (!r.has(l.produtoId)) r.set(l.produtoId, { precoPromocionalCentavos: l.preco, inicio: l.inicio, fim: l.fim, cancelada: false, promocaoId: l.promocaoId, nome: l.nome });
  return r;
}

export async function contarEmPromocao(agora = new Date()) {
  const [{ n }] = await db()
    .select({ n: sql<number>`count(distinct ${promocaoItem.produtoId})::int` })
    .from(promocaoItem)
    .innerJoin(promocao, eq(promocao.id, promocaoItem.promocaoId))
    .innerJoin(produto, eq(produto.id, promocaoItem.produtoId))
    .where(and(isNull(promocaoItem.removidoEm), isNull(promocao.canceladaEm), lte(promocao.inicio, agora), gt(promocao.fim, agora), lt(promocaoItem.precoPromocionalCentavos, produto.precoCentavos)));
  return n;
}

export async function listarPromocoes(agora = new Date()) {
  const linhas = await db()
    .select({
      id: promocao.id,
      nome: promocao.nome,
      tipo: promocao.tipo,
      valor: promocao.valor,
      inicio: promocao.inicio,
      fim: promocao.fim,
      filtro: promocao.filtro,
      canceladaEm: promocao.canceladaEm,
      criadoPorNome: promocao.criadoPorNome,
      criadoEm: promocao.criadoEm,
      produtos: sql<number>`(select count(*)::int from ${promocaoItem} pi where pi.promocao_id = ${sql.raw('"promocao"."id"')} and pi.removido_em is null)`,
    })
    .from(promocao)
    .orderBy(desc(promocao.criadoEm))
    .limit(200);
  return linhas.map((p) => ({ ...p, status: statusPromocao(p, agora) }));
}

/**
 * Vendas durante cada promoção (Marketing → Promoções): itens dos produtos da promoção em pedidos vendidos
 * (pagos em diante, não cancelados) feitos entre o início e o fim (ou o encerramento antecipado).
 * Valor dos itens já com o desconto rateado, em centavos.
 */
export async function vendasDasPromocoes(ids: string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rs = await db()
    .select({
      id: promocao.id,
      total: sql<string>`coalesce((
        select sum(i.qtd * i.preco_unitario_centavos - i.desconto_centavos)
        from pedido_item i join pedido p on p.id = i.pedido_id
        where i.produto_id in (select pi.produto_id from promocao_item pi where pi.promocao_id = "promocao"."id" and pi.removido_em is null)
          and p.status in ('pago', 'em_separacao', 'faturado', 'autorizado', 'enviado', 'entregue')
          and p.criado_em >= "promocao"."inicio" and p.criado_em < least("promocao"."fim", coalesce("promocao"."cancelada_em", "promocao"."fim"))
      ), 0)`,
    })
    .from(promocao)
    .where(inArray(promocao.id, ids));
  return new Map(rs.map((r) => [r.id, Number(r.total)]));
}

export async function cancelarPromocao(id: string, u: Quem, ctx: Contexto) {
  const [p] = await db().select().from(promocao).where(eq(promocao.id, id)).limit(1);
  if (!p) return { ok: false as const, erro: "Promoção não encontrada." };
  const st = statusPromocao(p, new Date());
  if (st === "cancelada" || st === "encerrada") return { ok: false as const, erro: "Essa promoção já terminou." };
  await db().update(promocao).set({ canceladaEm: new Date(), canceladaPor: u.nome }).where(eq(promocao.id, id));
  const itens = await db().select({ produtoId: promocaoItem.produtoId, nome: produto.nome }).from(promocaoItem).innerJoin(produto, eq(produto.id, promocaoItem.produtoId)).where(and(eq(promocaoItem.promocaoId, id), isNull(promocaoItem.removidoEm)));
  await auditar(u, ctx, "precos.promocao", `${st === "ativa" ? "Encerrou" : "Cancelou"} a promoção ${p.nome} (${itens.length} produtos voltam ao preço normal)`, p.nome, { promocaoId: id });
  await registrarVarios(itens.map((i) => ({ categoria: "acao" as const, acao: "produto.preco", descricao: `Saiu da promoção ${p.nome} (${st === "ativa" ? "encerrada" : "cancelada"})`, usuario: u, alvo: i.nome, detalhe: { produtoId: i.produtoId, promocaoId: id }, ip: ctx.ip })));
  return { ok: true as const };
}

/* ---------------------------------------------------------------- alteração em massa (promoção e reajuste) */

export const FiltroMassa = z.discriminatedUnion("modo", [
  z.object({ modo: z.literal("produtos"), ids: z.array(z.string().uuid()).max(5_000) }),
  z.object({ modo: z.literal("marca"), id: z.string().uuid("Escolha a marca.") }),
  z.object({ modo: z.literal("categoria"), id: z.string().uuid("Escolha a categoria.") }),
  z.object({ modo: z.literal("tag"), tag: z.string().trim().min(1, "Escolha a tag.").max(60) }),
]);
export type FiltroMassa = z.infer<typeof FiltroMassa>;

const DescontoEntrada = z.object({ tipo: z.enum(["percentual", "valor"]), valor: z.number().int("Use um número inteiro.") });

export const PreviaEntrada = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("promocao"), filtro: FiltroMassa, incluirSeminovas: z.boolean(), desconto: DescontoEntrada }),
  z.object({ acao: z.literal("reajuste"), filtro: FiltroMassa, incluirSeminovas: z.boolean(), reajuste: DescontoEntrada.extend({ direcao: z.enum(["aumentar", "reduzir"]) }) }),
]);
export type PreviaEntrada = z.infer<typeof PreviaEntrada>;

export type ItemPrevia = {
  id: string;
  nome: string;
  codigo: string;
  marca: string | null;
  precoBase: number;
  precoHoje: number;
  promocaoAtual: string | null;
  novo: number | null;
  situacao: SituacaoItem;
};

/** Produtos do filtro. Categoria inclui as subcategorias. */
async function produtosDoFiltro(f: FiltroMassa, incluirSeminovas: boolean) {
  const conds: SQL[] = [];
  if (f.modo === "produtos") {
    if (!f.ids.length) return [];
    conds.push(inArray(produto.id, f.ids));
  } else {
    if (f.modo === "marca") conds.push(eq(produto.marcaId, f.id));
    if (f.modo === "tag") conds.push(sql`${produto.tags} @> ${JSON.stringify([f.tag])}::jsonb`);
    if (f.modo === "categoria")
      conds.push(
        sql`exists (select 1 from ${produtoCategoria} pc where pc.produto_id = ${sql.raw('"produto"."id"')} and pc.categoria_id in (
          with recursive arvore(id) as (select ${f.id}::uuid union all select c.id from ${categoria} c join arvore a on c.pai_id = a.id) select id from arvore))`,
      );
    // escolhendo um a um, a seminova entra; por filtro, só se marcar
    if (!incluirSeminovas) conds.push(isNull(produto.seminova));
  }
  return db()
    .select({ id: produto.id, nome: produto.nome, codigo: produto.codigo, codigoErp: produto.codigoErp, precoCentavos: produto.precoCentavos, precoDeCentavos: produto.precoDeCentavos, marca: marca.nome })
    .from(produto)
    .leftJoin(marca, eq(marca.id, produto.marcaId))
    .where(and(...conds))
    .orderBy(asc(produto.nome))
    .limit(10_000);
}

export async function calcularPrevia(e: PreviaEntrada): Promise<{ itens: ItemPrevia[]; seminovasFora: number }> {
  const lista = await produtosDoFiltro(e.filtro, e.incluirSeminovas);
  const promos = await promocoesValendo(lista.map((p) => p.id));
  const agora = new Date();
  const itens = lista.map((p) => {
    const promo = promos.get(p.id) ?? null;
    const hoje = precoVigente(p, promo, agora);
    const r =
      e.acao === "promocao"
        ? situacaoPromocao(p.precoCentavos, hoje.precoCentavos, hoje.emPromocao, e.desconto)
        : situacaoReajuste(p.precoCentavos, Boolean(p.codigoErp), e.reajuste as Reajuste);
    return { id: p.id, nome: p.nome, codigo: p.codigo, marca: p.marca, precoBase: p.precoCentavos, precoHoje: hoje.precoCentavos, promocaoAtual: hoje.emPromocao ? (promo?.nome ?? null) : null, ...r };
  });
  let seminovasFora = 0;
  if (e.filtro.modo !== "produtos" && !e.incluirSeminovas) seminovasFora = (await produtosDoFiltro(e.filtro, true)).length - lista.length;
  return { itens, seminovasFora };
}

export const PromocaoEntrada = z.object({
  nome: z.string().trim().min(3, "Dê um nome à promoção (ex.: Black Friday).").max(80),
  filtro: FiltroMassa,
  filtroTexto: z.string().max(200),
  incluirSeminovas: z.boolean(),
  desconto: DescontoEntrada,
  inicio: z.string(),
  fim: z.string(),
  excluidos: z.array(z.string().uuid()).max(10_000),
});

export async function aplicarPromocao(bruto: unknown, u: Quem, ctx: Contexto): Promise<{ ok: true; id: string; produtos: number } | { ok: false; erro: string }> {
  const lido = PromocaoEntrada.safeParse(bruto);
  if (!lido.success) return { ok: false, erro: lido.error.issues[0]?.message ?? "Dados inválidos." };
  const e = lido.data;
  const errDesc = conferirDesconto(e.desconto as Desconto);
  if (errDesc) return { ok: false, erro: errDesc };
  const periodo = periodoDeDatas(e.inicio, e.fim);
  if (!periodo) return { ok: false, erro: "Confira as datas: o fim não pode ser antes do início." };
  if (periodo.fim <= new Date()) return { ok: false, erro: "Essa promoção já teria terminado. Confira a data do fim." };

  const { itens } = await calcularPrevia({ acao: "promocao", filtro: e.filtro, incluirSeminovas: e.incluirSeminovas, desconto: e.desconto });
  const entram = itens.filter((i) => i.situacao === "ok" && !e.excluidos.includes(i.id));
  if (!entram.length) return { ok: false, erro: "Nenhum produto entra nesta promoção." };

  const descTxt = e.desconto.tipo === "percentual" ? `−${e.desconto.valor}%` : `−${reais(e.desconto.valor)}`;
  const id = await db().transaction(async (tx) => {
    const [p] = await tx
      .insert(promocao)
      .values({ nome: e.nome, tipo: e.desconto.tipo, valor: e.desconto.valor, inicio: periodo.inicio, fim: periodo.fim, filtro: e.filtroTexto, criadoPor: u.id, criadoPorNome: u.nome })
      .returning({ id: promocao.id });
    // promoção do mesmo produto com período que cruza este é substituída por esta
    const ids = entram.map((i) => i.id);
    for (let i = 0; i < ids.length; i += 1000) {
      const lote = ids.slice(i, i + 1000);
      await tx
        .update(promocaoItem)
        .set({ removidoEm: new Date() })
        .where(
          and(
            inArray(promocaoItem.produtoId, lote),
            isNull(promocaoItem.removidoEm),
            sql`${promocaoItem.promocaoId} in (select id from ${promocao} where cancelada_em is null and fim > ${periodo.inicio.toISOString()}::timestamptz and inicio < ${periodo.fim.toISOString()}::timestamptz and id <> ${p.id})`,
          ),
        );
      await tx.insert(promocaoItem).values(entram.slice(i, i + 1000).map((x) => ({ promocaoId: p.id, produtoId: x.id, precoBaseCentavos: x.precoBase, precoPromocionalCentavos: x.novo! })));
    }
    return p.id;
  });

  const periodoTxt = `${dataBR(periodo.inicio)} a ${dataBR(new Date(periodo.fim.getTime() - 1))}`;
  await auditar(u, ctx, "precos.promocao", `Criou a promoção ${e.nome}: ${descTxt} em ${entram.length} produto(s) (${e.filtroTexto}), ${periodoTxt}`, e.nome, { promocaoId: id });
  await registrarVarios(
    entram.map((x) => ({
      categoria: "acao" as const,
      acao: "produto.preco",
      descricao: `Entrou na promoção ${e.nome}: ${reais(x.precoBase)} → ${reais(x.novo!)} (${periodoTxt})`,
      usuario: u,
      alvo: x.nome,
      detalhe: { produtoId: x.id, promocaoId: id },
      ip: ctx.ip,
    })),
  );
  return { ok: true, id, produtos: entram.length };
}

export const ReajusteEntrada = z.object({
  filtro: FiltroMassa,
  filtroTexto: z.string().max(200),
  incluirSeminovas: z.boolean(),
  reajuste: DescontoEntrada.extend({ direcao: z.enum(["aumentar", "reduzir"]) }),
  excluidos: z.array(z.string().uuid()).max(10_000),
});

/** Reajuste permanente do preço base. Produto ligado à Bruning fica de fora (o preço vem de lá). */
export async function aplicarReajuste(bruto: unknown, u: Quem, ctx: Contexto): Promise<{ ok: true; produtos: number } | { ok: false; erro: string }> {
  const lido = ReajusteEntrada.safeParse(bruto);
  if (!lido.success) return { ok: false, erro: lido.error.issues[0]?.message ?? "Dados inválidos." };
  const e = lido.data;
  const err = conferirDesconto(e.reajuste, REAJUSTE_MAXIMO_PCT);
  if (err) return { ok: false, erro: err };
  const { itens } = await calcularPrevia({ acao: "reajuste", filtro: e.filtro, incluirSeminovas: e.incluirSeminovas, reajuste: e.reajuste });
  const entram = itens.filter((i) => i.situacao === "ok" && !e.excluidos.includes(i.id));
  if (!entram.length) return { ok: false, erro: "Nenhum produto entra neste reajuste." };

  await db().transaction(async (tx) => {
    for (const x of entram)
      // o "de" manual que ficaria menor ou igual ao novo preço deixa de valer
      await tx
        .update(produto)
        .set({ precoCentavos: x.novo!, precoDeCentavos: sql`case when ${produto.precoDeCentavos} > ${x.novo!} then ${produto.precoDeCentavos} else null end`, atualizadoEm: new Date() })
        .where(and(eq(produto.id, x.id), isNull(produto.codigoErp)));
  });
  const txt = `${e.reajuste.direcao === "aumentar" ? "+" : "−"}${e.reajuste.tipo === "percentual" ? `${e.reajuste.valor}%` : reais(e.reajuste.valor)}`;
  await auditar(u, ctx, "precos.reajuste", `Reajustou o preço de ${entram.length} produto(s) em ${txt} (${e.filtroTexto})`, "Reajuste em massa");
  await registrarVarios(
    entram.map((x) => ({ categoria: "acao" as const, acao: "produto.preco", descricao: `Reajuste em massa (${txt}): preço ${reais(x.precoBase)} → ${reais(x.novo!)}`, usuario: u, alvo: x.nome, detalhe: { produtoId: x.id }, ip: ctx.ip })),
  );
  return { ok: true, produtos: entram.length };
}

/** Busca de produtos para escolher um a um. */
export async function buscarProdutos(q: string) {
  const t = `%${q.trim().replace(/[%_\\]/g, (c) => "\\" + c)}%`;
  if (q.trim().length < 2) return [];
  return db()
    .select({ id: produto.id, nome: produto.nome, codigo: produto.codigo, precoCentavos: produto.precoCentavos, marca: marca.nome })
    .from(produto)
    .leftJoin(marca, eq(marca.id, produto.marcaId))
    .where(sql`(${produto.nome} ilike ${t} or ${produto.codigo} ilike ${t} or ${marca.nome} ilike ${t} or exists (select 1 from ${schema.variacao} v where v.produto_id = ${sql.raw('"produto"."id"')} and v.sku ilike ${t}))`)
    .orderBy(asc(produto.nome))
    .limit(8);
}
