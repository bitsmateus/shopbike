/*
 * Cupons no banco: cadastro no painel (auditado) e leitura para o carrinho e o pedido.
 * Uso conta quando o pedido nasce e deixa de contar se ele for cancelado ou expirar.
 */
import "server-only";
import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { ABRANGENCIAS, normalizarCodigo, TIPOS_CUPOM, type CupomRegra } from "./regras";

const { cupom, pedido, cliente, categoria, marca, produto, usuario } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}
type Executor = Pick<ReturnType<typeof db>, "select">;
type Quem = Pick<UsuarioSessao, "id" | "nome">;

/** Pedidos que contam como uso: todos menos os cancelados (expirado também é cancelado) e os barrados pelo antifraude. */
const contaComoUso = notInArray(pedido.status, ["cancelado", "bloqueado"]);

export async function usosDosCupons(ids: string[], ex: Executor = db()) {
  if (!ids.length) return new Map<string, number>();
  const rs = await ex
    .select({ id: pedido.cupomId, n: sql<number>`count(*)::int` })
    .from(pedido)
    .where(and(inArray(pedido.cupomId, ids), contaComoUso))
    .groupBy(pedido.cupomId);
  return new Map(rs.map((r) => [r.id!, r.n]));
}

/** Pedidos deste CPF/CNPJ com o cupom (e se já comprou alguma vez, para "primeira compra"). */
export async function historicoDoDocumento(documento: string, cupomId: string | null, ex: Executor = db()) {
  const [r] = await ex
    .select({
      total: sql<number>`count(*)::int`,
      comCupom: cupomId ? sql<number>`count(*) filter (where ${pedido.cupomId} = ${cupomId}::uuid)::int` : sql<number>`0`,
    })
    .from(pedido)
    .innerJoin(cliente, eq(cliente.id, pedido.clienteId))
    .where(and(eq(cliente.documento, documento), contaComoUso));
  return { jaComprou: (r?.total ?? 0) > 0, usosDoCupom: r?.comCupom ?? 0 };
}

export type CupomBanco = typeof cupom.$inferSelect;

export const paraRegra = (c: CupomBanco, usos: number, doc: { usosDoCupom: number; jaComprou: boolean } | null): CupomRegra => ({
  codigo: c.codigo,
  tipo: c.tipo as CupomRegra["tipo"],
  valor: c.valor,
  abrangencia: c.abrangencia as CupomRegra["abrangencia"],
  alvoIds: c.alvoIds,
  minimoCentavos: c.minimoCentavos,
  inicio: c.inicio,
  fim: c.fim,
  ativo: c.ativo,
  limiteUsos: c.limiteUsos,
  usos,
  usosPorDocumento: c.usosPorDocumento,
  usosDoDocumento: doc ? doc.usosDoCupom : null,
  primeiraCompra: c.primeiraCompra,
  jaComprou: doc ? doc.jaComprou : null,
  acumulaPix: c.acumulaPix,
});

export async function cupomPorCodigo(codigo: string) {
  const c = normalizarCodigo(codigo);
  if (!c) return null;
  const [r] = await db().select().from(cupom).where(eq(cupom.codigo, c)).limit(1);
  return r ?? null;
}

/** Cupons automáticos ativos (o carrinho escolhe o que dá mais desconto entre os que valem). */
export async function cuponsAutomaticos(ex: Executor = db()) {
  return ex.select().from(cupom).where(and(eq(cupom.automatico, true), eq(cupom.ativo, true))).orderBy(asc(cupom.codigo));
}

/* ---------------------------------------------------------------- painel */

export async function listarCupons() {
  const cs = await db().select({ c: cupom, vendedor: usuario.nome }).from(cupom).leftJoin(usuario, eq(usuario.id, cupom.vendedorId)).orderBy(desc(cupom.ativo), asc(cupom.codigo));
  const vendedorDe = new Map(cs.map((x) => [x.c.id, x.vendedor]));
  return listar(cs.map((x) => x.c), vendedorDe);
}

