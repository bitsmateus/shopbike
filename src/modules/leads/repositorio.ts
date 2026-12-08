/*
 * Leads (pop-up, rodapé, avise-me) e "Avise-me quando chegar" no banco (Passo 25).
 *
 * Lead: um registro por e-mail ou WhatsApp. Cadastrar de novo atualiza o mesmo registro (completa o
 * que faltava e grava o consentimento de novo). O IP não é guardado: só um hash do dia, usado para
 * recusar cadastros em sequência, e apagado depois de 2 dias.
 * No painel o contato aparece mascarado; revelar fica na auditoria. O envio ao CRM NX é o Passo 26:
 * até lá todo lead fica "Pendente".
 *
 * Avise-me: e-mail por variação. A rotina (instrumentation.ts) manda um aviso único quando a variação
 * volta a ter estoque disponível e o produto está ativo. Sem SMTP, os pedidos esperam.
 */
import "server-only";
import { and, asc, count, desc, eq, gt, gte, ilike, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { sha256 } from "@/modules/auth/cripto";
import { normalizarEmail, emailValido, mascararEmail } from "@/modules/clientes/regras";
import { enviarEmail, moldeEmail, smtpConfigurado } from "@/modules/email";
import {
  celulaCsv,
  emailChegou,
  formatarWhatsapp,
  LIMITE_POR_HORA,
  lerContato,
  lerPopup,
  mascararWhatsapp,
  nomeVariacao,
  ORIGENS_LEAD,
  PopupConfig,
  ROTULO_CRM,
  ROTULO_ORIGEM,
  TEXTO_CONSENTIMENTO,
  type OrigemLead,
} from "./regras";

const { lead, avisoEstoque, variacao, produto, pedido, configuracao } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}
export type Quem = Pick<UsuarioSessao, "id" | "nome">;
type Resultado<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

const urlDaLoja = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");

/** Hash do IP com o dia: serve só para contar cadastros recentes; não dá para voltar ao IP sem a chave. */
function hashIp(ip: string | undefined, agora = new Date()) {
  if (!ip) return null;
  return sha256(`${process.env.TOTP_CHAVE ?? ""}|lead|${agora.toISOString().slice(0, 10)}|${ip}`);
}

/* ================================================================ captação (loja) */

export type EntradaLead = { nome?: string; email?: string; whatsapp?: string; origem: OrigemLead; interesse?: string; pagina?: string };

/**
 * Grava ou atualiza o lead. O chamador já confirmou o consentimento (caixa marcada).
 * Devolve só ok/erro: a loja não diz se o contato já existia.
 */
export async function capturarLead(e: EntradaLead, ctx: Contexto): Promise<Resultado> {
  const lido = lerContato(e);
  if (!lido.ok) return lido;
  if (!ORIGENS_LEAD.includes(e.origem)) return { ok: false, erro: "Origem inválida." };
  const { nome, email, whatsapp } = lido.contato;
  const ipHash = hashIp(ctx.ip);
  if (ipHash) {
    const [{ n }] = await db()
      .select({ n: count() })
      .from(lead)
      .where(and(eq(lead.ipHash, ipHash), gte(lead.atualizadoEm, new Date(Date.now() - 3_600_000))));
    if (n >= LIMITE_POR_HORA) return { ok: false, erro: "Muitos cadastros em sequência. Tente de novo mais tarde." };
  }
  const interesse = (e.interesse ?? "").trim().slice(0, 120);
  const pagina = (e.pagina ?? "").trim().slice(0, 200);
  await db().transaction(async (tx) => {
    const conds: SQL[] = [];
    if (email) conds.push(eq(lead.email, email));
    if (whatsapp) conds.push(eq(lead.whatsapp, whatsapp));
    const achados = await tx.select().from(lead).where(or(...conds)).orderBy(asc(lead.criadoEm)).for("update");
    const atual = achados[0];
    if (!atual) {
      await tx.insert(lead).values({ nome, email, whatsapp, origem: e.origem, interesse, pagina, consentimento: TEXTO_CONSENTIMENTO, ipHash }).onConflictDoNothing();
      return;
    }
    // completa o que faltava; não rouba o e-mail/WhatsApp de outro registro
    const outro = (campo: "email" | "whatsapp", v: string | null) => v !== null && achados.some((a) => a.id !== atual.id && a[campo] === v);
    await tx
      .update(lead)
      .set({
        nome: nome || atual.nome,
        email: atual.email ?? (outro("email", email) ? null : email),
        whatsapp: atual.whatsapp ?? (outro("whatsapp", whatsapp) ? null : whatsapp),
        interesse: interesse || atual.interesse,
        pagina: pagina || atual.pagina,
        consentimento: TEXTO_CONSENTIMENTO,
        ipHash,
        atualizadoEm: new Date(),
      })
      .where(eq(lead.id, atual.id));
  });
  return { ok: true };
}

