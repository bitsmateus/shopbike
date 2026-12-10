/*
 * Link de pagamento do vendedor no banco (Passo 25, ESPECIFICACAO §5.15).
 *
 * Gerar: o vendedor monta "Só o valor" ou "Produtos do catálogo". No modo produtos o preço fica o do
 * momento, o desconto respeita o limite do perfil e o estoque é reservado na hora (reservado += qtd),
 * numa transação que trava as variações. Cancelar ou vencer sem uso devolve a reserva.
 *
 * Pagar: o cliente abre /pagar/<token>, confirma os dados e o pedido nasce do link (uso único), com
 * o mesmo antifraude do site. A reserva do link passa a ser a reserva do pedido (não reserva de novo);
 * daí em diante vale o ciclo do pedido: pagar baixa, cancelar ou expirar devolve (CLAUDE.md).
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { banco, schema } from "@/db";
import type { ContatoPedido, EnderecoPedido } from "@/db/schema";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { PERFIL_ADMIN } from "@/modules/auth/permissoes";
import { analisar, carregarRegras, gravarAnalise, registrarVinculos } from "@/modules/antifraude/repositorio";
import { variacoesParaPedido } from "@/modules/loja/repositorio";
import { MAX_QTD_ITEM, ratear, soDigitos, tipoDocumento, type FormaPagamento, type StatusPedido } from "@/modules/pedidos/regras";
import { cancelarPedido, MENSAGEM_BLOQUEIO, type ContextoPedido } from "@/modules/pedidos/repositorio";
import { limiteDaLoja } from "@/modules/precos/parcelamento";
import { obterConfig, redeAcimaDe12x } from "@/modules/precos/repositorio";
import {
  conferirDesconto,
  ENTREGAS_LINK,
  horasDaValidade,
  juntarItens,
  MODOS_LINK,
  parcelasDoLink,
  statusDoLink,
  totaisDoLink,
  VALIDADES,
  VALOR_MAXIMO_CENTAVOS,
  VALOR_MINIMO_CENTAVOS,
  valoresDoLink,
  type StatusLink,
} from "./regras";

const { linkPagamento, linkPagamentoItem, pedido, pedidoItem, pedidoHistorico, cliente, variacao, produto, perfil } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}
type Banco = ReturnType<typeof db>;
type Tx = Parameters<Parameters<Banco["transaction"]>[0]>[0];
export type Quem = Pick<UsuarioSessao, "id" | "nome" | "perfil" | "permissoes">;
type Resultado<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

const novoToken = () => randomBytes(24).toString("base64url");
const tokenValido = (t: string) => /^[A-Za-z0-9_-]{32}$/.test(t);
const reaisTxt = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/** quem tem "Ver só as próprias vendas" só vê e mexe nos links que gerou */
const soOsMeus = (u: Pick<Quem, "perfil" | "permissoes">) => u.perfil !== PERFIL_ADMIN && u.permissoes.includes("vendas.proprias");

/* ================================================================ busca de produtos (painel) */

export type ProdutoParaLink = {
  produtoId: string;
  nome: string;
  imagem: string | null;
  variacoes: { variacaoId: string; sku: string; texto: string; precoCentavos: number; precoDeCentavos: number | null; disponivel: number }[];
};

