"use server";

/*
 * Server functions do painel para o antifraude (Passo 20).
 * "antifraude.fila": ver a fila e o risco dos pedidos, incluir na lista de bloqueio.
 * "antifraude.regras": mudar regras e faixas, tirar da lista de bloqueio.
 * Toda mudança vai para a auditoria (no repositório).
 */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import { reavaliarPedidos } from "@/modules/pedidos/repositorio";
import * as repo from "./repositorio";
import { TIPOS_DADO } from "./vinculos";

async function contexto() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, navegador: h.get("user-agent") ?? undefined };
}
const Id = z.string().uuid();

function atualizar() {
  revalidatePath("/admin/antifraude");
  revalidatePath("/admin/pedidos");
}

export async function verRisco(pedidoId: string) {
  await exigirUsuarioAcao("antifraude.fila");
  return repo.riscoDoPedido(Id.parse(pedidoId));
}

const Regras = z.object({
  regras: z.array(z.object({ codigo: z.string().max(60), peso: z.number().int().min(-100).max(100), ativa: z.boolean(), parametro: z.number().int().min(0).nullable().optional() })).max(50),
  config: z.object({ base: z.number().int(), aprova: z.number().int(), revisao: z.number().int() }),
});

export async function salvarRegrasRisco(entrada: unknown) {
  const u = await exigirUsuarioAcao("antifraude.regras");
  const e = Regras.safeParse(entrada);
  if (!e.success) return { ok: false as const, erro: "Confira os pesos: números inteiros entre -100 e 100." };
  const r = await repo.salvarRegras(e.data, u, await contexto());
  atualizar();
  return r;
}

const Bloquear = z.object({
  tipo: z.enum(TIPOS_DADO),
  valor: z.string().trim().min(1, "Digite o dado.").max(200),
  motivo: z.string().trim().max(200),
  pedidoId: Id.nullable().optional(),
});

/** Inclui na lista e refaz a nota dos pedidos ligados (quem ainda não pagou e cai em bloqueio é barrado). */
export async function bloquearDado(entrada: unknown) {
  const u = await exigirUsuarioAcao("antifraude.fila");
  const e = Bloquear.safeParse(entrada);
  if (!e.success) return { ok: false as const, erro: e.error.issues[0].message };
  const r = await repo.adicionarBloqueio(e.data, u, await contexto());
  if (!r.ok) return r;
  const ids = await repo.pedidosComDado([r.dado]);
  const efeito = await reavaliarPedidos(ids, u.nome);
  atualizar();
  return { ok: true as const, ...efeito };
}

/** Tira da lista e refaz a nota dos ligados. Pedido já barrado continua barrado (decisão humana, Passo 21). */
export async function desbloquearDado(id: string) {
  const u = await exigirUsuarioAcao("antifraude.regras");
  const r = await repo.removerBloqueio(Id.parse(id), u, await contexto());
  if (!r.ok) return r;
  const ids = await repo.pedidosComDado([r.dado]);
  const efeito = await reavaliarPedidos(ids, u.nome);
  atualizar();
  return { ok: true as const, ...efeito };
}