async function listar(cs: CupomBanco[], vendedorDe: Map<string, string | null>) {
  const usos = await usosDosCupons(cs.map((c) => c.id));
  const alvoIds = [...new Set(cs.flatMap((c) => c.alvoIds))];
  const nomes = new Map<string, string>();
  if (alvoIds.length) {
    const [cats, marcas, prods] = await Promise.all([
      db().select({ id: categoria.id, nome: categoria.nome }).from(categoria).where(inArray(categoria.id, alvoIds)),
      db().select({ id: marca.id, nome: marca.nome }).from(marca).where(inArray(marca.id, alvoIds)),
      db().select({ id: produto.id, nome: produto.nome }).from(produto).where(inArray(produto.id, alvoIds)),
    ]);
    for (const x of [...cats, ...marcas, ...prods]) nomes.set(x.id, x.nome);
  }
  return cs.map((c) => ({
    id: c.id,
    codigo: c.codigo,
    descricao: c.descricao,
    tipo: c.tipo as CupomRegra["tipo"],
    valor: c.valor,
    abrangencia: c.abrangencia as CupomRegra["abrangencia"],
    alvos: c.alvoIds.map((id) => ({ id, nome: nomes.get(id) ?? "(removido)" })),
    minimoCentavos: c.minimoCentavos,
    limiteUsos: c.limiteUsos,
    usosPorDocumento: c.usosPorDocumento,
    primeiraCompra: c.primeiraCompra,
    acumulaPix: c.acumulaPix,
    automatico: c.automatico,
    vendedorId: c.vendedorId,
    vendedor: vendedorDe.get(c.id) ?? null,
    inicio: c.inicio?.toISOString() ?? null,
    fim: c.fim?.toISOString() ?? null,
    ativo: c.ativo,
    usos: usos.get(c.id) ?? 0,
  }));
}
export type CupomLista = Awaited<ReturnType<typeof listarCupons>>[number];

/** Opções para "Vale para" (categoria e marca) e para "Cupom do vendedor"; produtos vêm da busca do painel. */
export async function alvosDeCupom() {
  const [cats, marcas, vendedores] = await Promise.all([
    db().select({ id: categoria.id, nome: categoria.nome }).from(categoria).orderBy(asc(categoria.nome)),
    db().select({ id: marca.id, nome: marca.nome }).from(marca).orderBy(asc(marca.nome)),
    db().select({ id: usuario.id, nome: usuario.nome }).from(usuario).where(eq(usuario.ativo, true)).orderBy(asc(usuario.nome)),
  ]);
  return { categorias: cats, marcas, vendedores };
}

/** Data do formulário (AAAA-MM-DD) no fuso da loja: início 00:00, fim 23:59:59. */
const dataLoja = (d: string, fimDoDia: boolean) => new Date(`${d}T${fimDoDia ? "23:59:59" : "00:00:00"}-03:00`);

export const CupomEntrada = z
  .object({
    id: z.string().uuid().optional(),
    codigo: z
      .string()
      .transform(normalizarCodigo)
      .pipe(z.string().regex(/^[A-Z0-9_-]{3,30}$/, "Código de 3 a 30 letras, números, - ou _.")),
    descricao: z.string().trim().max(120).default(""),
    tipo: z.enum(TIPOS_CUPOM),
    valor: z.number().int().min(0),
    abrangencia: z.enum(ABRANGENCIAS),
    alvoIds: z.array(z.string().uuid()).max(200).default([]),
    minimoCentavos: z.number().int().min(0).max(100_000_000),
    limiteUsos: z.number().int().min(1, "Limite de usos a partir de 1.").nullable(),
    usosPorDocumento: z.number().int().min(1, "Usos por CPF a partir de 1.").nullable(),
    primeiraCompra: z.boolean(),
    acumulaPix: z.boolean(),
    automatico: z.boolean().default(false),
    vendedorId: z.string().uuid().nullable().default(null),
    inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    ativo: z.boolean(),
  })
  .refine((c) => c.tipo !== "percentual" || (c.valor >= 1 && c.valor <= 90), "Desconto percentual de 1% a 90%.")
  .refine((c) => c.tipo !== "valor" || c.valor > 0, "Informe o valor do desconto.")
  .refine((c) => c.abrangencia === "todos" || c.alvoIds.length > 0, "Escolha onde o cupom vale.")
  .refine((c) => !c.inicio || !c.fim || c.fim >= c.inicio, "O fim vem depois do início.")
  // o automático vale para todo mundo sem digitar: atribuir a um vendedor daria a ele vendas que não fez
  .refine((c) => !(c.automatico && c.vendedorId), "Cupom automático não pode ser de vendedor.");

