/*
 * Trocas e devoluções (Passo 23): abrir (área do cliente ou painel), aprovar, receber, concluir
 * (troca, vale ou estorno) e recusar. Estoque e dinheiro mudam em transação; tudo do painel vai
 * para a auditoria; o cliente é avisado por e-mail a cada etapa (o WhatsApp entra no Passo 24).
 *
 * Estoque: só produto sem código do ERP muda aqui. Com ERP, o estoque vem da Bruning e a devolução
 * ou a peça trocada entram por lá (nota de devolução / venda), e a próxima leitura traz o número certo.
 */
import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import { cartaoEstornavel, estornarNoCartao } from "@/modules/pagamentos/repositorio";
import { enviarEmail, moldeEmail, smtpConfigurado } from "@/modules/email";
import { STATUS_COMPRA } from "@/modules/clientes/oportunidades";
import {
  aberta,
  avisosDePrazo,
  clientePodePedir,
  codigoVale,
  numeroTroca,
  podeMudar,
  qtdDisponivel,
  ROTULO_RESOLUCAO,
  ROTULO_STATUS_TROCA,
  VALE_VALIDADE_DIAS,
  valorDevolvido,
  type Resolucao,
  type StatusTroca,
  type TipoTroca,
} from "./regras";

const { troca, trocaItem, trocaHistorico, trocaMotivo, pedido, pedidoItem, variacao, produto, cliente, cupom } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}
type Tx = Parameters<Parameters<ReturnType<typeof db>["transaction"]>[0]>[0];

export type Quem = { id: string; nome: string };
export type Ctx = { ip?: string };
type Resultado<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

/** Aviso ao cliente. Os testes passam um falso. Falha no envio não desfaz a ação. */
export type Aviso = (para: string, titulo: string, paragrafos: string[]) => Promise<void>;
export const avisoPorEmail: Aviso = async (para, titulo, paragrafos) => {
  if (!smtpConfigurado()) throw new Error("SMTP não configurado");
  const { html, texto } = moldeEmail({ titulo, paragrafos, rodape: "ShopBike · Tubarão/SC · Acompanhe em Minha conta › Trocas", painel: false });
  await enviarEmail({ para, assunto: `${titulo} · ShopBike`, texto, html });
};
async function avisar(aviso: Aviso, para: string | null | undefined, titulo: string, paragrafos: string[]) {
  if (!para) return;
  try {
    await aviso(para, titulo, paragrafos);
  } catch {
    console.log(JSON.stringify({ nivel: "aviso", evento: "troca.aviso_nao_enviado" }));
  }
}

const diasDesde = (d: Date, agora = new Date()) => Math.max(0, Math.floor((agora.getTime() - d.getTime()) / 86_400_000));
const reais = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/* ---------------------------------------------------------------- motivos */

export async function listarMotivos(soAtivos = false) {
  return db()
    .select()
    .from(trocaMotivo)
    .where(soAtivos ? eq(trocaMotivo.ativo, true) : undefined)
    .orderBy(asc(trocaMotivo.ordem), asc(trocaMotivo.nome));
}

export async function salvarMotivo(m: { id?: string; nome: string; ativo: boolean }, quem: Quem, ctx: Ctx = {}): Promise<Resultado<{ id: string }>> {
  const nome = m.nome.trim().replace(/\s+/g, " ");
  if (nome.length < 3 || nome.length > 60) return { ok: false, erro: "O motivo precisa ter de 3 a 60 letras." };
  const [igual] = await db().select({ id: trocaMotivo.id }).from(trocaMotivo).where(sql`lower(${trocaMotivo.nome}) = ${nome.toLowerCase()}`);
  if (igual && igual.id !== m.id) return { ok: false, erro: "Já existe um motivo com esse nome." };
  let id = m.id;
  if (id) {
    const r = await db().update(trocaMotivo).set({ nome, ativo: m.ativo }).where(eq(trocaMotivo.id, id)).returning({ id: trocaMotivo.id });
    if (!r.length) return { ok: false, erro: "Motivo não encontrado." };
  } else {
    const [{ ordem }] = await db().select({ ordem: sql<number>`coalesce(max(${trocaMotivo.ordem}), 0)::int` }).from(trocaMotivo);
    [{ id }] = await db().insert(trocaMotivo).values({ nome, ativo: m.ativo, ordem: ordem + 1 }).returning({ id: trocaMotivo.id });
  }
  await registrar({ categoria: "acao", acao: "troca.motivo_salvo", descricao: `${m.id ? "Editou" : "Criou"} o motivo de troca "${nome}"${m.ativo ? "" : " (desativado)"}`, usuario: quem, alvo: `troca_motivo:${id}`, ip: ctx.ip });
  return { ok: true, id: id! };
}

/* ---------------------------------------------------------------- abrir */