/** Produtos à venda na loja (ativos), pelo nome, código ou SKU. Preço e promoção do momento. */
export async function buscarProdutos(q: string): Promise<ProdutoParaLink[]> {
  const termo = q.trim().slice(0, 60);
  if (termo.length < 2) return [];
  const like = `%${termo.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const achados = await db()
    .selectDistinct({ id: produto.id, nome: produto.nome })
    .from(produto)
    .leftJoin(variacao, eq(variacao.produtoId, produto.id))
    .where(and(eq(produto.status, "ativo"), or(ilike(produto.nome, like), ilike(produto.codigo, like), ilike(variacao.sku, like))))
    .orderBy(asc(produto.nome))
    .limit(8);
  if (!achados.length) return [];
  const vids = await db()
    .select({ id: variacao.id })
    .from(variacao)
    .where(and(inArray(variacao.produtoId, achados.map((a) => a.id)), eq(variacao.ativo, true)));
  const vs = await variacoesParaPedido(vids.map((v) => v.id));
  return achados.flatMap((a) => {
    const minhas = vs.filter((v) => v.produtoId === a.id && v.precoCentavos > 0);
    if (!minhas.length) return [];
    return [
      {
        produtoId: a.id,
        nome: minhas[0].nome,
        imagem: minhas[0].imagem,
        variacoes: minhas.map((v) => ({ variacaoId: v.variacaoId, sku: v.sku, texto: v.variacaoTexto || "Único", precoCentavos: v.precoCentavos, precoDeCentavos: v.precoDeCentavos, disponivel: v.disponivel })),
      },
    ];
  });
}

/* ================================================================ gerar */

export const LinkEntrada = z
  .object({
    modo: z.enum(MODOS_LINK),
    valorCentavos: z.number().int().min(0).max(VALOR_MAXIMO_CENTAVOS, "Valor alto demais."),
    descricao: z.string().trim().max(120, "Descrição com até 120 letras."),
    itens: z.array(z.object({ variacaoId: z.string().uuid(), qtd: z.number().int().min(1).max(MAX_QTD_ITEM) })).max(30, "Até 30 itens por link.").default([]),
    descontoBp: z.number().int().min(0).max(10_000),
    clienteNome: z.string().trim().min(2, "Informe o nome do cliente.").max(100),
    clienteWhatsapp: z
      .string()
      .transform((s) => soDigitos(s))
      .refine((d) => d === "" || d.length === 10 || d.length === 11, "WhatsApp com DDD, ou deixe em branco."),
    entrega: z.enum(ENTREGAS_LINK),
    freteCentavos: z.number().int().min(0).max(10_000_00, "Frete alto demais."),
    descontoPix: z.boolean(),
    parcelasMax: z.number().int().min(1).max(21),
    validade: z.enum(VALIDADES.map((v) => v.chave) as [string, ...string[]]),
  })
  .superRefine((e, ctx) => {
    if (e.modo === "valor" && e.valorCentavos < VALOR_MINIMO_CENTAVOS) ctx.addIssue({ code: "custom", message: "Informe o valor a cobrar (a partir de R$ 1,00)." });
    if (e.modo === "produtos" && !e.itens.length) ctx.addIssue({ code: "custom", message: "Adicione um produto." });
  });

/** Limite de desconto do perfil (%), ou null = sem limite. */
export async function limiteDescontoDe(nomePerfil: string): Promise<number | null> {
  if (nomePerfil === PERFIL_ADMIN) return null;
  const [p] = await db().select({ max: perfil.descontoMax }).from(perfil).where(eq(perfil.nome, nomePerfil)).limit(1);
  return p?.max ?? 0;
}

/** Parcelas que o painel oferece: até o limite da loja (12x enquanto a Rede não confirmar). */
export async function limiteParcelasLoja() {
  return limiteDaLoja(await obterConfig(), redeAcimaDe12x());
}

export async function gerarLink(bruto: unknown, u: Quem, ctx: Contexto): Promise<Resultado<{ id: string; token: string }>> {
  const p = LinkEntrada.safeParse(bruto);
  if (!p.success) return { ok: false, erro: p.error.issues[0]?.message ?? "Dados inválidos." };
  const e = p.data;
  const descontoBp = e.modo === "valor" ? 0 : e.descontoBp;
  const erroDesconto = conferirDesconto(descontoBp, await limiteDescontoDe(u.perfil));
  if (erroDesconto) return { ok: false, erro: erroDesconto };
  const parcelasMax = Math.min(e.parcelasMax, await limiteParcelasLoja());
  const validoAte = new Date(Date.now() + horasDaValidade(e.validade as (typeof VALIDADES)[number]["chave"]) * 3_600_000);
  const itensPedidos = juntarItens(e.itens);
  const vs = e.modo === "produtos" ? await variacoesParaPedido(itensPedidos.map((i) => i.variacaoId)) : [];
  const porId = new Map(vs.map((v) => [v.variacaoId, v]));
  if (e.modo === "produtos") {
    const fora = itensPedidos.find((i) => !porId.has(i.variacaoId) || porId.get(i.variacaoId)!.precoCentavos <= 0);
    if (fora) return { ok: false, erro: "Um produto saiu da loja ou está sem preço. Busque de novo." };
    if (itensPedidos.some((i) => i.qtd > MAX_QTD_ITEM)) return { ok: false, erro: `Até ${MAX_QTD_ITEM} unidades por item.` };
  }
  const itens = itensPedidos.map((i) => ({ ...i, v: porId.get(i.variacaoId)! }));
  const valores = valoresDoLink({ modo: e.modo, valorCentavos: e.valorCentavos, itens: itens.map((i) => ({ precoCentavos: i.v?.precoCentavos ?? 0, qtd: i.qtd })), descontoBp });
  if (valores.subtotal - valores.desconto <= 0) return { ok: false, erro: "O total do link precisa ser maior que zero." };
  const frete = e.entrega === "envio" ? e.freteCentavos : 0;

  const r = await db().transaction(async (tx): Promise<Resultado<{ id: string; token: string }>> => {
    if (itens.length) {
      // mesma ordem de trava do pedido: dois links (ou um link e um pedido) não se travam
      const travadas = await tx
        .select({ id: variacao.id, estoque: variacao.estoque, reservado: variacao.reservado })
        .from(variacao)
        .where(inArray(variacao.id, itens.map((i) => i.variacaoId)))
        .orderBy(asc(variacao.id))
        .for("update");
      const disp = new Map(travadas.map((v) => [v.id, v.estoque - v.reservado]));
      for (const i of itens) {
        const d = disp.get(i.variacaoId) ?? 0;
        if (d < i.qtd) return { ok: false, erro: d <= 0 ? `${i.v.nome} (${i.v.variacaoTexto || "único"}) está sem estoque.` : `Só temos ${d} de ${i.v.nome} (${i.v.variacaoTexto || "único"}).` };
      }
      for (const i of [...itens].sort((a, b) => (a.variacaoId < b.variacaoId ? -1 : 1)))
        await tx
          .update(variacao)
          .set({ reservado: sql`${variacao.reservado} + ${i.qtd}` })
          .where(eq(variacao.id, i.variacaoId));
    }
    const token = novoToken();
    const [l] = await tx
      .insert(linkPagamento)
      .values({
        token,
        modo: e.modo,
        vendedorId: u.id,
        vendedorNome: u.nome,
        clienteNome: e.clienteNome,
        clienteWhatsapp: e.clienteWhatsapp || null,
        descricao: e.modo === "valor" ? e.descricao : "",
        subtotalCentavos: valores.subtotal,
        descontoBp,
        descontoCentavos: valores.desconto,
        entrega: e.entrega,
        freteCentavos: frete,
        descontoPix: e.descontoPix,
        parcelasMax,
        validoAte,
      })
      .returning({ id: linkPagamento.id });
    if (itens.length)
      await tx.insert(linkPagamentoItem).values(
        itens.map((i) => ({
          linkId: l.id,
          produtoId: i.v.produtoId,
          variacaoId: i.variacaoId,
          sku: i.v.sku,
          nome: i.v.nome,
          variacaoTexto: i.v.variacaoTexto,
          qtd: i.qtd,
          precoCentavos: i.v.precoCentavos,
          precoDeCentavos: i.v.precoDeCentavos,
          pesoGramas: i.v.pesoGramas,
        })),
      );
    return { ok: true, id: l.id, token };
  });
  if (r.ok) {
    const total = valores.subtotal - valores.desconto + frete;
    // sem nome nem WhatsApp do cliente na auditoria (LGPD): o link guarda
    await registrar({
      categoria: "acao",
      acao: "link.criado",
      descricao: `Gerou link de pagamento de ${reaisTxt(total)} (${e.modo === "valor" ? "só o valor" : `${itens.length} produto(s)`}${descontoBp ? `, desconto de ${(descontoBp / 100).toLocaleString("pt-BR")}%` : ""}, até ${parcelasMax}x)`,
      usuario: u,
      alvo: `link:${r.id}`,
      ip: ctx.ip,
      detalhe: { modo: e.modo, totalCentavos: total, descontoBp, parcelasMax, validade: e.validade },
    });
  }
  return r;
}

/* ================================================================ cancelar e vencer */

async function liberarReserva(tx: Tx, linkId: string) {
  const its = await tx.select({ variacaoId: linkPagamentoItem.variacaoId, qtd: linkPagamentoItem.qtd }).from(linkPagamentoItem).where(eq(linkPagamentoItem.linkId, linkId)).orderBy(asc(linkPagamentoItem.variacaoId));
  for (const i of its)
    await tx
      .update(variacao)
      .set({ reservado: sql`${variacao.reservado} - ${i.qtd}` })
      .where(eq(variacao.id, i.variacaoId));
}

export async function cancelarLink(id: string, u: Quem, ctx: Contexto): Promise<Resultado> {
  const [l] = await db().select({ vendedorId: linkPagamento.vendedorId, pedidoId: linkPagamento.pedidoId, status: linkPagamento.status, validoAte: linkPagamento.validoAte }).from(linkPagamento).where(eq(linkPagamento.id, id)).limit(1);
  if (!l) return { ok: false, erro: "Link não encontrado." };
  if (soOsMeus(u) && l.vendedorId !== u.id) return { ok: false, erro: "Este link é de outro vendedor." };

  // o cliente já confirmou: cancela o pedido (que devolve a reserva), se ainda não foi pago
  if (l.pedidoId) {
    const r = await cancelarPedido(l.pedidoId, "Link de pagamento cancelado pelo vendedor", { tipo: "usuario", u, ctx });
    if (!r.ok) return { ok: false, erro: "O cliente já pagou ou o pedido já foi encerrado: cancele pelo pedido." };
    await db().update(linkPagamento).set({ status: "cancelado", canceladoPor: u.nome, atualizadoEm: new Date() }).where(eq(linkPagamento.id, id));
  } else {
    const r = await db().transaction(async (tx): Promise<Resultado> => {
      const [x] = await tx.select({ status: linkPagamento.status, pedidoId: linkPagamento.pedidoId }).from(linkPagamento).where(eq(linkPagamento.id, id)).for("update");
      if (!x || x.status !== "ativo") return { ok: false, erro: "Este link já não está ativo." };
      if (x.pedidoId) return { ok: false, erro: "O cliente acabou de confirmar este link. Atualize a página." };
      await liberarReserva(tx, id);
      await tx.update(linkPagamento).set({ status: "cancelado", canceladoPor: u.nome, atualizadoEm: new Date() }).where(eq(linkPagamento.id, id));
      return { ok: true };
    });
    if (!r.ok) return r;
  }
  await registrar({ categoria: "acao", acao: "link.cancelado", descricao: "Cancelou um link de pagamento", usuario: u, alvo: `link:${id}`, ip: ctx.ip });
  return { ok: true };
}

/** Link vencido sem uso: devolve a reserva. Roda a cada minuto (src/instrumentation.ts). */
export async function expirarLinks(agora = new Date()) {
  const vencidos = await db()
    .select({ id: linkPagamento.id })
    .from(linkPagamento)
    .where(and(eq(linkPagamento.status, "ativo"), isNull(linkPagamento.pedidoId), lt(linkPagamento.validoAte, agora)))
    .limit(200);
  let n = 0;
  for (const v of vencidos) {
    const ok = await db().transaction(async (tx) => {
      const [x] = await tx.select({ status: linkPagamento.status, pedidoId: linkPagamento.pedidoId, validoAte: linkPagamento.validoAte }).from(linkPagamento).where(eq(linkPagamento.id, v.id)).for("update");
      if (!x || x.status !== "ativo" || x.pedidoId || x.validoAte >= agora) return false;
      await liberarReserva(tx, v.id);
      await tx.update(linkPagamento).set({ status: "expirado", atualizadoEm: new Date() }).where(eq(linkPagamento.id, v.id));
      return true;
    });
    if (ok) n++;
  }
  if (n) console.log(JSON.stringify({ nivel: "info", evento: "link.expirados", quantidade: n }));
  return n;
}

/* ================================================================ painel: lista e números */

export type FiltroLinks = "ativos" | "todos";

export async function listarLinks(u: Pick<Quem, "id" | "perfil" | "permissoes">, filtro: FiltroLinks, agora = new Date()) {
  const conds: SQL[] = [];
  if (soOsMeus(u)) conds.push(eq(linkPagamento.vendedorId, u.id));
  const linhas = await db()
    .select({
      id: linkPagamento.id,
      token: linkPagamento.token,
      modo: linkPagamento.modo,
      vendedorNome: linkPagamento.vendedorNome,
      clienteNome: linkPagamento.clienteNome,
      clienteWhatsapp: linkPagamento.clienteWhatsapp,
      descricao: linkPagamento.descricao,
      subtotal: linkPagamento.subtotalCentavos,
      desconto: linkPagamento.descontoCentavos,
      frete: linkPagamento.freteCentavos,
      parcelasMax: linkPagamento.parcelasMax,
      validoAte: linkPagamento.validoAte,
      status: linkPagamento.status,
      criadoEm: linkPagamento.criadoEm,
      pedidoNumero: pedido.numero,
      pedidoId: pedido.id,
      pedidoStatus: pedido.status,
      pedidoTotal: pedido.totalCentavos,
      itens: sql<string | null>`(select string_agg(${linkPagamentoItem.nome} || case when ${linkPagamentoItem.qtd} > 1 then ' (' || ${linkPagamentoItem.qtd} || ')' else '' end, ' + ' order by ${linkPagamentoItem.nome}) from ${linkPagamentoItem} where ${linkPagamentoItem.linkId} = "link_pagamento"."id")`,
    })
    .from(linkPagamento)
    .leftJoin(pedido, eq(pedido.id, linkPagamento.pedidoId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(linkPagamento.criadoEm))
    .limit(200);
  const todos = linhas.map((l) => {
    const status = statusDoLink({ status: l.status, validoAte: l.validoAte, pedidoStatus: (l.pedidoStatus as StatusPedido | null) ?? null }, agora);
    return {
      id: l.id,
      token: l.token,
      modo: l.modo as "valor" | "produtos",
      vendedorNome: l.vendedorNome,
      clienteNome: l.clienteNome,
      clienteWhatsapp: l.clienteWhatsapp,
      resumo: l.modo === "valor" ? l.descricao || "Venda sem produto" : (l.itens ?? ""),
      totalCentavos: l.pedidoTotal ?? l.subtotal - l.desconto + l.frete,
      parcelasMax: l.parcelasMax,
      validoAte: l.validoAte.toISOString(),
      criadoEm: l.criadoEm.toISOString(),
      status,
      pedido: l.pedidoId ? { id: l.pedidoId, numero: l.pedidoNumero! } : null,
    };
  });
  return filtro === "ativos" ? todos.filter((l) => l.status === "ativo" || l.status === "em_uso") : todos;
}
export type LinkLista = Awaited<ReturnType<typeof listarLinks>>[number];

/** Ativos agora, vendido no mês (pedidos pagos que vieram de link) e conversão dos últimos 30 dias. */
export async function resumoLinks(u: Pick<Quem, "id" | "perfil" | "permissoes">, agora = new Date()) {
  const meus = soOsMeus(u) ? eq(linkPagamento.vendedorId, u.id) : undefined;
  const trintaDias = new Date(agora.getTime() - 30 * 86_400_000);
  const vendidos = sql`${pedido.status} in ('pago', 'em_separacao', 'faturado', 'enviado', 'entregue')`;
  const [[ativos], [mes], [conv]] = await Promise.all([
    db()
      .select({ n: sql<number>`count(*)::int` })
      .from(linkPagamento)
      .leftJoin(pedido, eq(pedido.id, linkPagamento.pedidoId))
      .where(and(meus, or(and(eq(linkPagamento.status, "ativo"), isNull(linkPagamento.pedidoId), gte(linkPagamento.validoAte, agora)), inArray(pedido.status, ["aguardando_pagamento", "em_analise"])))),
    db()
      .select({ total: sql<number>`coalesce(sum(${pedido.totalCentavos}), 0)::int`, n: sql<number>`count(*)::int` })
      .from(linkPagamento)
      .innerJoin(pedido, eq(pedido.id, linkPagamento.pedidoId))
      .where(and(meus, vendidos, sql`${pedido.pagoEm} >= date_trunc('month', ${agora.toISOString()}::timestamptz at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'`)),
    db()
      .select({ criados: sql<number>`count(*)::int`, pagos: sql<number>`count(*) filter (where ${vendidos})::int` })
      .from(linkPagamento)
      .leftJoin(pedido, eq(pedido.id, linkPagamento.pedidoId))
      .where(and(meus, gte(linkPagamento.criadoEm, trintaDias))),
  ]);
  return { ativos: ativos.n, pagosMesCentavos: mes.total, pagosMes: mes.n, conversao: conv.criados ? Math.round((conv.pagos / conv.criados) * 100) : null };
}