/* ================================================================ pop-up */

export async function obterPopup(): Promise<PopupConfig> {
  const b = banco();
  if (!b) return lerPopup(null);
  const [r] = await b.db.select({ valor: configuracao.valor }).from(configuracao).where(eq(configuracao.chave, "popup"));
  return lerPopup(r?.valor);
}

export async function salvarPopup(bruto: unknown, u: Quem, ctx: Contexto): Promise<Resultado> {
  const lido = PopupConfig.safeParse(bruto);
  if (!lido.success) return { ok: false, erro: lido.error.issues[0]?.message ?? "Dados inválidos." };
  const novo = lido.data;
  if (novo.cupom) {
    const [c] = await db().select({ id: schema.cupom.id }).from(schema.cupom).where(eq(schema.cupom.codigo, novo.cupom));
    if (!c) return { ok: false, erro: `O cupom ${novo.cupom} não existe. Crie em Cupons primeiro.` };
  }
  const antes = await obterPopup();
  await db()
    .insert(configuracao)
    .values({ chave: "popup", valor: novo, atualizadoPor: u.nome })
    .onConflictDoUpdate({ target: configuracao.chave, set: { valor: novo, atualizadoEm: new Date(), atualizadoPor: u.nome } });
  const m: string[] = [];
  if (antes.ativo !== novo.ativo) m.push(novo.ativo ? "ligou" : "desligou");
  if (antes.titulo !== novo.titulo || antes.texto !== novo.texto || antes.botao !== novo.botao) m.push("textos");
  if (antes.campo !== novo.campo) m.push(`campo ${novo.campo}`);
  if (antes.cupom !== novo.cupom) m.push(`cupom ${antes.cupom || "nenhum"} → ${novo.cupom || "nenhum"}`);
  if (antes.atrasoSegundos !== novo.atrasoSegundos) m.push(`aparece após ${novo.atrasoSegundos}s`);
  if (antes.intervaloDias !== novo.intervaloDias) m.push(`a cada ${novo.intervaloDias} dias`);
  await registrar({ categoria: "acao", acao: "popup.configurado", descricao: `Alterou o pop-up de captação${m.length ? `: ${m.join("; ")}` : ""}`, usuario: u, alvo: "Pop-up de captação", ip: ctx.ip });
  return { ok: true };
}

/* ================================================================ painel */

export type FiltroLeads = { q?: string; origem?: string; pagina?: number };
export const POR_PAGINA = 30;

export type LeadLinha = {
  id: string;
  nome: string;
  contato: string;
  temEmail: boolean;
  temWhatsapp: boolean;
  origem: string;
  interesse: string;
  criadoEm: string;
  crm: string;
  crmErro: string | null;
};

function filtroSql(f: FiltroLeads) {
  const conds: SQL[] = [];
  if (f.origem && (ORIGENS_LEAD as readonly string[]).includes(f.origem)) conds.push(eq(lead.origem, f.origem));
  const q = (f.q ?? "").trim().slice(0, 80);
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const dig = q.replace(/\D/g, "");
    const ors: SQL[] = [ilike(lead.nome, like), ilike(lead.email, like), ilike(lead.interesse, like)];
    if (dig.length >= 4) ors.push(ilike(lead.whatsapp, `%${dig}%`));
    conds.push(or(...ors)!);
  }
  return conds.length ? and(...conds) : undefined;
}

