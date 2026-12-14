/*
 * Pix pela Rede no pedido (Passo 18). Fluxo:
 * 1. A página do pedido pede o QR: reaproveita o que ainda vale ou gera outro na Rede (vence 2 min antes
 *    da reserva do pedido, para a consulta ver o pagamento antes de o pedido expirar).
 * 2. O pagamento é visto por três caminhos, que sempre CONSULTAM a Rede antes de marcar pago:
 *    a página (a cada poucos segundos), o aviso da Rede (webhook) e a rotina de cada minuto.
 * 3. Pago → o pedido passa pelo antifraude (confirmarPagamento): "Pago" ou "Em análise".
 * 4. Pix pago com o pedido já cancelado (pagou depois do prazo) ou com outro Pix já pago: o pedido fica
 *    com estorno pendente e a equipe devolve (TODO(confirmar): estorno do Pix pela API da Rede).
 * 5. Pix + cartão (Passo 19): com o cartão autorizado, o QR é do resto do pedido e leva o grupo da cobrança
 *    no cartão. Pago → a cobrança fecha (avaliarCobranca): antifraude e captura do cartão.
 * Nenhum dado pessoal vai para o log; só códigos, status e valores.
 */
import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { banco, schema } from "@/db";
import { confirmarPagamento } from "@/modules/pedidos/repositorio";
import { cobrarPix, consultarPix } from "./rede";
import { avaliarCobranca } from "./repositorio";
import { configRede, limitador, redeConfigurada } from "./regras";
import { INTERVALO_CONSULTA_MS, MAX_PIX_POR_PEDIDO, pixLigado, referenciaPix, validadeDoQr } from "./pix-regras";

const { pedido, pagamento, pagamentoPix, pedidoHistorico, integracaoLog } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

type Pix = typeof pagamentoPix.$inferSelect;

export const pixDisponivel = () => pixLigado() && redeConfigurada(configRede());
const INDISPONIVEL = "O Pix está indisponível no momento. Fale com a gente no WhatsApp que finalizamos por lá.";
const reaisTexto = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

async function log(pedidoId: string, operacao: string, resultado: "ok" | "aviso" | "erro", mensagem: string, ms?: number) {
  await db().insert(integracaoLog).values({ servico: "rede", operacao, pedidoId, resultado, mensagem: mensagem.slice(0, 300), ms: ms ?? null });
}

async function historico(pedidoId: string, motivo: string) {
  const [p] = await db().select({ status: pedido.status }).from(pedido).where(eq(pedido.id, pedidoId));
  if (p) await db().insert(pedidoHistorico).values({ pedidoId, de: p.status, para: p.status, motivo: motivo.slice(0, 500), quem: "Rede" });
}

const porIp = limitador();

export type QrPix = { copiaECola: string; venceEm: string; valorCentavos: number };
export type ResultadoPix = { ok: true; qr: QrPix } | { ok: true; pago: true } | { ok: false; erro: string };

const qrDe = (x: Pix): QrPix => ({ copiaECola: x.copiaECola!, venceEm: x.venceEm.toISOString(), valorCentavos: x.valorCentavos });