/* ================================================================ loja: /pagar/<token> */

/** O que o cliente vê no link. Sem WhatsApp nem dados do vendedor além do primeiro nome. */
export async function linkPorToken(token: string, agora = new Date()) {
  if (!tokenValido(token)) return null;
  const [l] = await db()
    .select({ link: linkPagamento, pedidoStatus: pedido.status, pedidoToken: pedido.token })
    .from(linkPagamento)
    .leftJoin(pedido, eq(pedido.id, linkPagamento.pedidoId))
    .where(eq(linkPagamento.token, token))
    .limit(1);
  if (!l) return null;
  const k = l.link;
  const status: StatusLink = statusDoLink({ status: k.status, validoAte: k.validoAte, pedidoStatus: (l.pedidoStatus as StatusPedido | null) ?? null }, agora);
  const itens = k.modo === "produtos" ? await db().select({ nome: linkPagamentoItem.nome, variacaoTexto: linkPagamentoItem.variacaoTexto, qtd: linkPagamentoItem.qtd, precoCentavos: linkPagamentoItem.precoCentavos, precoDeCentavos: linkPagamentoItem.precoDeCentavos }).from(linkPagamentoItem).where(eq(linkPagamentoItem.linkId, k.id)).orderBy(asc(linkPagamentoItem.nome)) : [];
  const cfg = await obterConfig();
  const limite = limiteDaLoja(cfg, redeAcimaDe12x());
  const base = { subtotal: k.subtotalCentavos, desconto: k.descontoCentavos, frete: k.freteCentavos, descontoPix: k.descontoPix };
  const pix = totaisDoLink(base, "pix", cfg.descontoPix);
  const cartao = totaisDoLink(base, "cartao", cfg.descontoPix);
  const n = parcelasDoLink(cartao.total, k.parcelasMax, limite, cfg.parcelaMinimaCentavos);
  return {
    token: k.token,
    status,
    /** o cliente já confirmou: a página leva ao pedido */
    pedidoToken: l.pedidoToken ?? null,
    modo: k.modo as "valor" | "produtos",
    vendedor: k.vendedorNome.trim().split(/\s+/)[0],
    clienteNome: k.clienteNome,
    descricao: k.descricao,
    itens,
    subtotalCentavos: k.subtotalCentavos,
    descontoCentavos: k.descontoCentavos,
    descontoBp: k.descontoBp,
    entrega: k.entrega as "retirada" | "envio",
    freteCentavos: k.freteCentavos,
    validoAte: k.validoAte.toISOString(),
    pix: { totalCentavos: pix.total, descontoCentavos: pix.descontoPagamento, pct: pix.descontoPagamentoPct },
    cartao: { totalCentavos: cartao.total, opcoes: Array.from({ length: n }, (_, i) => ({ parcelas: i + 1, valorCentavos: Math.ceil(cartao.total / (i + 1)) })) },
  };
}
export type LinkPublico = NonNullable<Awaited<ReturnType<typeof linkPorToken>>>;

