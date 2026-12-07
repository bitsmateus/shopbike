/*
 * Auditoria do painel: quem fez o quê, quando e de onde.
 * registrar() nunca lança erro: se o banco falhar, a ação principal segue e o problema vai para o log.
 * Não passe senha, token, código do autenticador nem dado de cartão em `detalhe`.
 */
import "server-only";
import { and, desc, eq, gte, ilike, lt, or, sql, type SQL } from "drizzle-orm";
import { banco, schema } from "@/db";

export type Registro = {
  categoria: "acesso" | "acao";
  acao: string;
  descricao: string;
  usuario?: { id: string; nome: string } | null;
  alvo?: string;
  detalhe?: Record<string, unknown>;
  ip?: string;
  sucesso?: boolean;
};

export async function registrar(r: Registro) {
  const b = banco();
  if (!b) return;
  try {
    await b.db.insert(schema.auditoria).values({
      categoria: r.categoria,
      acao: r.acao,
      descricao: r.descricao,
      usuarioId: r.usuario?.id ?? null,
      usuarioNome: r.usuario?.nome ?? null,
      alvo: r.alvo ?? null,
      detalhe: r.detalhe ?? null,
      ip: r.ip ?? null,
      sucesso: r.sucesso ?? true,
    });
  } catch (e) {
    console.log(JSON.stringify({ nivel: "erro", evento: "auditoria.falhou", acao: r.acao, motivo: e instanceof Error ? e.message : String(e) }));
  }
}

/** Vários registros de uma vez (ação em massa: um por produto, para o histórico de cada um). */
export async function registrarVarios(rs: Registro[]) {
  const b = banco();
  if (!b || !rs.length) return;
  try {
    for (let i = 0; i < rs.length; i += 500)
      await b.db.insert(schema.auditoria).values(
        rs.slice(i, i + 500).map((r) => ({
          categoria: r.categoria,
          acao: r.acao,
          descricao: r.descricao,
          usuarioId: r.usuario?.id ?? null,
          usuarioNome: r.usuario?.nome ?? null,
          alvo: r.alvo ?? null,
          detalhe: r.detalhe ?? null,
          ip: r.ip ?? null,
          sucesso: r.sucesso ?? true,
        })),
      );
  } catch (e) {
    console.log(JSON.stringify({ nivel: "erro", evento: "auditoria.falhou", acao: rs[0].acao, motivo: e instanceof Error ? e.message : String(e) }));
  }
}

export type FiltroAuditoria = { categoria?: "acesso" | "acao"; busca?: string; usuarioId?: string; antesDe?: Date; dias?: number; limite?: number };

export async function listarAuditoria(f: FiltroAuditoria = {}) {
  const b = banco();
  if (!b) return [];
  const conds: SQL[] = [];
  if (f.categoria) conds.push(eq(schema.auditoria.categoria, f.categoria));
  if (f.usuarioId) conds.push(eq(schema.auditoria.usuarioId, f.usuarioId));
  if (f.antesDe) conds.push(lt(schema.auditoria.quando, f.antesDe));
  if (f.dias) conds.push(gte(schema.auditoria.quando, sql`now() - make_interval(days => ${f.dias})`));
  if (f.busca) {
    const t = `%${f.busca.replace(/[%_\\]/g, (c) => "\\" + c)}%`;
    conds.push(or(ilike(schema.auditoria.descricao, t), ilike(schema.auditoria.usuarioNome, t), ilike(schema.auditoria.alvo, t), ilike(schema.auditoria.acao, t))!);
  }
  return b.db
    .select()
    .from(schema.auditoria)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(schema.auditoria.quando))
    .limit(Math.min(f.limite ?? 100, 500));
}

export async function resumoAuditoria() {
  const b = banco();
  if (!b) return { acoes7d: 0, falhasAcesso7d: 0 };
  const [r] = await b.db
    .select({
      acoes7d: sql<number>`count(*) filter (where ${schema.auditoria.categoria} = 'acao')::int`,
      falhasAcesso7d: sql<number>`count(*) filter (where ${schema.auditoria.categoria} = 'acesso' and not ${schema.auditoria.sucesso})::int`,
    })
    .from(schema.auditoria)
    .where(gte(schema.auditoria.quando, sql`now() - interval '7 days'`));
  return r;
}