/** O QR do pedido: o que ainda vale ou um novo, gerado na Rede. */
export async function gerarPix(token: string, ctx: { ip?: string } = {}, agora = new Date()): Promise<ResultadoPix> {
  if (!pixDisponivel()) return { ok: false, erro: INDISPONIVEL };
  const preparo = await db().transaction(async (tx) => {
    const [p] = await tx
      .select({ id: pedido.id, numero: pedido.numero, status: pedido.status, forma: pedido.formaPagamento, total: pedido.totalCentavos, expiraEm: pedido.expiraEm })
      .from(pedido)
      .where(eq(pedido.token, token))
      .for("update");
    if (!p) return { ok: false as const, erro: "Pedido não encontrado." };
    if (p.status !== "aguardando_pagamento") return { ok: false as const, erro: "Este pedido não está aguardando pagamento." };
    // valor e grupo: o pedido todo no Pix, ou o resto de um Pix + cartão com o cartão já autorizado
    let valor = p.total;
    let grupo: string | null = null;
    if (p.forma === "cartao") {
      const [c] = await tx
        .select({ grupo: pagamento.grupo, pixCentavos: pagamento.pixCentavos })
        .from(pagamento)
        .where(eq(pagamento.pedidoId, p.id))
        .orderBy(desc(pagamento.criadoEm))
        .limit(1);
      const partes = c?.pixCentavos ? await tx.select({ status: pagamento.status }).from(pagamento).where(eq(pagamento.grupo, c.grupo)) : [];
      if (!c?.pixCentavos || !partes.every((x) => x.status === "autorizado")) return { ok: false as const, erro: "Este pedido não é pago com Pix." };
      valor = c.pixCentavos;
      grupo = c.grupo;
    } else if (p.forma !== "pix" || p.total <= 0) return { ok: false as const, erro: "Este pedido não é pago com Pix." };
    const todos = await tx.select().from(pagamentoPix).where(eq(pagamentoPix.pedidoId, p.id)).orderBy(desc(pagamentoPix.criadoEm));
    const anteriores = todos.filter((a) => a.grupo === grupo);
    if (anteriores.some((a) => a.status === "pago")) return { ok: true as const, pago: true as const };
    const vale = anteriores.find((a) => a.status === "pendente" && a.copiaECola && a.venceEm.getTime() - agora.getTime() > 60_000);
    if (vale) return { ok: true as const, existente: vale };
    // outro processo gerando agora (dois cliques, duas abas)
    if (anteriores.some((a) => a.status === "gerando" && agora.getTime() - a.criadoEm.getTime() < 60_000)) return { ok: true as const, ocupado: p.id };
    if (todos.length >= MAX_PIX_POR_PEDIDO) return { ok: false as const, erro: "Limite de QR Codes neste pedido. Fale com a gente no WhatsApp." };
    const venceEm = validadeDoQr(p.expiraEm, agora);
    if (!venceEm) return { ok: false as const, erro: "O prazo deste pedido está acabando. Faça o pedido de novo para pagar com Pix." };
    if (ctx.ip && porIp(ctx.ip)) return { ok: false as const, erro: "Muitas tentativas. Aguarde alguns minutos e tente de novo." };
    const [novo] = await tx
      .insert(pagamentoPix)
      .values({ pedidoId: p.id, referencia: referenciaPix(p.numero, todos.length + 1), grupo, valorCentavos: valor, venceEm })
      .returning();
    return { ok: true as const, novo };
  });
  if (!preparo.ok) return preparo;
  if ("pago" in preparo) return { ok: true, pago: true };
  if ("ocupado" in preparo) return esperarOutro(preparo.ocupado!);
  if ("existente" in preparo) return { ok: true, qr: qrDe(preparo.existente!) };

  const x = preparo.novo;
  const inicio = Date.now();
  const r = await cobrarPix(x.referencia, x.valorCentavos, x.venceEm);
  const ms = Date.now() - inicio;
  if (!r.ok) {
    await db()
      .update(pagamentoPix)
      .set({ status: "erro", tid: r.tid || null, codigoRetorno: r.codigo || null, mensagemRetorno: r.mensagem, atualizadoEm: new Date() })
      .where(eq(pagamentoPix.id, x.id));
    await log(x.pedidoId, "pix", "erro", `QR não gerado (código ${r.codigo || "-"}: ${r.mensagem.slice(0, 120)})`, ms);
    if (r.erroConfig) console.log(JSON.stringify({ nivel: "erro", evento: "rede.pix_configuracao", codigo: r.codigo || null }));
    return { ok: false, erro: r.erroConfig ? INDISPONIVEL : "Não conseguimos gerar o Pix agora. Tente de novo em instantes." };
  }
  const [pronto] = await db()
    .update(pagamentoPix)
    .set({ status: "pendente", tid: r.tid, copiaECola: r.copiaECola, codigoRetorno: r.codigo, atualizadoEm: new Date() })
    .where(eq(pagamentoPix.id, x.id))
    .returning();
  await log(x.pedidoId, "pix", "ok", `QR gerado (${reaisTexto(x.valorCentavos)}, vence ${x.venceEm.toISOString()})`, ms);
  return { ok: true, qr: qrDe(pronto) };
}