const contatoMascarado = (l: { email: string | null; whatsapp: string | null }) => (l.whatsapp ? mascararWhatsapp(l.whatsapp) : l.email ? mascararEmail(l.email) : "—");

export async function listarLeads(f: FiltroLeads): Promise<{ linhas: LeadLinha[]; total: number; pagina: number }> {
  const pagina = Math.max(1, Math.floor(f.pagina ?? 1));
  const onde = filtroSql(f);
  const [rs, [{ n }]] = await Promise.all([
    db()
      .select()
      .from(lead)
      .where(onde)
      .orderBy(desc(lead.criadoEm))
      .limit(POR_PAGINA)
      .offset((pagina - 1) * POR_PAGINA),
    db().select({ n: count() }).from(lead).where(onde),
  ]);
  return {
    total: n,
    pagina,
    linhas: rs.map((l) => ({
      id: l.id,
      nome: l.nome || "Sem nome",
      contato: contatoMascarado(l),
      temEmail: !!l.email,
      temWhatsapp: !!l.whatsapp,
      origem: ROTULO_ORIGEM[l.origem as OrigemLead] ?? l.origem,
      interesse: l.interesse,
      criadoEm: l.criadoEm.toISOString(),
      crm: ROTULO_CRM[l.crmStatus] ?? l.crmStatus,
      crmErro: l.crmErro,
    })),
  };
}

/** Lead "virou venda": pedido pago em até 30 dias, depois do cadastro, com o mesmo e-mail ou WhatsApp. */
const virouVenda = sql`exists (select 1 from ${pedido} p where p.pago_em is not null and p.pago_em >= ${lead.criadoEm} and p.pago_em < ${lead.criadoEm} + interval '30 days'
  and ((${lead.email} is not null and p.contato->>'email' = ${lead.email}) or (${lead.whatsapp} is not null and p.contato->>'whatsapp' = ${lead.whatsapp})))`;

export async function resumoLeads() {
  const seteDias = new Date(Date.now() - 7 * 86_400_000).toISOString(); // dentro de sql``: texto, não Date
  const trintaDias = new Date(Date.now() - 30 * 86_400_000);
  const [[r], [v], avisos] = await Promise.all([
    db()
      .select({
        total: count(),
        novos: sql<number>`count(*) filter (where ${lead.criadoEm} >= ${seteDias})`.mapWith(Number),
        popup: sql<number>`count(*) filter (where ${lead.criadoEm} >= ${seteDias} and ${lead.origem} = 'popup')`.mapWith(Number),
        pendentes: sql<number>`count(*) filter (where ${lead.crmStatus} in ('pendente', 'erro'))`.mapWith(Number),
      })
      .from(lead),
    db()
      .select({ base: count(), venda: sql<number>`count(*) filter (where ${virouVenda})`.mapWith(Number) })
      .from(lead)
      .where(gte(lead.criadoEm, trintaDias)),
    resumoAvisos(),
  ]);
  return { ...r, base30: v.base, venda30: v.venda, avisos };
}

/** Contato completo, para quem tem "clientes". Fica na auditoria (sem o contato na descrição). */
export async function revelarContato(id: string, u: Quem, ctx: Contexto): Promise<Resultado<{ email: string | null; whatsapp: string | null }>> {
  const [l] = await db().select({ nome: lead.nome, email: lead.email, whatsapp: lead.whatsapp }).from(lead).where(eq(lead.id, id));
  if (!l) return { ok: false, erro: "Lead não encontrado." };
  await registrar({ categoria: "acao", acao: "lead.contato_revelado", descricao: "Revelou o contato de um lead", usuario: u, alvo: `Lead ${id.slice(0, 8)}`, detalhe: { leadId: id }, ip: ctx.ip });
  return { ok: true, email: l.email, whatsapp: l.whatsapp ? formatarWhatsapp(l.whatsapp) : null };
}