export type EntradaPagar = {
  contato: ContatoPedido;
  aceitaWhatsapp: boolean;
  endereco: EnderecoPedido;
  /** link de pagamento só paga pela internet */
  forma: Exclude<FormaPagamento, "retirada">;
  parcelas: number;
  totalEsperado: number;
};

/**
 * O cliente confirma: nasce o pedido do link (canal "link", venda do vendedor), com o antifraude
 * do site. Trava o link (dois cliques não viram dois pedidos). A reserva do link vira a do pedido;
 * pedido barrado pelo antifraude não segura estoque, então a reserva é devolvida.
 */
export async function pagarLink(token: string, e: EntradaPagar, ctx: ContextoPedido): Promise<{ ok: true; token: string; numero: number } | { ok: false; erro: string; mudou?: boolean }> {
  if (!tokenValido(token)) return { ok: false, erro: "Link inválido." };
  const documento = soDigitos(e.contato.documento);
  const tipo = tipoDocumento(documento);
  if (!tipo) return { ok: false, erro: "CPF ou CNPJ inválido." };
  const cfg = await obterConfig();
  const limite = limiteDaLoja(cfg, redeAcimaDe12x());

  type Interno = { ok: true; token: string; numero: number } | { ok: false; erro: string; mudou?: boolean; barrado?: { numero: number; nota: number } };
  const r = await db().transaction(async (tx): Promise<Interno> => {
    const [k] = await tx.select().from(linkPagamento).where(eq(linkPagamento.token, token)).for("update");
    if (!k) return { ok: false, erro: "Link inválido." };
    if (k.pedidoId) return { ok: false, erro: "Este link já foi usado. Fale com o vendedor para gerar outro." };
    if (k.status !== "ativo") return { ok: false, erro: k.status === "cancelado" ? "Este link foi cancelado. Fale com o vendedor." : "Este link expirou. Fale com o vendedor para gerar outro." };
    if (k.validoAte <= new Date()) return { ok: false, erro: "Este link expirou. Fale com o vendedor para gerar outro." };

    const base = { subtotal: k.subtotalCentavos, desconto: k.descontoCentavos, frete: k.freteCentavos, descontoPix: k.descontoPix };
    const t = totaisDoLink(base, e.forma, cfg.descontoPix);
    const n = parcelasDoLink(totaisDoLink(base, "cartao", cfg.descontoPix).total, k.parcelasMax, limite, cfg.parcelaMinimaCentavos);
    const parcelas = e.forma === "pix" ? 1 : e.parcelas;
    if (parcelas < 1 || parcelas > n) return { ok: false, erro: `Escolha de 1 a ${n} parcelas.`, mudou: true };
    if (t.total !== e.totalEsperado) return { ok: false, erro: "Os valores mudaram desde que você abriu a página. Confira o novo total.", mudou: true };

    const entrega = k.entrega === "envio" ? e.endereco : null;
    const contato = { nome: e.contato.nome, documento, email: e.contato.email.toLowerCase(), whatsapp: soDigitos(e.contato.whatsapp) };
    const risco = await analisar(tx, { documento, nome: contato.nome, email: contato.email, whatsapp: contato.whatsapp, entrega, cobranca: e.endereco, aparelho: ctx.aparelho, totalCentavos: t.total }, await carregarRegras(tx));
    const barrado = risco.faixa === "bloqueia";
    if (barrado) await liberarReserva(tx, k.id);

    await tx.insert(cliente).values({ tipo, documento, nome: contato.nome, email: contato.email, whatsapp: contato.whatsapp }).onConflictDoNothing({ target: cliente.documento });
    const [cli] = await tx.select({ id: cliente.id }).from(cliente).where(eq(cliente.documento, documento));

    const its = await tx.select().from(linkPagamentoItem).where(eq(linkPagamentoItem.linkId, k.id)).orderBy(asc(linkPagamentoItem.nome));
    const pedidoToken = novoToken();
    // o pedido segura o estoque até o fim da validade do link (pelo menos 30 minutos para pagar)
    const expiraEm = new Date(Math.max(k.validoAte.getTime(), Date.now() + 30 * 60_000));
    const [p] = await tx
      .insert(pedido)
      .values({
        token: pedidoToken,
        canal: "link",
        clienteId: cli.id,
        contato,
        entrega,
        cobranca: e.endereco,
        aceitaWhatsapp: e.aceitaWhatsapp,
        freteFormaId: null,
        freteNome: k.entrega === "envio" ? "Envio combinado com o vendedor" : "Retirada na loja",
        freteTipo: k.entrega === "envio" ? "tabela" : "retirada",
        fretePrazo: "Combinado com o vendedor",
        freteCentavos: k.freteCentavos,
        subtotalCentavos: k.subtotalCentavos,
        descontoVendedorCentavos: k.descontoCentavos,
        descontoPagamentoCentavos: t.descontoPagamento,
        totalCentavos: t.total,
        formaPagamento: e.forma,
        parcelas,
        status: barrado ? "bloqueado" : "aguardando_pagamento",
        expiraEm: barrado ? null : expiraEm,
        ip: ctx.ip ?? null,
        navegador: ctx.navegador?.slice(0, 300) ?? null,
        rastreio: ctx.rastreio ?? null,
        vendedorId: k.vendedorId,
      })
      .returning({ id: pedido.id, numero: pedido.numero });
    if (k.modo === "produtos") {
      const partes = ratear(
        its.map((i) => i.precoCentavos * i.qtd),
        k.descontoCentavos,
      );
      await tx.insert(pedidoItem).values(
        its.map((i, n2) => ({
          pedidoId: p.id,
          produtoId: i.produtoId,
          variacaoId: i.variacaoId,
          sku: i.sku,
          nome: i.nome,
          variacaoTexto: i.variacaoTexto,
          qtd: i.qtd,
          precoUnitarioCentavos: i.precoCentavos,
          precoDeCentavos: i.precoDeCentavos,
          descontoCentavos: partes[n2],
          pesoGramas: i.pesoGramas,
        })),
      );
    } else {
      // "Só o valor" (decisão de 03/12/2026): uma linha sem produto; não mexe no estoque
      await tx.insert(pedidoItem).values({ pedidoId: p.id, sku: "LINK", nome: k.descricao || "Pedido pelo link de pagamento", qtd: 1, precoUnitarioCentavos: k.subtotalCentavos });
    }
    await tx.insert(pedidoHistorico).values({ pedidoId: p.id, de: null, para: barrado ? "bloqueado" : "aguardando_pagamento", motivo: barrado ? `Barrado pelo antifraude no link de pagamento (nota ${risco.nota})` : `Pedido pelo link de pagamento de ${k.vendedorNome}`, quem: barrado ? "antifraude" : "cliente" });
    await gravarAnalise(tx, p.id, "checkout", risco, risco.ms);
    await registrarVinculos(tx, p.id, documento, risco.dados);
    await tx.update(linkPagamento).set({ pedidoId: p.id, atualizadoEm: new Date() }).where(eq(linkPagamento.id, k.id));
    if (barrado) return { ok: false, erro: MENSAGEM_BLOQUEIO, barrado: { numero: p.numero, nota: risco.nota } };
    return { ok: true, token: pedidoToken, numero: p.numero };
  });
  if (r.ok) console.log(JSON.stringify({ nivel: "info", evento: "pedido.criado", canal: "link", numero: r.numero }));
  if (!r.ok && r.barrado) {
    console.log(JSON.stringify({ nivel: "aviso", evento: "pedido.barrado", canal: "link", numero: r.barrado.numero, nota: r.barrado.nota }));
    return { ok: false, erro: MENSAGEM_BLOQUEIO };
  }
  return r.ok ? r : { ok: false, erro: r.erro, mudou: r.mudou };
}
