/*
 * Frete no banco: formas de entrega (retirada ou tabela por faixa de CEP), faixas e regras de frete grátis.
 * Correios e transportadoras por API entram no Passo 22; até lá a ShopBike cadastra a própria tabela.
 * Alterações vão para a auditoria (mexem no valor que o cliente paga).
 */
import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { cepValido, cepNumero, formatarCep, type FormaFrete, type RegraFreteGratis } from "./regras";

const { freteForma, freteFaixa, freteGratis } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

type Quem = Pick<UsuarioSessao, "id" | "nome">;
type Resultado = { ok: true; id: string } | { ok: false; erro: string };

/* ---------------------------------------------------------------- leitura (loja) */

export async function formasAtivas(): Promise<FormaFrete[]> {
  const formas = await db().select().from(freteForma).where(eq(freteForma.ativo, true)).orderBy(asc(freteForma.ordem), asc(freteForma.nome));
  if (!formas.length) return [];
  const faixas = await db()
    .select()
    .from(freteFaixa)
    .where(
      inArray(
        freteFaixa.formaId,
        formas.map((f) => f.id),
      ),
    );
  return formas.map((f) => ({
    id: f.id,
    nome: f.nome,
    tipo: f.tipo as FormaFrete["tipo"],
    prazoTexto: f.prazoTexto,
    faixas: faixas.filter((x) => x.formaId === f.id),
  }));
}

export async function regrasGratisAtivas(): Promise<RegraFreteGratis[]> {
  return db()
    .select({ formaId: freteGratis.formaId, cepInicio: freteGratis.cepInicio, cepFim: freteGratis.cepFim, minimoCentavos: freteGratis.minimoCentavos, somenteBicicletas: freteGratis.somenteBicicletas })
    .from(freteGratis)
    .innerJoin(freteForma, eq(freteForma.id, freteGratis.formaId))
    .where(eq(freteGratis.ativo, true));
}

/* ---------------------------------------------------------------- painel */

export async function listarFrete() {
  const [formas, faixas, gratis] = await Promise.all([
    db().select().from(freteForma).orderBy(asc(freteForma.ordem), asc(freteForma.nome)),
    db().select().from(freteFaixa).orderBy(asc(freteFaixa.cepInicio)),
    db().select().from(freteGratis).orderBy(asc(freteGratis.nome)),
  ]);
  return {
    formas: formas.map((f) => ({
      id: f.id,
      nome: f.nome,
      tipo: f.tipo as "retirada" | "tabela",
      prazoTexto: f.prazoTexto,
      ativo: f.ativo,
      ordem: f.ordem,
      faixas: faixas
        .filter((x) => x.formaId === f.id)
        .map((x) => ({ nome: x.nome, cepInicio: formatarCep(x.cepInicio), cepFim: formatarCep(x.cepFim), valorCentavos: x.valorCentavos, pesoIncluidoGramas: x.pesoIncluidoGramas, adicionalPorKgCentavos: x.adicionalPorKgCentavos, prazoDias: x.prazoDias })),
    })),
    gratis: gratis.map((g) => ({
      id: g.id,
      nome: g.nome,
      formaId: g.formaId,
      cepInicio: g.cepInicio === null ? "" : formatarCep(g.cepInicio),
      cepFim: g.cepFim === null ? "" : formatarCep(g.cepFim),
      minimoCentavos: g.minimoCentavos,
      somenteBicicletas: g.somenteBicicletas,
      ativo: g.ativo,
    })),
  };
}
export type FreteLista = Awaited<ReturnType<typeof listarFrete>>;

const Cep = z.string().refine(cepValido, "CEP inválido (8 dígitos).");
const Centavos = z.number().int().min(0).max(100_000_000);

const FaixaEntrada = z
  .object({
    nome: z.string().trim().max(60).default(""),
    cepInicio: Cep,
    cepFim: Cep,
    valorCentavos: Centavos,
    pesoIncluidoGramas: z.number().int().min(0).max(1_000_000),
    adicionalPorKgCentavos: Centavos,
    prazoDias: z.number().int().min(0, "Prazo de 0 a 90 dias.").max(90, "Prazo de 0 a 90 dias."),
  })
  .refine((f) => cepNumero(f.cepFim) >= cepNumero(f.cepInicio), "O CEP final vem depois do inicial.");

export const FormaEntrada = z
  .object({
    id: z.string().uuid().optional(),
    nome: z.string().trim().min(2, "Dê um nome para a forma de entrega.").max(60),
    tipo: z.enum(["retirada", "tabela"]),
    prazoTexto: z.string().trim().max(120).default(""),
    ativo: z.boolean(),
    ordem: z.number().int().min(0).max(999).default(0),
    faixas: z.array(FaixaEntrada).max(300, "No máximo 300 faixas por forma."),
  })
  .refine((f) => f.tipo === "retirada" || f.faixas.length > 0, "Cadastre ao menos uma faixa de CEP.")
  .refine((f) => f.tipo === "tabela" || f.prazoTexto.length > 0, "Diga quando o pedido fica pronto para retirar.");

const primeiroErro = (e: z.ZodError) => e.issues[0]?.message ?? "Dados inválidos.";