/** Exclusão (LGPD: a pessoa pediu para sair). Apaga também os avise-me pendentes do e-mail. */
export async function excluirLead(id: string, u: Quem, ctx: Contexto): Promise<Resultado> {
  const apagado = await db().transaction(async (tx) => {
    const [l] = await tx.delete(lead).where(eq(lead.id, id)).returning({ email: lead.email, origem: lead.origem });
    if (l?.email) await tx.delete(avisoEstoque).where(and(eq(avisoEstoque.email, l.email), isNull(avisoEstoque.avisadoEm)));
    return l;
  });
  if (!apagado) return { ok: false, erro: "Lead não encontrado." };
  await registrar({ categoria: "acao", acao: "lead.excluido", descricao: `Excluiu um lead (origem ${ROTULO_ORIGEM[apagado.origem as OrigemLead] ?? apagado.origem})`, usuario: u, alvo: `Lead ${id.slice(0, 8)}`, detalhe: { leadId: id }, ip: ctx.ip });
  return { ok: true };
}

/** CSV com os contatos completos (mesmos filtros da tela). Registra na auditoria quantos saíram. */
export async function exportarLeads(f: FiltroLeads, u: Quem, ctx: Contexto) {
  const rs = await db().select().from(lead).where(filtroSql(f)).orderBy(desc(lead.criadoEm)).limit(50_000);
  const data = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }).replace(",", "");
  const linhas = [
    ["Nome", "E-mail", "WhatsApp", "Origem", "Interesse", "Página", "Cadastro", "Consentimento", "CRM NX"].map(celulaCsv).join(";"),
    ...rs.map((l) =>
      [l.nome, l.email, l.whatsapp ? formatarWhatsapp(l.whatsapp) : "", ROTULO_ORIGEM[l.origem as OrigemLead] ?? l.origem, l.interesse, l.pagina, data(l.criadoEm), l.consentimento, ROTULO_CRM[l.crmStatus] ?? l.crmStatus]
        .map(celulaCsv)
        .join(";"),
    ),
  ];
  await registrar({
    categoria: "acao",
    acao: "lead.exportado",
    descricao: `Exportou ${rs.length} ${rs.length === 1 ? "lead" : "leads"} (CSV)`,
    usuario: u,
    alvo: "Leads",
    detalhe: { quantidade: rs.length, origem: f.origem ?? null, busca: f.q ? true : false },
    ip: ctx.ip,
  });
  return "﻿" + linhas.join("\r\n") + "\r\n";
}

/* ================================================================ avise-me */

const disponivel = sql<number>`(${variacao.estoque} - ${variacao.reservado})`;

/**
 * Pede aviso para uma variação sem estoque. Se `ofertas`, vira lead também (origem avise_me).
 * Responde igual se o pedido já existia (não confirma quem já pediu).
 */
export async function pedirAviso(e: { sku: string; email: string; ofertas: boolean; pagina?: string }, ctx: Contexto): Promise<Resultado> {
  if (!emailValido(e.email)) return { ok: false, erro: "E-mail inválido." };
  const email = normalizarEmail(e.email);
  const [v] = await db()
    .select({ id: variacao.id, disp: disponivel, ativo: produto.status, nome: produto.nome, cor: variacao.cor, tamanho: variacao.tamanho })
    .from(variacao)
    .innerJoin(produto, eq(produto.id, variacao.produtoId))
    .where(eq(variacao.sku, e.sku));
  if (!v || v.ativo !== "ativo") return { ok: false, erro: "Produto não encontrado." };
  if (Number(v.disp) > 0) return { ok: false, erro: "Este produto já está disponível. Atualize a página." };
  const [{ n }] = await db()
    .select({ n: count() })
    .from(avisoEstoque)
    .where(and(eq(avisoEstoque.email, email), isNull(avisoEstoque.avisadoEm)));
  if (n >= 30) return { ok: false, erro: "Você já tem muitos avisos pendentes." };
  await db().insert(avisoEstoque).values({ variacaoId: v.id, email }).onConflictDoNothing();
  if (e.ofertas) {
    const interesse = [v.nome, nomeVariacao(v)].filter(Boolean).join(" · ");
    const r = await capturarLead({ email, origem: "avise_me", interesse, pagina: e.pagina }, ctx);
    if (!r.ok && !r.erro.startsWith("Muitos")) return r;
  }
  return { ok: true };
}