/** Itens do pedido com quanto ainda pode entrar em troca (as não recusadas já contam). */
async function itensComDisponivel(pedidoId: string, q: Tx | ReturnType<typeof db> = db()) {
  const itens = await q
    .select({ id: pedidoItem.id, variacaoId: pedidoItem.variacaoId, nome: pedidoItem.nome, variacaoTexto: pedidoItem.variacaoTexto, sku: pedidoItem.sku, qtd: pedidoItem.qtd, precoUnitarioCentavos: pedidoItem.precoUnitarioCentavos, descontoCentavos: pedidoItem.descontoCentavos })
    .from(pedidoItem)
    .where(eq(pedidoItem.pedidoId, pedidoId))
    .orderBy(asc(pedidoItem.id));
  const usados = await q
    .select({ pedidoItemId: trocaItem.pedidoItemId, qtd: sql<number>`sum(${trocaItem.qtd})::int` })
    .from(trocaItem)
    .innerJoin(troca, eq(troca.id, trocaItem.trocaId))
    .where(and(eq(troca.pedidoId, pedidoId), ne(troca.status, "recusada")))
    .groupBy(trocaItem.pedidoItemId);
  const uso = new Map(usados.map((u) => [u.pedidoItemId, u.qtd]));
  return itens.map((i) => ({ ...i, disponivel: qtdDisponivel(i.qtd, uso.get(i.id) ?? 0) }));
}

/** O cliente vê o pedido? (mesma regra de Meus pedidos: e-mail do pedido confirmado por código) */
async function pedidoDoCliente(clienteId: string, numero: number) {
  const [p] = await db()
    .select({ id: pedido.id, numero: pedido.numero, status: pedido.status, criadoEm: pedido.criadoEm, email: sql<string>`lower(${pedido.contato}->>'email')`, confirmados: cliente.emailsConfirmados })
    .from(pedido)
    .innerJoin(cliente, eq(cliente.id, pedido.clienteId))
    .where(and(eq(pedido.numero, numero), eq(pedido.clienteId, clienteId), isNull(cliente.anonimizadoEm)));
  return p && p.confirmados.includes(p.email) ? p : null;
}

/** Dados para o formulário "Pedir troca" da área do cliente. */
export async function pedidoParaTroca(clienteId: string, numero: number) {
  const p = await pedidoDoCliente(clienteId, numero);
  if (!p) return null;
  const [itens, motivos] = await Promise.all([itensComDisponivel(p.id), listarMotivos(true)]);
  return {
    numero: p.numero,
    criadoEm: p.criadoEm,
    pode: clientePodePedir(p.status, diasDesde(p.criadoEm)),
    itens: itens.map((i) => ({ id: i.id, nome: i.nome, variacaoTexto: i.variacaoTexto, qtd: i.qtd, disponivel: i.disponivel })),
    motivos: motivos.map((m) => ({ id: m.id, nome: m.nome })),
  };
}

export type EntradaTroca = { tipo: TipoTroca; motivoId: string; descricao: string; itens: { pedidoItemId: string; qtd: number }[] };
type Origem = { tipo: "cliente"; clienteId: string } | { tipo: "painel"; quem: Quem; ctx?: Ctx };

async function abrir(pedidoId: string, e: EntradaTroca, origem: Origem, aviso: Aviso): Promise<Resultado<{ id: string; numero: number }>> {
  const descricao = e.descricao.trim().slice(0, 1000);
  const pedidos = e.itens.filter((i) => i.qtd > 0);
  if (!pedidos.length) return { ok: false, erro: "Escolha pelo menos uma peça." };
  const [motivo] = await db().select().from(trocaMotivo).where(eq(trocaMotivo.id, e.motivoId));
  if (!motivo || (!motivo.ativo && origem.tipo === "cliente")) return { ok: false, erro: "Escolha o motivo." };

  const r = await db().transaction(async (tx) => {
    // trava o pedido: dois pedidos de troca ao mesmo tempo não passam do comprado
    const [p] = await tx.select().from(pedido).where(eq(pedido.id, pedidoId)).for("update");
    if (!p) return { ok: false as const, erro: "Pedido não encontrado." };
    if (!(STATUS_COMPRA as readonly string[]).includes(p.status)) return { ok: false as const, erro: "Só dá para trocar pedido pago." };
    const itens = await itensComDisponivel(pedidoId, tx);
    const porId = new Map(itens.map((i) => [i.id, i]));
    const linhas = [];
    for (const pi of pedidos) {
      const it = porId.get(pi.pedidoItemId);
      if (!it) return { ok: false as const, erro: "Peça não encontrada no pedido." };
      if (pi.qtd > it.disponivel) return { ok: false as const, erro: it.disponivel ? `Do item ${it.nome} dá para trocar no máximo ${it.disponivel}.` : `O item ${it.nome} já está em outra troca.` };
      linhas.push({ it, qtd: pi.qtd, valor: valorDevolvido(p, it, pi.qtd) });
    }
    const valor = linhas.reduce((t, l) => t + l.valor, 0);
    const [t] = await tx
      .insert(troca)
      .values({ pedidoId, clienteId: p.clienteId, tipo: e.tipo, motivoId: motivo.id, motivo: motivo.nome, descricao, origem: origem.tipo, valorCentavos: valor, criadoPor: origem.tipo === "painel" ? origem.quem.id : null })
      .returning({ id: troca.id, numero: troca.numero });
    await tx.insert(trocaItem).values(linhas.map((l) => ({ trocaId: t.id, pedidoItemId: l.it.id, variacaoId: l.it.variacaoId, nome: l.it.nome, variacaoTexto: l.it.variacaoTexto, qtd: l.qtd, valorCentavos: l.valor })));
    await tx.insert(trocaHistorico).values({ trocaId: t.id, de: null, para: "solicitada", quem: origem.tipo === "painel" ? origem.quem.nome : "Cliente", usuarioId: origem.tipo === "painel" ? origem.quem.id : null, observacao: origem.tipo === "painel" ? "Aberta pela equipe" : "Pedida na área do cliente" });
    return { ok: true as const, id: t.id, numero: t.numero, pedidoNumero: p.numero, email: (p.contato as { email: string }).email };
  });
  if (!r.ok) return r;
  if (origem.tipo === "painel") await registrar({ categoria: "acao", acao: "troca.aberta", descricao: `Abriu a ${e.tipo === "troca" ? "troca" : "devolução"} ${numeroTroca(r.numero)} do pedido #${r.pedidoNumero}`, usuario: origem.quem, alvo: `troca:${r.id}`, ip: origem.ctx?.ip });
  await avisar(aviso, r.email, `Recebemos seu pedido de ${e.tipo === "troca" ? "troca" : "devolução"} ${numeroTroca(r.numero)}`, [`É sobre o pedido #${r.pedidoNumero}. A equipe confere e responde em até 2 dias úteis.`, "Não mande a peça antes da aprovação: com ela vai o código para a postagem."]);
  return { ok: true, id: r.id, numero: r.numero };
}

