"use server";

/*
 * Ações do painel na expedição (Passo 22). Permissão "expedicao"; liberar um pedido retido exige
 * "antifraude.fila". Toda ação vai para a auditoria (quem, quando, o quê), sem dado pessoal.
 */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import { registrar } from "@/modules/auditoria";
import { ROTULO_STATUS } from "@/modules/pedidos";
import { ACOES_EXPEDICAO, normalizarCodigo, normalizarNf, normalizarTransportadora, type AcaoExpedicao } from "./regras";
import * as repo from "./repositorio";

const Id = z.string().uuid();

async function ip() {
  return (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || undefined;
}

export async function verFichaExpedicao(id: string) {
  await exigirUsuarioAcao("expedicao");
  return repo.fichaExpedicao(Id.parse(id));
}

export async function lerQuadroExpedicao() {
  await exigirUsuarioAcao("expedicao");
  return repo.quadroExpedicao();
}

const Entrada = z.object({
  id: Id,
  acao: z.enum(ACOES_EXPEDICAO),
  nf: z.string().max(20).optional(),
  transportadora: z.string().max(80).optional(),
  codigo: z.string().max(60).optional(),
});

const ACAO_AUDITORIA: Record<AcaoExpedicao, string> = { separar: "separou", nf: "informou a nota fiscal", pronto: "marcou pronto", despachar: "despachou", entregar: "marcou entregue" };

export async function avancarNaExpedicao(entrada: unknown) {
  const u = await exigirUsuarioAcao("expedicao");
  const e = Entrada.safeParse(entrada);
  if (!e.success) return { ok: false as const, erro: "Dados inválidos." };
  const d: repo.DadosAcao = {};
  if (e.data.acao === "nf") {
    const nf = normalizarNf(e.data.nf ?? "");
    if (!nf) return { ok: false as const, erro: "Número da nota fiscal: só números, até 9 dígitos." };
    d.nf = nf;
  }
  if (e.data.acao === "despachar") {
    const t = normalizarTransportadora(e.data.transportadora ?? "");
    if (!t) return { ok: false as const, erro: "Diga quem leva (ex.: Correios PAC, São Miguel)." };
    const c = normalizarCodigo(e.data.codigo ?? "", t);
    if (!c.ok) return { ok: false as const, erro: c.erro };
    Object.assign(d, { transportadora: t, codigo: c.codigo });
  }
  const r = await repo.avancarPedido(e.data.id, e.data.acao, d, { id: u.id, nome: u.nome });
  if (!r.ok) return r;
  const extra = d.nf ? ` (NF ${d.nf})` : d.codigo ? ` por ${d.transportadora} (${d.codigo})` : "";
  await registrar({ categoria: "acao", acao: `expedicao.${e.data.acao}`, descricao: `Expedição ${ACAO_AUDITORIA[e.data.acao]} o pedido #${r.numero}${extra}: ${ROTULO_STATUS[r.status].toLowerCase()}`, usuario: u, alvo: `pedido:${e.data.id}`, ip: await ip() });
  revalidatePath("/admin/expedicao");
  revalidatePath("/admin/pedidos");
  return r;
}

export async function liberarRetidoNaExpedicao(id: string, motivo: string) {
  const u = await exigirUsuarioAcao("antifraude.fila");
  const m = z.string().trim().min(3, "Diga por que libera (fica no histórico e na auditoria).").max(300).safeParse(motivo);
  if (!m.success) return { ok: false as const, erro: m.error.issues[0].message };
  const pid = Id.parse(id);
  const r = await repo.liberarRetido(pid, m.data, { id: u.id, nome: u.nome });
  if (!r.ok) return r;
  await registrar({ categoria: "acao", acao: "antifraude.liberar_despacho", descricao: `Liberou para despacho o pedido #${r.numero}, retido por dado na lista de bloqueio depois do pagamento`, usuario: u, alvo: `pedido:${pid}`, ip: await ip() });
  revalidatePath("/admin/expedicao");
  return r;
}

/** Etiquetas mandadas para a impressora: os que estavam em "Etiqueta" passam para "Pronto". */
export async function etiquetasImpressas(ids: unknown) {
  const u = await exigirUsuarioAcao("expedicao");
  const l = z.array(Id).min(1).max(100).safeParse(ids);
  if (!l.success) return { ok: false as const, erro: "Dados inválidos." };
  const n = await repo.marcarEtiquetasImpressas(l.data, { id: u.id, nome: u.nome });
  if (n) await registrar({ categoria: "acao", acao: "expedicao.pronto", descricao: `Expedição marcou ${n === 1 ? "1 pedido" : `${n} pedidos`} como pronto ao imprimir as etiquetas`, usuario: u, alvo: n === 1 ? "1 pedido" : `${n} pedidos`, ip: await ip() });
  revalidatePath("/admin/expedicao");
  return { ok: true as const, prontos: n };
}