/** Outro pedido de QR do mesmo pedido está na Rede agora: espera ele terminar e devolve o mesmo QR. */
async function esperarOutro(pedidoId: string): Promise<ResultadoPix> {
  for (let i = 0; i < 20; i++) {
    await new Promise((ok) => setTimeout(ok, 1_000));
    const [x] = await db().select().from(pagamentoPix).where(eq(pagamentoPix.pedidoId, pedidoId)).orderBy(desc(pagamentoPix.criadoEm)).limit(1);
    if (x?.status === "pendente" && x.copiaECola) return { ok: true, qr: qrDe(x) };
    if (x?.status === "pago") return { ok: true, pago: true };
    if (x && x.status !== "gerando") break;
  }
  return { ok: false, erro: "Não conseguimos gerar o Pix agora. Tente de novo em instantes." };
}

/**
 * Confere uma cobrança na Rede e aplica o resultado. `forcar` ignora o intervalo mínimo entre consultas
 * (aviso da Rede). Nunca lança por causa da Rede.
 */
export async function conferirPix(id: string, o: { forcar?: boolean; agora?: Date } = {}): Promise<void> {
  const agora = o.agora ?? new Date();
  // reserva a vez: só um processo consulta a mesma cobrança por vez
  const limite = new Date(agora.getTime() - (o.forcar ? 0 : INTERVALO_CONSULTA_MS));
  const [x] = await db()
    .update(pagamentoPix)
    .set({ consultadoEm: agora })
    .where(and(eq(pagamentoPix.id, id), inArray(pagamentoPix.status, ["pendente", "expirado"]), or(isNull(pagamentoPix.consultadoEm), lt(pagamentoPix.consultadoEm, limite))))
    .returning();
  if (!x?.tid) return;
  const inicio = Date.now();
  const c = await consultarPix(x.tid);
  const ms = Date.now() - inicio;
  if ("erro" in c) {
    await log(x.pedidoId, "pix_consulta", "erro", c.erro, ms);
    return;
  }
  if (c.status === "pago") return marcarPago(x, c.pagadorDocumento, c.codigo);
  if (x.status !== "pendente") return;
  // vencido pela Rede, cancelado, ou ainda "pendente" 5 min depois do vencimento (ninguém paga mais)
  const venceu = c.status === "expirado" || (c.status === "pendente" && agora.getTime() > x.venceEm.getTime() + 5 * 60_000);
  if (c.status === "cancelado" || venceu) {
    const [mudou] = await db()
      .update(pagamentoPix)
      .set({ status: c.status === "cancelado" ? "cancelado" : "expirado", codigoRetorno: c.codigo || null, mensagemRetorno: c.mensagem || null, atualizadoEm: new Date() })
      .where(and(eq(pagamentoPix.id, x.id), eq(pagamentoPix.status, "pendente")))
      .returning({ id: pagamentoPix.id });
    if (mudou) await log(x.pedidoId, "pix_consulta", "aviso", `QR ${c.status === "cancelado" ? "cancelado" : "vencido"} sem pagamento (código ${c.codigo || "-"})`, ms);
  }
}

/** Pix pago na Rede: grava (só um processo vence) e confirma o pedido pelo antifraude. */
async function marcarPago(x: Pix, pagadorDocumento: string | null, codigo: string) {
  const [ganhou] = await db()
    .update(pagamentoPix)
    .set({ status: "pago", pagoEm: new Date(), pagadorDocumento, codigoRetorno: codigo || null, atualizadoEm: new Date() })
    .where(and(eq(pagamentoPix.id, x.id), inArray(pagamentoPix.status, ["pendente", "expirado"])))
    .returning({ id: pagamentoPix.id });
  if (!ganhou) return;
  await log(x.pedidoId, "pix_consulta", "ok", `Pix pago (${reaisTexto(x.valorCentavos)})`);
  const pagos = await db().select({ n: count() }).from(pagamentoPix).where(and(eq(pagamentoPix.pedidoId, x.pedidoId), eq(pagamentoPix.status, "pago")));
  let c: { ok: boolean } | null = null;
  if (pagos[0].n === 1) {
    if (x.grupo) {
      // Pix + cartão: fecha a cobrança (antifraude e captura do cartão). Cartão já cancelado ou pedido
      // fora de "aguardando pagamento" → este Pix volta para o cliente.
      const r = await avaliarCobranca(x.grupo);
      c = { ok: r.ok && (r.status === "pago" || r.status === "em_analise") };
    } else c = await confirmarPagamento(x.pedidoId, `Pix pago na Rede (${reaisTexto(x.valorCentavos)}, TID ${x.tid})`, { tipo: "sistema" });
  }
  if (c?.ok) return;
  // pagou depois do prazo (pedido cancelado) ou pagou duas vezes: o dinheiro volta para o cliente
  await db().update(pedido).set({ estorno: "pendente", atualizadoEm: new Date() }).where(and(eq(pedido.id, x.pedidoId), isNull(pedido.estorno)));
  await historico(
    x.pedidoId,
    c
      ? `Pix de ${reaisTexto(x.valorCentavos)} pago depois de o pedido sair de "aguardando pagamento" (TID ${x.tid}). Devolva o valor ao cliente e marque o estorno como feito.`
      : `Segundo Pix pago neste pedido (${reaisTexto(x.valorCentavos)}, TID ${x.tid}). Devolva este valor ao cliente e marque o estorno como feito.`,
  );
  console.log(JSON.stringify({ nivel: "erro", evento: "rede.pix_pago_fora_do_prazo" }));
}