export async function abrirPelaArea(clienteId: string, numeroPedido: number, e: EntradaTroca, aviso: Aviso = avisoPorEmail): Promise<Resultado<{ id: string; numero: number }>> {
  const p = await pedidoDoCliente(clienteId, numeroPedido);
  if (!p) return { ok: false, erro: "Pedido não encontrado." };
  if (!clientePodePedir(p.status, diasDesde(p.criadoEm))) return { ok: false, erro: "Este pedido não aceita troca pela loja on-line. Fale com a gente pelo WhatsApp." };
  return abrir(p.id, e, { tipo: "cliente", clienteId }, aviso);
}

export async function abrirPeloPainel(numeroPedido: number, e: EntradaTroca, quem: Quem, ctx: Ctx = {}, aviso: Aviso = avisoPorEmail) {
  const [p] = await db().select({ id: pedido.id }).from(pedido).where(eq(pedido.numero, numeroPedido));
  if (!p) return { ok: false as const, erro: "Pedido não encontrado." };
  return abrir(p.id, e, { tipo: "painel", quem, ctx }, aviso);
}

/** Itens de um pedido para abrir troca pelo painel (pelo número). */
export async function pedidoPeloNumero(numero: number) {
  const [p] = await db().select({ id: pedido.id, numero: pedido.numero, status: pedido.status, criadoEm: pedido.criadoEm, nome: sql<string>`${pedido.contato}->>'nome'` }).from(pedido).where(eq(pedido.numero, numero));
  if (!p) return null;
  return { ...p, pago: (STATUS_COMPRA as readonly string[]).includes(p.status), itens: (await itensComDisponivel(p.id)).map((i) => ({ id: i.id, nome: i.nome, variacaoTexto: i.variacaoTexto, qtd: i.qtd, disponivel: i.disponivel })) };
}

/* ---------------------------------------------------------------- listas */

export type FiltroTrocas = "abertas" | "todas" | "concluidas";

export async function listarTrocas(filtro: FiltroTrocas = "abertas") {
  const onde = filtro === "abertas" ? inArray(troca.status, ["solicitada", "aprovada", "recebida"]) : filtro === "concluidas" ? inArray(troca.status, ["concluida", "recusada"]) : undefined;
  const linhas = await db()
    .select({
      id: troca.id,
      numero: troca.numero,
      tipo: troca.tipo,
      motivo: troca.motivo,
      status: troca.status,
      resolucao: troca.resolucao,
      origem: troca.origem,
      valorCentavos: troca.valorCentavos,
      criadoEm: troca.criadoEm,
      pedidoNumero: pedido.numero,
      pedidoEm: pedido.criadoEm,
      cliente: sql<string>`coalesce(${cliente.nome}, ${pedido.contato}->>'nome')`,
      itens: sql<string>`(select string_agg(${trocaItem.nome} || case when ${trocaItem.qtd} > 1 then ' (' || ${trocaItem.qtd} || 'x)' else '' end, ' + ') from ${trocaItem} where ${trocaItem.trocaId} = "troca"."id")`,
    })
    .from(troca)
    .innerJoin(pedido, eq(pedido.id, troca.pedidoId))
    .leftJoin(cliente, eq(cliente.id, troca.clienteId))
    .where(onde)
    .orderBy(filtro === "abertas" ? asc(troca.criadoEm) : desc(troca.criadoEm))
    .limit(300);
  return linhas.map((l) => ({ ...l, status: l.status as StatusTroca, tipo: l.tipo as TipoTroca, resolucao: l.resolucao as Resolucao | null, itens: l.itens ?? "", avisos: aberta(l.status as StatusTroca) ? avisosDePrazo(l.motivo, diasDesde(l.pedidoEm, l.criadoEm)) : [] }));
}

