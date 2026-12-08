/*
 * CRM NX no banco (Passo 26). A loja chama a API Z-PRO da NX:
 * - leads do site (pop-up, rodapé, avise-me) viram oportunidade aberta na etapa de lead;
 * - pedidos pagos viram oportunidade ganha na etapa de venda, com o valor e os itens.
 * Os dois levam a tag do site no contato. Sem WhatsApp, não vai (o CRM identifica pelo número).
 * Cada chamada vai para integracao_log (servico "nx_crm"), sem nome, e-mail, telefone nem token.
 * Só roda com NX_CRM_LIGADO=1 e a configuração completa (ver .env.example).
 */
import "server-only";
import { and, asc, desc, eq, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { postarNx } from "./cliente";
import { configCrm, oportunidadeDaVenda, oportunidadeDoLead, proximaTentativaCrm, type Oportunidade } from "./regras";

const { lead, pedido, pedidoItem, usuario, crmVenda, integracaoLog } = schema;

/** "Até agora" pelo maior relógio (app ou banco): a fila grava com now() do banco logo antes de ler. */
const ateAgora = (agora: Date) => sql`greatest(now(), ${agora.toISOString()}::timestamptz)`;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}
type Quem = Pick<UsuarioSessao, "id" | "nome">;

/** Pedidos nestes status já foram pagos e aprovados no antifraude. */
const STATUS_VENDIDO = ["pago", "em_separacao", "faturado", "autorizado", "enviado", "entregue"] as const;
/** Pedido pago há mais tempo que isso não entra na fila (evita mandar o histórico todo ao ligar). */
const DIAS_FILA_VENDA = 30;
const POR_RODADA = 20;
const ORIGEM: Record<string, string> = { popup: "pop-up", rodape: "rodapé", avise_me: "avise-me", outro: "outro" };

type EntradaLog = { operacao: "lead" | "venda"; resultado: "ok" | "aviso" | "erro"; mensagem: string; pedidoId?: string | null; ms?: number | null; quem?: string; detalhe?: Record<string, unknown> };

async function registrarLog(e: EntradaLog) {
  try {
    await db()
      .insert(integracaoLog)
      .values({ servico: "nx_crm", operacao: e.operacao, resultado: e.resultado, mensagem: e.mensagem.slice(0, 300), pedidoId: e.pedidoId ?? null, detalhe: e.detalhe ?? null, ms: e.ms ?? null, quem: e.quem ?? "sistema" });
  } catch (err) {
    console.log(JSON.stringify({ nivel: "erro", evento: "nx_crm.log_falhou", motivo: (err as Error).message }));
  }
  if (e.resultado === "erro") console.log(JSON.stringify({ nivel: "aviso", evento: `nx_crm.${e.operacao}_erro`, msg: e.mensagem.slice(0, 300) }));
}

/** Cria a oportunidade e põe a tag do site no contato. Tag que falha não desfaz o envio (vira aviso). */
async function enviarOportunidade(op: Oportunidade) {
  const r = await postarNx("createOpportunity", op);
  if (!r.ok) return r;
  const tag = configCrm().tagSiteId;
  let avisoTag: string | null = null;
  if (tag) {
    const t = await postarNx("addTagContact", { number: op.number, tagId: tag });
    if (!t.ok) avisoTag = `tag do site não aplicada (${t.erro})`;
  }
  return { ok: true as const, id: r.id, avisoTag, ms: r.ms };
}

/* ---------------------------------------------------------------- leads */

export async function enviarLead(leadId: string, quem = "sistema"): Promise<{ ok: boolean; situacao: string }> {
  const [l] = await db().select().from(lead).where(eq(lead.id, leadId)).limit(1);
  if (!l) return { ok: false, situacao: "inexistente" };
  if (l.crmStatus === "enviado" || l.crmStatus === "ignorado") return { ok: true, situacao: l.crmStatus };
  const agora = new Date();
  const m = oportunidadeDoLead(l, configCrm());
  if (!m.ok) {
    await db().update(lead).set({ crmStatus: "ignorado", crmErro: m.motivo, crmProximaTentativa: null, atualizadoEm: agora }).where(eq(lead.id, leadId));
    return { ok: true, situacao: "ignorado" };
  }
  const r = await enviarOportunidade(m.oportunidade);
  const tentativas = l.crmTentativas + 1;
  if (!r.ok) {
    await db()
      .update(lead)
      .set({ crmStatus: "erro", crmErro: r.erro, crmTentativas: tentativas, crmProximaTentativa: r.tentarDeNovo ? proximaTentativaCrm(tentativas, agora) : null, atualizadoEm: agora })
      .where(eq(lead.id, leadId));
    await registrarLog({ operacao: "lead", resultado: "erro", mensagem: `Lead (${ORIGEM[l.origem] ?? l.origem}): ${r.erro}`, ms: r.ms, quem, detalhe: { tentativas } });
    return { ok: false, situacao: "erro" };
  }
  await db().update(lead).set({ crmStatus: "enviado", crmErro: r.avisoTag, crmEnviadoEm: agora, crmTentativas: tentativas, crmProximaTentativa: null, atualizadoEm: agora }).where(eq(lead.id, leadId));
  await registrarLog({
    operacao: "lead",
    resultado: r.avisoTag ? "aviso" : "ok",
    mensagem: `Lead (${ORIGEM[l.origem] ?? l.origem}) enviado ao CRM NX${r.id ? ` (oportunidade ${r.id})` : ""}${r.avisoTag ? `; ${r.avisoTag}` : ""}`,
    ms: r.ms,
    quem,
  });
  return { ok: true, situacao: "enviado" };
}