/** A página do pedido confere o Pix em aberto e diz o que mostrar. */
export async function conferirPixDoPedido(token: string): Promise<"pago" | "aguardando" | "vencido"> {
  const [p] = await db().select({ id: pedido.id, status: pedido.status }).from(pedido).where(eq(pedido.token, token));
  if (!p) return "vencido";
  if (p.status !== "aguardando_pagamento") return "pago";
  const abertos = await db()
    .select({ id: pagamentoPix.id })
    .from(pagamentoPix)
    .where(and(eq(pagamentoPix.pedidoId, p.id), eq(pagamentoPix.status, "pendente")));
  for (const a of abertos) await conferirPix(a.id);
  const [depois] = await db().select({ status: pedido.status }).from(pedido).where(eq(pedido.id, p.id));
  if (depois?.status !== "aguardando_pagamento") return "pago";
  const [ainda] = await db()
    .select({ id: pagamentoPix.id })
    .from(pagamentoPix)
    .where(and(eq(pagamentoPix.pedidoId, p.id), eq(pagamentoPix.status, "pendente")))
    .limit(1);
  return ainda ? "aguardando" : "vencido";
}

/** Aviso da Rede (webhook): só diz QUAL cobrança mudou. O resultado vem da consulta. */
export async function avisoDaRede(tid: string): Promise<boolean> {
  const [x] = await db().select({ id: pagamentoPix.id }).from(pagamentoPix).where(eq(pagamentoPix.tid, tid));
  if (!x) return false;
  await conferirPix(x.id, { forcar: true });
  return true;
}

/** Rotina de cada minuto: QR em aberto (pagamento sem aviso) e geração que caiu no meio. */
export async function rotinaPix(agora = new Date()) {
  if (!pixDisponivel()) return;
  await db()
    .update(pagamentoPix)
    .set({ status: "erro", mensagemRetorno: "Geração interrompida", atualizadoEm: agora })
    .where(and(eq(pagamentoPix.status, "gerando"), lt(pagamentoPix.criadoEm, new Date(agora.getTime() - 5 * 60_000))));
  const abertos = await db()
    .select({ id: pagamentoPix.id })
    .from(pagamentoPix)
    .where(and(eq(pagamentoPix.status, "pendente"), or(isNull(pagamentoPix.consultadoEm), lt(pagamentoPix.consultadoEm, new Date(agora.getTime() - 50_000)))))
    .orderBy(asc(pagamentoPix.criadoEm))
    .limit(50);
  for (const a of abertos) await conferirPix(a.id, { agora });
}

/** Cobranças Pix do pedido para o painel: status, TID e valores (nada do pagador). */
export async function pixDoPedido(pedidoId: string) {
  return db()
    .select({ id: pagamentoPix.id, referencia: pagamentoPix.referencia, grupo: pagamentoPix.grupo, status: pagamentoPix.status, valorCentavos: pagamentoPix.valorCentavos, tid: pagamentoPix.tid, venceEm: pagamentoPix.venceEm, pagoEm: pagamentoPix.pagoEm, codigoRetorno: pagamentoPix.codigoRetorno, mensagemRetorno: pagamentoPix.mensagemRetorno, criadoEm: pagamentoPix.criadoEm })
    .from(pagamentoPix)
    .where(eq(pagamentoPix.pedidoId, pedidoId))
    .orderBy(asc(pagamentoPix.criadoEm));
}