/** Números do topo e o relatório por motivo e por produto (30 dias). */
export async function resumoTrocas(agora = new Date()) {
  const d30 = new Date(agora.getTime() - 30 * 86_400_000);
  const d90 = new Date(agora.getTime() - 90 * 86_400_000);
  const [[a], [tempo], [criadas], [pagos], motivos, produtos] = await Promise.all([
    db().select({ n: sql<number>`count(*)::int` }).from(troca).where(inArray(troca.status, ["solicitada", "aprovada", "recebida"])),
    db()
      .select({ dias: sql<number | null>`avg(extract(epoch from (${troca.concluidoEm} - ${troca.criadoEm})) / 86400)::float8` })
      .from(troca)
      .where(and(eq(troca.status, "concluida"), gte(troca.concluidoEm, d90))),
    db().select({ n: sql<number>`count(distinct ${troca.pedidoId})::int` }).from(troca).where(gte(troca.criadoEm, d30)),
    db()
      .select({ n: sql<number>`count(*)::int` })
      .from(pedido)
      .where(and(inArray(pedido.status, [...STATUS_COMPRA]), gte(pedido.criadoEm, d30))),
    db().select({ motivo: troca.motivo, n: sql<number>`count(*)::int` }).from(troca).where(gte(troca.criadoEm, d30)).groupBy(troca.motivo).orderBy(desc(sql`count(*)`)),
    db()
      .select({ nome: trocaItem.nome, n: sql<number>`sum(${trocaItem.qtd})::int` })
      .from(trocaItem)
      .innerJoin(troca, eq(troca.id, trocaItem.trocaId))
      .where(gte(troca.criadoEm, d30))
      .groupBy(trocaItem.nome)
      .orderBy(desc(sql`sum(${trocaItem.qtd})`))
      .limit(8),
  ]);
  return { abertas: a.n, tempoMedioDias: tempo?.dias ?? null, taxa30d: pagos.n ? criadas.n / pagos.n : null, motivos, produtos };
}

/* ---------------------------------------------------------------- detalhe */

export async function detalheTroca(id: string) {
  const [t] = await db()
    .select({
      troca,
      pedidoNumero: pedido.numero,
      pedidoEm: pedido.criadoEm,
      pedidoStatus: pedido.status,
      contato: pedido.contato,
      entrega: pedido.entrega,
      formaPagamento: pedido.formaPagamento,
      clienteNome: cliente.nome,
      clienteEmail: cliente.email,
      clienteWhatsapp: cliente.whatsapp,
      clienteRemovido: cliente.anonimizadoEm,
      cupomCodigo: cupom.codigo,
    })
    .from(troca)
    .innerJoin(pedido, eq(pedido.id, troca.pedidoId))
    .leftJoin(cliente, eq(cliente.id, troca.clienteId))
    .leftJoin(cupom, eq(cupom.id, troca.cupomId))
    .where(eq(troca.id, id));
  if (!t) return null;
  const [itens, historico, outras] = await Promise.all([
    db()
      .select({ item: trocaItem, produtoId: variacao.produtoId, erp: sql<boolean>`${variacao.codigoErp} is not null` })
      .from(trocaItem)
      .leftJoin(variacao, eq(variacao.id, trocaItem.variacaoId))
      .where(eq(trocaItem.trocaId, id))
      .orderBy(asc(trocaItem.id)),
    db().select().from(trocaHistorico).where(eq(trocaHistorico.trocaId, id)).orderBy(asc(trocaHistorico.criadoEm)),
    t.troca.clienteId
      ? db()
          .select({ status: troca.status })
          .from(troca)
          .where(and(eq(troca.clienteId, t.troca.clienteId), ne(troca.id, id)))
      : Promise.resolve([]),
  ]);
  // opções de peça para a troca: variações ativas do mesmo produto, com o que há para vender
  const produtoIds = [...new Set(itens.map((i) => i.produtoId).filter((x): x is string => !!x))];
  const opcoes = produtoIds.length
    ? await db()
        .select({ id: variacao.id, produtoId: variacao.produtoId, sku: variacao.sku, tamanho: variacao.tamanho, cor: variacao.cor, aro: variacao.aro, livre: sql<number>`(${variacao.estoque} - ${variacao.reservado})::int`, erp: sql<boolean>`${variacao.codigoErp} is not null`, produto: produto.nome })
        .from(variacao)
        .innerJoin(produto, eq(produto.id, variacao.produtoId))
        .where(and(inArray(variacao.produtoId, produtoIds), eq(variacao.ativo, true)))
        .orderBy(asc(variacao.ordem))
    : [];
  const status = t.troca.status as StatusTroca;
  return {
    ...t.troca,
    status,
    tipo: t.troca.tipo as TipoTroca,
    resolucao: t.troca.resolucao as Resolucao | null,
    pedido: { numero: t.pedidoNumero, criadoEm: t.pedidoEm, status: t.pedidoStatus, formaPagamento: t.formaPagamento, entrega: t.entrega },
    cliente: { id: t.troca.clienteId, nome: t.clienteNome ?? t.contato.nome, email: t.clienteRemovido ? "" : (t.clienteEmail ?? t.contato.email), whatsapp: t.clienteRemovido ? "" : (t.clienteWhatsapp ?? t.contato.whatsapp), removido: !!t.clienteRemovido },
    cupomCodigo: t.cupomCodigo,
    itens: itens.map((i) => ({ ...i.item, erp: !!i.erp, opcoes: opcoes.filter((o) => o.produtoId === i.produtoId).map((o) => ({ id: o.id, texto: [o.tamanho, o.cor, o.aro && `aro ${o.aro}`].filter(Boolean).join(" · ") || o.sku, livre: o.livre, erp: o.erp })) })),
    historico,
    outras: { total: outras.length, recusadas: outras.filter((o) => o.status === "recusada").length },
    avisos: aberta(status) ? avisosDePrazo(t.troca.motivo, diasDesde(t.pedidoEm, t.troca.criadoEm)) : [],
    /** cartão do pedido que a Rede pode estornar (Passo 17): final e quanto ainda dá para devolver */
    cartao: status === "recebida" ? await cartaoEstornavel(t.troca.pedidoId) : null,
  };
}