export async function enviarLeadsPendentes(agora = new Date()) {
  const vez = await db()
    .select({ id: lead.id })
    .from(lead)
    .where(and(inArray(lead.crmStatus, ["pendente", "erro"]), lte(lead.crmProximaTentativa, ateAgora(agora))))
    .orderBy(asc(lead.criadoEm))
    .limit(POR_RODADA);
  let enviados = 0;
  let erros = 0;
  for (const v of vez) {
    const r = await enviarLead(v.id);
    if (r.situacao === "enviado") enviados++;
    else if (!r.ok) erros++;
  }
  return { enviados, erros };
}

/* ---------------------------------------------------------------- vendas */

/** Põe na fila os pedidos pagos (nos últimos 30 dias) que ainda não foram para o CRM. */
export async function enfileirarVendasCrm(agora = new Date()) {
  const desde = new Date(agora.getTime() - DIAS_FILA_VENDA * 86_400_000).toISOString();
  const status = sql.join(
    STATUS_VENDIDO.map((s) => sql`${s}`),
    sql`, `,
  );
  const r = await db().execute(sql`
    insert into "crm_venda" ("pedido_id")
    select "pedido"."id" from "pedido"
    where "pedido"."status" in (${status})
      and "pedido"."pago_em" >= ${desde}
      and not exists (select 1 from "crm_venda" c where c."pedido_id" = "pedido"."id")
    on conflict do nothing`);
  return (r as unknown as { count?: number }).count ?? 0;
}

export async function enviarVendaCrm(pedidoId: string, quem = "sistema"): Promise<{ ok: boolean; situacao: string }> {
  const [fila] = await db().select().from(crmVenda).where(eq(crmVenda.pedidoId, pedidoId)).limit(1);
  if (!fila) return { ok: false, situacao: "fora_da_fila" };
  if (fila.situacao === "enviado" || fila.situacao === "ignorado") return { ok: true, situacao: fila.situacao };
  const [p] = await db()
    .select({
      numero: pedido.numero,
      canal: pedido.canal,
      contato: pedido.contato,
      totalCentavos: pedido.totalCentavos,
      pagoEm: pedido.pagoEm,
      criadoEm: pedido.criadoEm,
      formaPagamento: pedido.formaPagamento,
      parcelas: pedido.parcelas,
      cupomCodigo: pedido.cupomCodigo,
      vendedor: usuario.nome,
    })
    .from(pedido)
    .leftJoin(usuario, eq(usuario.id, pedido.vendedorId))
    .where(eq(pedido.id, pedidoId))
    .limit(1);
  if (!p) return { ok: false, situacao: "inexistente" };
  const itens = await db().select({ nome: pedidoItem.nome, variacaoTexto: pedidoItem.variacaoTexto, qtd: pedidoItem.qtd }).from(pedidoItem).where(eq(pedidoItem.pedidoId, pedidoId)).orderBy(asc(pedidoItem.nome));
  const agora = new Date();
  const alvo = `Pedido #${p.numero}`;
  const m = oportunidadeDaVenda({ ...p, pagoEm: p.pagoEm ?? p.criadoEm, formaPagamento: p.formaPagamento ?? "", parcelas: p.parcelas ?? 1, itens }, configCrm());
  const marcar = (s: Partial<typeof crmVenda.$inferInsert>) =>
    db()
      .update(crmVenda)
      .set({ ...s, atualizadoEm: agora })
      .where(eq(crmVenda.pedidoId, pedidoId));
  if (!m.ok) {
    await marcar({ situacao: "ignorado", ultimoErro: m.motivo, proximaTentativa: null });
    await registrarLog({ operacao: "venda", resultado: "aviso", mensagem: `${alvo}: ${m.motivo}`, pedidoId, quem });
    return { ok: true, situacao: "ignorado" };
  }
  const r = await enviarOportunidade(m.oportunidade);
  const tentativas = fila.tentativas + 1;
  if (!r.ok) {
    await marcar({ situacao: "erro", ultimoErro: r.erro, tentativas, proximaTentativa: r.tentarDeNovo ? proximaTentativaCrm(tentativas, agora) : null });
    await registrarLog({ operacao: "venda", resultado: "erro", mensagem: `${alvo}: ${r.erro}`, pedidoId, ms: r.ms, quem, detalhe: { tentativas } });
    return { ok: false, situacao: "erro" };
  }
  await marcar({ situacao: "enviado", oportunidadeId: r.id, ultimoErro: r.avisoTag, tentativas, enviadoEm: agora, proximaTentativa: null });
  await registrarLog({
    operacao: "venda",
    resultado: r.avisoTag ? "aviso" : "ok",
    mensagem: `${alvo} enviado ao CRM NX como venda${r.id ? ` (oportunidade ${r.id})` : ""}${r.avisoTag ? `; ${r.avisoTag}` : ""}`,
    pedidoId,
    ms: r.ms,
    quem,
  });
  return { ok: true, situacao: "enviado" };
}

