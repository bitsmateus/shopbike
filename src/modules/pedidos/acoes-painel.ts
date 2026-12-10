"use server";

/*
 * Server functions do painel para pedidos, cupons e frete.
 * Pedidos: "pedidos.ver" para ler, "pedidos.alterar" para cancelar. Cupons: "marketing".
 * Frete (Configurações): "usuarios". Tudo que muda algo vai para a auditoria (no repositório).
 */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import { registrar } from "@/modules/auditoria";
import { buscarProdutos } from "@/modules/precos/repositorio";
import * as cupons from "./cupons";
import * as frete from "./frete";
import { ROTULO_STATUS, simulacaoLiberada } from "./regras";
import * as repo from "./repositorio";

async function contexto() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, navegador: h.get("user-agent") ?? undefined };
}
const Id = z.string().uuid();

/* ---------------------------------------------------------------- pedidos */

export async function verPedido(id: string) {
  await exigirUsuarioAcao("pedidos.ver");
  return repo.detalhePedido(Id.parse(id));
}

export async function cancelarPedido(id: string, motivo: string) {
  const u = await exigirUsuarioAcao("pedidos.alterar");
  const m = z.string().trim().min(3, "Diga o motivo do cancelamento.").max(200).safeParse(motivo);
  if (!m.success) return { ok: false as const, erro: m.error.issues[0].message };
  const r = await repo.cancelarPedido(Id.parse(id), m.data, { tipo: "usuario", u, ctx: await contexto() });
  revalidatePath("/admin/pedidos");
  return r;
}

/**
 * Homologação (sem Rede, Pix e Correios): avança o pedido para a equipe testar o resto. O pagamento
 * simulado passa pelo antifraude como o de verdade. Bloqueado na produção, e fica na auditoria.
 */
export async function simularNoPedido(id: string, qual: unknown) {
  const u = await exigirUsuarioAcao("pedidos.alterar");
  if (!simulacaoLiberada(process.env)) return { ok: false as const, erro: "Simulação não existe na produção." };
  const q = z.enum(["pagamento", "envio", "entrega"]).safeParse(qual);
  if (!q.success) return { ok: false as const, erro: "Simulação inválida." };
  const ctx = await contexto();
  const autor = { tipo: "usuario" as const, u, ctx };
  const pid = Id.parse(id);
  const r =
    q.data === "pagamento"
      ? await repo.confirmarPagamento(pid, "Pagamento simulado (homologação)", autor)
      : await repo.simularAvanco(pid, q.data === "envio" ? "enviado" : "entregue", autor);
  if (!r.ok) return r;
  const status = "status" in r ? r.status : q.data === "envio" ? "enviado" : "entregue";
  await registrar({ categoria: "acao", acao: `pedido.simulacao_${q.data}`, descricao: `Simulou ${q.data} do pedido na homologação: ${ROTULO_STATUS[status].toLowerCase()}`, usuario: u, alvo: `pedido:${pid}`, ip: ctx.ip });
  revalidatePath("/admin/pedidos");
  return { ok: true as const, status };
}

/**
 * "Pagar na retirada": o cliente pagou no balcão. Confirma o pagamento (passa pelo antifraude como os
 * outros) e fica na auditoria. Vale na produção.
 */
export async function receberNaRetirada(id: string) {
  const u = await exigirUsuarioAcao("pedidos.alterar");
  const ctx = await contexto();
  const pid = Id.parse(id);
  const p = await repo.detalhePedido(pid);
  if (!p) return { ok: false as const, erro: "Pedido não encontrado." };
  if (p.formaPagamento !== "retirada") return { ok: false as const, erro: "Este pedido não é de pagar na retirada." };
  const r = await repo.confirmarPagamento(pid, "Pago na loja, na retirada", { tipo: "usuario", u, ctx });
  if (!r.ok) return r;
  await registrar({ categoria: "acao", acao: "pedido.pago_na_retirada", descricao: `Confirmou o pagamento na retirada do pedido #${p.numero}: ${ROTULO_STATUS[r.status].toLowerCase()}`, usuario: u, alvo: `pedido:${pid}`, ip: ctx.ip });
  revalidatePath("/admin/pedidos");
  return r;
}

/* ---------------------------------------------------------------- cupons */

export async function salvarCupom(entrada: unknown) {
  const u = await exigirUsuarioAcao("marketing");
  const r = await cupons.salvarCupom(entrada, u, await contexto());
  revalidatePath("/admin/cupons");
  return r;
}

export async function mudarAtivoCupom(id: string, ativo: boolean) {
  const u = await exigirUsuarioAcao("marketing");
  const r = await cupons.mudarAtivo(Id.parse(id), Boolean(ativo), u, await contexto());
  revalidatePath("/admin/cupons");
  return r;
}

export async function excluirCupom(id: string) {
  const u = await exigirUsuarioAcao("marketing");
  const r = await cupons.excluirCupom(Id.parse(id), u, await contexto());
  revalidatePath("/admin/cupons");
  return r;
}

export async function procurarProdutosCupom(q: string) {
  await exigirUsuarioAcao("marketing");
  return (await buscarProdutos(String(q ?? "").slice(0, 80))).slice(0, 20);
}

/* ---------------------------------------------------------------- frete */

export async function salvarFormaFrete(entrada: unknown) {
  const u = await exigirUsuarioAcao("usuarios");
  const r = await frete.salvarForma(entrada, u, await contexto());
  revalidatePath("/admin/configuracoes");
  return r;
}

export async function excluirFormaFrete(id: string) {
  const u = await exigirUsuarioAcao("usuarios");
  const r = await frete.excluirForma(Id.parse(id), u, await contexto());
  revalidatePath("/admin/configuracoes");
  return r;
}

export async function salvarFreteGratis(entrada: unknown) {
  const u = await exigirUsuarioAcao("usuarios");
  const r = await frete.salvarGratis(entrada, u, await contexto());
  revalidatePath("/admin/configuracoes");
  return r;
}

export async function excluirFreteGratis(id: string) {
  const u = await exigirUsuarioAcao("usuarios");
  const r = await frete.excluirGratis(Id.parse(id), u, await contexto());
  revalidatePath("/admin/configuracoes");
  return r;
}