/* ---------------------------------------------------------------- etapas */

/** Muda o status com trava na linha (duas pessoas não aprovam/concluem a mesma troca). */
async function mudar(tx: Tx, id: string, para: StatusTroca, quem: Quem, observacao: string, extra: Partial<typeof troca.$inferInsert> = {}) {
  const [t] = await tx.select().from(troca).where(eq(troca.id, id)).for("update");
  if (!t) return { ok: false as const, erro: "Troca não encontrada." };
  const de = t.status as StatusTroca;
  if (!podeMudar(de, para)) return { ok: false as const, erro: `A troca está ${ROTULO_STATUS_TROCA[de].toLowerCase()}: não dá para marcar como ${ROTULO_STATUS_TROCA[para].toLowerCase()}.` };
  await tx
    .update(troca)
    .set({ status: para, atualizadoEm: new Date(), ...(para === "concluida" ? { concluidoEm: new Date() } : {}), ...extra })
    .where(eq(troca.id, id));
  await tx.insert(trocaHistorico).values({ trocaId: id, de, para, quem: quem.nome, usuarioId: quem.id, observacao });
  return { ok: true as const, t, de };
}

async function emailDaTroca(pedidoId: string) {
  const [p] = await db().select({ email: sql<string>`${pedido.contato}->>'email'`, removido: cliente.anonimizadoEm }).from(pedido).leftJoin(cliente, eq(cliente.id, pedido.clienteId)).where(eq(pedido.id, pedidoId));
  return p && !p.removido ? p.email : null;
}

export async function aprovar(id: string, d: { reversa: string; observacao: string }, quem: Quem, ctx: Ctx = {}, aviso: Aviso = avisoPorEmail): Promise<Resultado> {
  const reversa = d.reversa.trim().toUpperCase().slice(0, 40);
  const r = await db().transaction((tx) => mudar(tx, id, "aprovada", quem, d.observacao.trim().slice(0, 500), { reversa }));
  if (!r.ok) return r;
  await registrar({ categoria: "acao", acao: "troca.aprovada", descricao: `Aprovou a ${numeroTroca(r.t.numero)}`, usuario: quem, alvo: `troca:${id}`, ip: ctx.ip });
  await avisar(aviso, await emailDaTroca(r.t.pedidoId), `${numeroTroca(r.t.numero)} aprovada`, [
    reversa ? `Leve a peça a uma agência dos Correios com o código de postagem ${reversa} (não paga o envio).` : "A equipe vai mandar o código de postagem dos Correios (não paga o envio). Também dá para entregar na loja em Tubarão.",
    "Mande a peça com os acessórios e, se tiver, a embalagem.",
  ]);
  return { ok: true };
}

export async function anotar(id: string, d: { reversa?: string; observacao?: string }, quem: Quem, ctx: Ctx = {}): Promise<Resultado> {
  const set: Partial<typeof troca.$inferInsert> = { atualizadoEm: new Date() };
  if (d.reversa !== undefined) set.reversa = d.reversa.trim().toUpperCase().slice(0, 40);
  if (d.observacao !== undefined) set.observacao = d.observacao.trim().slice(0, 2000);
  const r = await db().update(troca).set(set).where(eq(troca.id, id)).returning({ numero: troca.numero });
  if (!r.length) return { ok: false, erro: "Troca não encontrada." };
  await registrar({ categoria: "acao", acao: "troca.anotada", descricao: `Atualizou ${d.reversa !== undefined ? "a etiqueta reversa" : "as observações"} da ${numeroTroca(r[0].numero)}`, usuario: quem, alvo: `troca:${id}`, ip: ctx.ip });
  return { ok: true };
}