export async function salvarForma(bruto: unknown, u: Quem, ctx: Contexto): Promise<Resultado> {
  const r = FormaEntrada.safeParse(bruto);
  if (!r.success) return { ok: false, erro: primeiroErro(r.error) };
  const f = r.data;
  const id = await db().transaction(async (tx) => {
    const dados = { nome: f.nome, tipo: f.tipo, prazoTexto: f.prazoTexto, ativo: f.ativo, ordem: f.ordem };
    let formaId = f.id;
    if (formaId) {
      const [ok] = await tx.update(freteForma).set(dados).where(eq(freteForma.id, formaId)).returning({ id: freteForma.id });
      if (!ok) return null;
    } else [{ id: formaId }] = await tx.insert(freteForma).values(dados).returning({ id: freteForma.id });
    await tx.delete(freteFaixa).where(eq(freteFaixa.formaId, formaId!));
    if (f.tipo === "tabela" && f.faixas.length)
      await tx.insert(freteFaixa).values(
        f.faixas.map((x) => ({
          formaId: formaId!,
          nome: x.nome,
          cepInicio: cepNumero(x.cepInicio),
          cepFim: cepNumero(x.cepFim),
          valorCentavos: x.valorCentavos,
          pesoIncluidoGramas: x.pesoIncluidoGramas,
          adicionalPorKgCentavos: x.adicionalPorKgCentavos,
          prazoDias: x.prazoDias,
        })),
      );
    return formaId!;
  });
  if (!id) return { ok: false, erro: "Forma de entrega não encontrada." };
  await registrar({
    categoria: "acao",
    acao: f.id ? "frete.forma_alterada" : "frete.forma_criada",
    descricao: `${f.id ? "Alterou" : "Criou"} a forma de entrega "${f.nome}" (${f.tipo === "retirada" ? "retirada" : `${f.faixas.length} faixas de CEP`}${f.ativo ? "" : ", desativada"})`,
    usuario: u,
    alvo: `frete:${id}`,
    detalhe: { nome: f.nome, tipo: f.tipo, ativo: f.ativo, faixas: f.faixas.length },
    ip: ctx.ip,
  });
  return { ok: true, id };
}

export async function excluirForma(id: string, u: Quem, ctx: Contexto): Promise<{ ok: true } | { ok: false; erro: string }> {
  const [f] = await db().delete(freteForma).where(eq(freteForma.id, id)).returning({ nome: freteForma.nome });
  if (!f) return { ok: false, erro: "Forma de entrega não encontrada." };
  await registrar({ categoria: "acao", acao: "frete.forma_excluida", descricao: `Excluiu a forma de entrega "${f.nome}"`, usuario: u, alvo: `frete:${id}`, ip: ctx.ip });
  return { ok: true };
}

export const GratisEntrada = z
  .object({
    id: z.string().uuid().optional(),
    nome: z.string().trim().min(2, "Dê um nome para a regra.").max(80),
    formaId: z.string().uuid("Escolha a forma de entrega."),
    cepInicio: z.string().default(""),
    cepFim: z.string().default(""),
    minimoCentavos: Centavos,
    somenteBicicletas: z.boolean(),
    ativo: z.boolean(),
  })
  .refine((g) => (!g.cepInicio && !g.cepFim) || (cepValido(g.cepInicio) && cepValido(g.cepFim) && cepNumero(g.cepFim) >= cepNumero(g.cepInicio)), "Faixa de CEP inválida (deixe as duas vazias para o Brasil todo).");

export async function salvarGratis(bruto: unknown, u: Quem, ctx: Contexto): Promise<Resultado> {
  const r = GratisEntrada.safeParse(bruto);
  if (!r.success) return { ok: false, erro: primeiroErro(r.error) };
  const g = r.data;
  const [forma] = await db().select({ nome: freteForma.nome, tipo: freteForma.tipo }).from(freteForma).where(eq(freteForma.id, g.formaId));
  if (!forma) return { ok: false, erro: "Forma de entrega não encontrada." };
  if (forma.tipo === "retirada") return { ok: false, erro: "Retirada na loja já é grátis." };
  const dados = {
    nome: g.nome,
    formaId: g.formaId,
    cepInicio: g.cepInicio ? cepNumero(g.cepInicio) : null,
    cepFim: g.cepFim ? cepNumero(g.cepFim) : null,
    minimoCentavos: g.minimoCentavos,
    somenteBicicletas: g.somenteBicicletas,
    ativo: g.ativo,
  };
  let id = g.id;
  if (id) {
    const [ok] = await db().update(freteGratis).set(dados).where(eq(freteGratis.id, id)).returning({ id: freteGratis.id });
    if (!ok) return { ok: false, erro: "Regra não encontrada." };
  } else [{ id }] = await db().insert(freteGratis).values(dados).returning({ id: freteGratis.id });
  await registrar({
    categoria: "acao",
    acao: g.id ? "frete.gratis_alterado" : "frete.gratis_criado",
    descricao: `${g.id ? "Alterou" : "Criou"} o frete grátis "${g.nome}" em ${forma.nome}${g.ativo ? "" : " (desativado)"}`,
    usuario: u,
    alvo: `frete_gratis:${id}`,
    detalhe: dados,
    ip: ctx.ip,
  });
  return { ok: true, id: id! };
}

export async function excluirGratis(id: string, u: Quem, ctx: Contexto): Promise<{ ok: true } | { ok: false; erro: string }> {
  const [g] = await db().delete(freteGratis).where(eq(freteGratis.id, id)).returning({ nome: freteGratis.nome });
  if (!g) return { ok: false, erro: "Regra não encontrada." };
  await registrar({ categoria: "acao", acao: "frete.gratis_excluido", descricao: `Excluiu o frete grátis "${g.nome}"`, usuario: u, alvo: `frete_gratis:${id}`, ip: ctx.ip });
  return { ok: true };
}