export async function salvarCupom(bruto: unknown, u: Quem, ctx: Contexto): Promise<{ ok: true; id: string } | { ok: false; erro: string }> {
  const r = CupomEntrada.safeParse(bruto);
  if (!r.success) return { ok: false, erro: r.error.issues[0]?.message ?? "Dados inválidos." };
  const c = r.data;
  const dados = {
    codigo: c.codigo,
    descricao: c.descricao,
    tipo: c.tipo,
    valor: c.tipo === "frete_gratis" ? 0 : c.valor,
    abrangencia: c.abrangencia,
    alvoIds: c.abrangencia === "todos" ? [] : c.alvoIds,
    minimoCentavos: c.minimoCentavos,
    limiteUsos: c.limiteUsos,
    usosPorDocumento: c.usosPorDocumento,
    primeiraCompra: c.primeiraCompra,
    acumulaPix: c.acumulaPix,
    automatico: c.automatico,
    vendedorId: c.vendedorId,
    inicio: c.inicio ? dataLoja(c.inicio, false) : null,
    fim: c.fim ? dataLoja(c.fim, true) : null,
    ativo: c.ativo,
    atualizadoEm: new Date(),
  };
  if (c.vendedorId) {
    const [v] = await db().select({ id: usuario.id }).from(usuario).where(and(eq(usuario.id, c.vendedorId), eq(usuario.ativo, true))).limit(1);
    if (!v) return { ok: false, erro: "Vendedor não encontrado." };
  }
  const [outro] = await db().select({ id: cupom.id }).from(cupom).where(eq(cupom.codigo, c.codigo)).limit(1);
  if (outro && outro.id !== c.id) return { ok: false, erro: `Já existe um cupom ${c.codigo}.` };
  let id = c.id;
  let antes: CupomBanco | undefined;
  if (id) {
    [antes] = await db().select().from(cupom).where(eq(cupom.id, id));
    if (!antes) return { ok: false, erro: "Cupom não encontrado." };
    await db().update(cupom).set(dados).where(eq(cupom.id, id));
  } else [{ id }] = await db().insert(cupom).values(dados).returning({ id: cupom.id });
  const valorTxt = c.tipo === "percentual" ? `${c.valor}%` : c.tipo === "valor" ? `R$ ${(c.valor / 100).toFixed(2).replace(".", ",")}` : "frete grátis";
  await registrar({
    categoria: "acao",
    acao: c.id ? "cupom.alterado" : "cupom.criado",
    descricao: `${c.id ? "Alterou" : "Criou"} o cupom ${c.codigo} (${valorTxt}${c.automatico ? ", automático" : ""}${c.vendedorId ? ", de vendedor" : ""}${c.ativo ? "" : ", pausado"})`,
    usuario: u,
    alvo: `cupom:${id}`,
    detalhe: { antes: antes ? { ...antes, criadoEm: undefined, atualizadoEm: undefined } : null, depois: { ...dados, atualizadoEm: undefined } },
    ip: ctx.ip,
  });
  return { ok: true, id: id! };
}

export async function mudarAtivo(id: string, ativo: boolean, u: Quem, ctx: Contexto): Promise<{ ok: true } | { ok: false; erro: string }> {
  const [c] = await db().update(cupom).set({ ativo, atualizadoEm: new Date() }).where(eq(cupom.id, id)).returning({ codigo: cupom.codigo });
  if (!c) return { ok: false, erro: "Cupom não encontrado." };
  await registrar({ categoria: "acao", acao: ativo ? "cupom.ativado" : "cupom.pausado", descricao: `${ativo ? "Ativou" : "Pausou"} o cupom ${c.codigo}`, usuario: u, alvo: `cupom:${id}`, ip: ctx.ip });
  return { ok: true };
}

/** Cupom já usado não some (o pedido aponta para ele): só pausa. */
export async function excluirCupom(id: string, u: Quem, ctx: Contexto): Promise<{ ok: true } | { ok: false; erro: string }> {
  const [usado] = await db().select({ id: pedido.id }).from(pedido).where(eq(pedido.cupomId, id)).limit(1);
  if (usado) return { ok: false, erro: "Este cupom já foi usado em pedidos: pause em vez de excluir." };
  const [c] = await db().delete(cupom).where(eq(cupom.id, id)).returning({ codigo: cupom.codigo });
  if (!c) return { ok: false, erro: "Cupom não encontrado." };
  await registrar({ categoria: "acao", acao: "cupom.excluido", descricao: `Excluiu o cupom ${c.codigo}`, usuario: u, alvo: `cupom:${id}`, ip: ctx.ip });
  return { ok: true };
}