/** Pendentes por produto (painel). */
export async function resumoAvisos() {
  const rs = await db()
    .select({ produto: produto.nome, n: count() })
    .from(avisoEstoque)
    .innerJoin(variacao, eq(variacao.id, avisoEstoque.variacaoId))
    .innerJoin(produto, eq(produto.id, variacao.produtoId))
    .where(isNull(avisoEstoque.avisadoEm))
    .groupBy(produto.nome)
    .orderBy(desc(count()), asc(produto.nome));
  const [{ enviados }] = await db()
    .select({ enviados: count() })
    .from(avisoEstoque)
    .where(gte(avisoEstoque.avisadoEm, new Date(Date.now() - 30 * 86_400_000)));
  return { pendentes: rs.reduce((s, r) => s + r.n, 0), porProduto: rs.slice(0, 5), enviados30: enviados };
}

/**
 * Rotina: manda o aviso de quem espera uma variação que voltou (disponível > 0, produto ativo).
 * Marca antes de enviar (claim), para duas instâncias não mandarem o mesmo e-mail; se o envio falhar,
 * desmarca e tenta na próxima volta. Nunca loga o e-mail.
 */
export async function enviarAvisosDeEstoque(limite = 50) {
  if (!smtpConfigurado()) return { enviados: 0 };
  const prontos = await db()
    .select({ id: avisoEstoque.id, email: avisoEstoque.email, nome: produto.nome, slug: produto.slug, cor: variacao.cor, tamanho: variacao.tamanho })
    .from(avisoEstoque)
    .innerJoin(variacao, eq(variacao.id, avisoEstoque.variacaoId))
    .innerJoin(produto, eq(produto.id, variacao.produtoId))
    .where(and(isNull(avisoEstoque.avisadoEm), eq(produto.status, "ativo"), gt(disponivel, 0)))
    .orderBy(asc(avisoEstoque.criadoEm))
    .limit(limite);
  let enviados = 0;
  for (const a of prontos) {
    const marcado = await db()
      .update(avisoEstoque)
      .set({ avisadoEm: new Date() })
      .where(and(eq(avisoEstoque.id, a.id), isNull(avisoEstoque.avisadoEm)))
      .returning({ id: avisoEstoque.id });
    if (!marcado.length) continue;
    const m = emailChegou({ nome: a.nome, variacao: nomeVariacao(a), url: `${urlDaLoja()}/p/${a.slug}` });
    const { html, texto } = moldeEmail({ titulo: m.titulo, paragrafos: m.paragrafos, botao: m.botao, rodape: m.rodape, painel: false });
    try {
      await enviarEmail({ para: a.email, assunto: m.assunto, texto, html });
      enviados++;
    } catch (e) {
      await db().update(avisoEstoque).set({ avisadoEm: null }).where(eq(avisoEstoque.id, a.id));
      console.log(JSON.stringify({ nivel: "erro", evento: "aviso_estoque.envio_falhou", motivo: e instanceof Error ? e.message : String(e) }));
      break; // SMTP com problema: tenta o resto na próxima volta
    }
  }
  if (enviados) console.log(JSON.stringify({ nivel: "info", evento: "aviso_estoque.enviados", quantidade: enviados }));
  return { enviados };
}

/** Limpeza: hash de IP com mais de 2 dias e avisos já enviados há mais de 180 dias. */
export async function limparLeads() {
  await db().update(lead).set({ ipHash: null }).where(and(lt(lead.atualizadoEm, new Date(Date.now() - 2 * 86_400_000)), sql`${lead.ipHash} is not null`));
  await db().delete(avisoEstoque).where(lt(avisoEstoque.avisadoEm, new Date(Date.now() - 180 * 86_400_000)));
}