/** A peça chegou. `voltam`: itens que voltam para venda (só os sem ERP mudam o estoque aqui). */
export async function receber(id: string, voltam: string[], quem: Quem, ctx: Ctx = {}, aviso: Aviso = avisoPorEmail): Promise<Resultado<{ voltaram: number }>> {
  const r = await db().transaction(async (tx) => {
    const m = await mudar(tx, id, "recebida", quem, "");
    if (!m.ok) return m;
    const itens = await tx
      .select({ id: trocaItem.id, variacaoId: trocaItem.variacaoId, qtd: trocaItem.qtd, erp: sql<boolean>`${variacao.codigoErp} is not null` })
      .from(trocaItem)
      .leftJoin(variacao, eq(variacao.id, trocaItem.variacaoId))
      .where(eq(trocaItem.trocaId, id));
    let voltaram = 0;
    for (const it of itens) {
      if (!voltam.includes(it.id) || !it.variacaoId || it.erp) continue;
      await tx
        .update(variacao)
        .set({ estoque: sql`${variacao.estoque} + ${it.qtd}` })
        .where(eq(variacao.id, it.variacaoId));
      await tx.update(trocaItem).set({ voltouEstoque: true }).where(eq(trocaItem.id, it.id));
      voltaram += it.qtd;
    }
    if (voltaram) await tx.insert(trocaHistorico).values({ trocaId: id, de: "recebida", para: "recebida", quem: quem.nome, usuarioId: quem.id, observacao: `${voltaram} ${voltaram === 1 ? "peça voltou" : "peças voltaram"} para venda` });
    return { ok: true as const, t: m.t, voltaram };
  });
  if (!r.ok) return r;
  await registrar({ categoria: "acao", acao: "troca.recebida", descricao: `Recebeu a peça da ${numeroTroca(r.t.numero)}${r.voltaram ? ` (${r.voltaram} de volta ao estoque)` : ""}`, usuario: quem, alvo: `troca:${id}`, ip: ctx.ip });
  await avisar(aviso, await emailDaTroca(r.t.pedidoId), `Recebemos a peça da ${numeroTroca(r.t.numero)}`, ["A equipe confere a peça e conclui a troca. Você recebe outro e-mail quando terminar."]);
  return { ok: true, voltaram: r.voltaram };
}

/** Peças que voltaram para venda ao chegar saem de novo (recusa depois de receber: a peça volta ao cliente). */
async function desfazerEstoque(tx: Tx, id: string): Promise<string | null> {
  const itens = await tx.select().from(trocaItem).where(and(eq(trocaItem.trocaId, id), eq(trocaItem.voltouEstoque, true)));
  for (const it of itens) {
    if (!it.variacaoId) continue;
    const r = await tx
      .update(variacao)
      .set({ estoque: sql`${variacao.estoque} - ${it.qtd}` })
      .where(and(eq(variacao.id, it.variacaoId), sql`${variacao.estoque} - ${variacao.reservado} >= ${it.qtd}`))
      .returning({ id: variacao.id });
    if (!r.length) return `A peça ${it.nome} que voltou para venda já foi vendida ou reservada. Acerte o estoque antes de recusar.`;
    await tx.update(trocaItem).set({ voltouEstoque: false }).where(eq(trocaItem.id, it.id));
  }
  return null;
}

export async function recusar(id: string, motivo: string, quem: Quem, ctx: Ctx = {}, aviso: Aviso = avisoPorEmail): Promise<Resultado> {
  const m = motivo.trim();
  if (m.length < 5) return { ok: false, erro: "Explique o motivo (o cliente recebe por e-mail)." };
  let falha: string | null = null;
  const r = await db()
    .transaction(async (tx) => {
      const x = await mudar(tx, id, "recusada", quem, m.slice(0, 500), { recusa: m.slice(0, 500) });
      if (!x.ok) return x;
      falha = x.de === "recebida" ? await desfazerEstoque(tx, id) : null;
      if (falha) tx.rollback();
      return x;
    })
    .catch((e: unknown) => {
      if (falha) return { ok: false as const, erro: falha };
      throw e;
    });
  if (!r.ok) return r;
  await registrar({ categoria: "acao", acao: "troca.recusada", descricao: `Recusou a ${numeroTroca(r.t.numero)}`, usuario: quem, alvo: `troca:${id}`, detalhe: { motivo: m.slice(0, 500) }, ip: ctx.ip });
  await avisar(aviso, await emailDaTroca(r.t.pedidoId), `Sobre a ${numeroTroca(r.t.numero)}`, ["Não foi possível aceitar a troca pelo motivo abaixo:", m.slice(0, 500), "Se tiver dúvida, fale com a gente pelo WhatsApp."]);
  return { ok: true };
}