export async function enviarVendasCrmPendentes(agora = new Date()) {
  await enfileirarVendasCrm(agora);
  const vez = await db()
    .select({ pedidoId: crmVenda.pedidoId })
    .from(crmVenda)
    .where(and(inArray(crmVenda.situacao, ["pendente", "erro"]), lte(crmVenda.proximaTentativa, ateAgora(agora))))
    .orderBy(asc(crmVenda.criadoEm))
    .limit(POR_RODADA);
  let enviados = 0;
  let erros = 0;
  for (const v of vez) {
    const r = await enviarVendaCrm(v.pedidoId);
    if (r.situacao === "enviado") enviados++;
    else if (!r.ok) erros++;
  }
  return { enviados, erros };
}

/* ---------------------------------------------------------------- rotina e painel */

let rodando = false;

/** Chamado a cada minuto. Sem NX_CRM_LIGADO=1 e configuração completa, não faz nada. */
export async function rotinaCrm(agora = new Date()) {
  if (rodando || !configCrm().ligado) return null;
  rodando = true;
  try {
    const leads = await enviarLeadsPendentes(agora);
    const vendas = await enviarVendasCrmPendentes(agora);
    return { leads, vendas };
  } finally {
    rodando = false;
  }
}

/** Botão do painel: devolve à fila o que deu erro (inclusive o que parou depois de 5 tentativas) e envia. */
export async function reenviarCrm(u: Quem, ctx: Contexto) {
  const cfg = configCrm();
  if (!cfg.ligado) return { ok: false as const, erro: cfg.falta.length ? `Falta configurar: ${cfg.falta.join(", ")}.` : "O envio ao CRM NX está desligado (NX_CRM_LIGADO)." };
  const agora = new Date();
  await db().update(lead).set({ crmProximaTentativa: agora }).where(eq(lead.crmStatus, "erro"));
  await db().update(crmVenda).set({ proximaTentativa: agora }).where(eq(crmVenda.situacao, "erro"));
  await registrar({ categoria: "acao", acao: "integracao.crm_reenviar", descricao: "Pediu o envio ao CRM NX agora (leads e vendas com erro voltam para a fila)", usuario: u, ip: ctx.ip });
  const leads = await enviarLeadsPendentes(agora);
  const vendas = await enviarVendasCrmPendentes(agora);
  return { ok: true as const, leads, vendas };
}

const contar = (linhas: { s: string; n: number }[]) => Object.fromEntries(linhas.map((l) => [l.s, l.n])) as Record<string, number>;

/** Card do CRM NX na tela Integrações. */
export async function painelCrm() {
  const cfg = configCrm();
  const desde24h = new Date(Date.now() - 86_400_000);
  const [leads, vendas, log, erros24h] = await Promise.all([
    db().select({ s: lead.crmStatus, n: sql<number>`count(*)`.mapWith(Number) }).from(lead).groupBy(lead.crmStatus),
    db().select({ s: crmVenda.situacao, n: sql<number>`count(*)`.mapWith(Number) }).from(crmVenda).groupBy(crmVenda.situacao),
    db()
      .select({ criadoEm: integracaoLog.criadoEm, operacao: integracaoLog.operacao, resultado: integracaoLog.resultado, mensagem: integracaoLog.mensagem })
      .from(integracaoLog)
      .where(eq(integracaoLog.servico, "nx_crm"))
      .orderBy(desc(integracaoLog.criadoEm))
      .limit(8),
    db()
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(integracaoLog)
      .where(and(eq(integracaoLog.servico, "nx_crm"), eq(integracaoLog.resultado, "erro"), gte(integracaoLog.criadoEm, desde24h))),
  ]);
  const [ultimoEnvio] = await db()
    .select({ em: integracaoLog.criadoEm })
    .from(integracaoLog)
    .where(and(eq(integracaoLog.servico, "nx_crm"), inArray(integracaoLog.resultado, ["ok", "aviso"]), isNotNull(integracaoLog.criadoEm)))
    .orderBy(desc(integracaoLog.criadoEm))
    .limit(1);
  return {
    ligado: cfg.ligado,
    pedidoLigar: process.env.NX_CRM_LIGADO === "1",
    falta: cfg.falta,
    funil: cfg.pipelineId,
    etapaLead: cfg.etapaLeadId,
    etapaVenda: cfg.etapaVendaId,
    tagSite: cfg.tagSiteId,
    leads: contar(leads),
    vendas: contar(vendas),
    erros24h: erros24h[0]?.n ?? 0,
    ultimoEnvio: ultimoEnvio?.em.toISOString() ?? null,
    log: log.map((l) => ({ ...l, criadoEm: l.criadoEm.toISOString() })),
  };
}
export type PainelCrm = Awaited<ReturnType<typeof painelCrm>>;