export type Conclusao =
  | { resolucao: "troca"; substitutas: Record<string, string> }
  | { resolucao: "vale"; creditoCentavos: number }
  /** `noCartao`: a Rede devolve agora no cartão do pedido; sem ele, o estorno foi feito por fora e marcado */
  | { resolucao: "estorno"; creditoCentavos: number; estornoFeito: boolean; noCartao?: boolean };

/**
 * Conclui: troca (manda outra variação do mesmo produto; sem ERP, baixa o estoque dela aqui),
 * vale (cupom de valor, uso único, 1 ano; o saldo de uma compra menor vira um vale novo) ou estorno (feito na Rede/banco e marcado aqui até os
 * Passos 17 e 18 fazerem sozinhos). Vale e estorno vão até o valor pago pelas peças.
 */
export async function concluir(id: string, c: Conclusao, quem: Quem, ctx: Ctx = {}, aviso: Aviso = avisoPorEmail): Promise<Resultado<{ cupom?: string }>> {
  let falha: string | null = null;
  // estorno no cartão: confere a troca, a Rede devolve e só então a troca é concluída
  let pelaRede: string | null = null;
  if (c.resolucao === "estorno" && c.noCartao) {
    const [t] = await db().select().from(troca).where(eq(troca.id, id));
    if (!t) return { ok: false, erro: "Troca não encontrada." };
    if (!podeMudar(t.status as StatusTroca, "concluida")) return { ok: false, erro: `A troca está ${ROTULO_STATUS_TROCA[t.status as StatusTroca].toLowerCase()}: não dá para concluir.` };
    const credito = Math.round(c.creditoCentavos);
    if (credito <= 0 || credito > t.valorCentavos) return { ok: false, erro: `O valor precisa ser de R$ 0,01 até ${reais(t.valorCentavos)} (o que foi pago pelas peças).` };
    const e = await estornarNoCartao(t.pedidoId, credito, `devolução da ${numeroTroca(t.numero)}`, quem);
    if (!e.ok) return e;
    pelaRede = e.final;
  }
  const r = await db()
    .transaction(async (tx) => {
      const [atual] = await tx.select().from(troca).where(eq(troca.id, id)).for("update");
      if (!atual) return { ok: false as const, erro: "Troca não encontrada." };
      const credito = c.resolucao === "troca" ? null : Math.round(c.creditoCentavos);
      if (credito !== null && (credito <= 0 || credito > atual.valorCentavos)) return { ok: false as const, erro: `O valor precisa ser de R$ 0,01 até ${reais(atual.valorCentavos)} (o que foi pago pelas peças).` };
      if (c.resolucao === "estorno" && !c.estornoFeito && !pelaRede) return { ok: false as const, erro: "Faça o estorno na Rede (cartão) ou no banco (Pix) e marque que o dinheiro já voltou." };
      let cupomId: string | null = null;
      let codigo: string | undefined;
      const obs: string[] = [];
      if (c.resolucao === "troca") {
        const itens = await tx.select({ item: trocaItem, produtoId: variacao.produtoId }).from(trocaItem).leftJoin(variacao, eq(variacao.id, trocaItem.variacaoId)).where(eq(trocaItem.trocaId, id));
        for (const { item, produtoId } of itens) {
          const subId = c.substitutas[item.id];
          if (!subId) {
            falha = `Escolha a peça que vai no lugar de ${item.nome}.`;
            tx.rollback();
          }
          const [v] = await tx
            .select({ id: variacao.id, produtoId: variacao.produtoId, tamanho: variacao.tamanho, cor: variacao.cor, aro: variacao.aro, sku: variacao.sku, erp: sql<boolean>`${variacao.codigoErp} is not null`, livre: sql<number>`(${variacao.estoque} - ${variacao.reservado})::int` })
            .from(variacao)
            .where(eq(variacao.id, subId))
            .for("update");
          if (!v || v.produtoId !== produtoId) {
            falha = `A peça escolhida para ${item.nome} não é do mesmo produto. Para outro produto, use vale-compra.`;
            tx.rollback();
          }
          if (!v.erp) {
            if (v.livre < item.qtd) {
              falha = `Não há estoque da peça escolhida para ${item.nome}.`;
              tx.rollback();
            }
            await tx
              .update(variacao)
              .set({ estoque: sql`${variacao.estoque} - ${item.qtd}` })
              .where(eq(variacao.id, v.id));
          }
          const texto = [v.tamanho, v.cor, v.aro && `aro ${v.aro}`].filter(Boolean).join(" · ") || v.sku;
          await tx.update(trocaItem).set({ substitutaId: v.id, substitutaTexto: texto }).where(eq(trocaItem.id, item.id));
          obs.push(`${item.nome}: vai ${texto}${v.erp ? " (lançar a saída na Bruning)" : ""}`);
        }
      } else if (c.resolucao === "vale") {
        for (let i = 0; i < 5 && !cupomId; i++) {
          codigo = codigoVale();
          const [novo] = await tx
            .insert(cupom)
            .values({ codigo, descricao: `Vale-compra da ${numeroTroca(atual.numero)}`, tipo: "valor", valor: credito!, limiteUsos: 1, vale: true, fim: new Date(Date.now() + VALE_VALIDADE_DIAS * 86_400_000) })
            .onConflictDoNothing({ target: cupom.codigo })
            .returning({ id: cupom.id });
          cupomId = novo?.id ?? null;
        }
        if (!cupomId) return { ok: false as const, erro: "Não foi possível gerar o código do vale. Tente de novo." };
        obs.push(`Vale ${codigo} de ${reais(credito!)}`);
      } else {
        obs.push(pelaRede ? `Estorno de ${reais(credito!)} no cartão (final ${pelaRede}) pela Rede` : `Estorno de ${reais(credito!)} feito (marcado no painel)`);
      }
      const m = await mudar(tx, id, "concluida", quem, obs.join("; ").slice(0, 500), { resolucao: c.resolucao, creditoCentavos: credito, cupomId });
      if (!m.ok) return m;
      return { ok: true as const, t: m.t, credito, codigo };
    })
    .catch((e: unknown) => {
      if (falha) return { ok: false as const, erro: falha };
      throw e;
    });
  // a Rede já devolveu, mas a troca mudou no meio: a equipe confere (o estorno está no histórico do pedido)
  if (!r.ok && pelaRede) return { ok: false, erro: `O estorno foi feito no cartão pela Rede, mas a troca não foi concluída: ${r.erro} Confira antes de estornar de novo.` };
  if (!r.ok) return r;
  const nome = numeroTroca(r.t.numero);
  await registrar({ categoria: "acao", acao: "troca.concluida", descricao: `Concluiu a ${nome}: ${ROTULO_RESOLUCAO[c.resolucao].toLowerCase()}${r.credito ? ` de ${reais(r.credito)}` : ""}`, usuario: quem, alvo: `troca:${id}`, ip: ctx.ip });
  if (c.resolucao === "estorno") await registrar({ categoria: "acao", acao: "troca.estorno", descricao: pelaRede ? `Estornou ${reais(r.credito!)} da ${nome} no cartão, pela Rede` : `Marcou o estorno de ${reais(r.credito!)} da ${nome} como feito`, usuario: quem, alvo: `troca:${id}`, ip: ctx.ip });
  const texto =
    c.resolucao === "troca"
      ? ["A peça nova vai para o endereço do pedido. Você recebe o código de rastreio quando ela sair."]
      : c.resolucao === "vale"
        ? [`Seu vale-compra é ${r.codigo}, de ${reais(r.credito!)}. Use no carrinho em até ${VALE_VALIDADE_DIAS / 365} ano. Se a compra for menor, o que sobrar vira um vale novo.`]
        : [`Devolvemos ${reais(r.credito!)}. No cartão, o valor aparece na fatura em até duas faturas; no Pix, na conta usada para pagar.`];
  await avisar(aviso, await emailDaTroca(r.t.pedidoId), `${nome} concluída`, texto);
  return { ok: true, cupom: r.codigo };
}

/* ---------------------------------------------------------------- área do cliente */

export async function minhasTrocas(clienteId: string) {
  const linhas = await db()
    .select({
      id: troca.id,
      numero: troca.numero,
      tipo: troca.tipo,
      motivo: troca.motivo,
      status: troca.status,
      resolucao: troca.resolucao,
      reversa: troca.reversa,
      recusa: troca.recusa,
      creditoCentavos: troca.creditoCentavos,
      criadoEm: troca.criadoEm,
      pedidoNumero: pedido.numero,
      cupom: cupom.codigo,
      itens: sql<string>`(select string_agg(${trocaItem.nome}, ' + ') from ${trocaItem} where ${trocaItem.trocaId} = "troca"."id")`,
    })
    .from(troca)
    .innerJoin(pedido, eq(pedido.id, troca.pedidoId))
    .leftJoin(cupom, eq(cupom.id, troca.cupomId))
    .where(eq(troca.clienteId, clienteId))
    .orderBy(desc(troca.criadoEm))
    .limit(100);
  return linhas.map((l) => ({ ...l, status: l.status as StatusTroca, tipo: l.tipo as TipoTroca, resolucao: l.resolucao as Resolucao | null, itens: l.itens ?? "" }));
}

/** Números dos pedidos do cliente que aceitam troca pela área (para o botão em Meus pedidos). */
export async function pedidosTrocaveis(clienteId: string, numeros: number[]) {
  if (!numeros.length) return new Set<number>();
  const ps = await db()
    .select({ numero: pedido.numero, status: pedido.status, criadoEm: pedido.criadoEm })
    .from(pedido)
    .where(and(eq(pedido.clienteId, clienteId), inArray(pedido.numero, numeros), or(eq(pedido.status, "enviado"), eq(pedido.status, "entregue"))));
  return new Set(ps.filter((p) => clientePodePedir(p.status, diasDesde(p.criadoEm))).map((p) => p.numero));
}
