"use server";

/*
 * Server functions do painel para o antifraude (Passos 20 e 21).
 * "antifraude.fila": ver a fila e o risco dos pedidos, incluir na lista de bloqueio.
 * "antifraude.regras": mudar regras e faixas, tirar da lista de bloqueio.
 * Toda mudança vai para a auditoria (no repositório).
 */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import { moldeEmail, enviarEmail, smtpConfigurado } from "@/modules/email";
import { estornarPedidoNaRede } from "@/modules/pagamentos/repositorio";
import { decidirPedido, marcarEstornoFeito, reavaliarPedidos } from "@/modules/pedidos/repositorio";
import { ACOES_RISCO, SITUACOES_CHARGEBACK, TIPOS_CHARGEBACK } from "./decisao";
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

/* ================================================================ decisões, documento e chargeback (Passo 21) */

const Decisao = z.object({ pedidoId: Id, acao: z.enum(ACOES_RISCO), motivo: z.string().max(300).default("") });

/** Aprovar, pedir documento, recusar ou recusar e bloquear (auditado no repositório). */
export async function decidir(entrada: unknown) {
  const u = await exigirUsuarioAcao("antifraude.fila");
  const e = Decisao.safeParse(entrada);
  if (!e.success) return { ok: false as const, erro: "Decisão inválida." };
  const r = await decidirPedido(e.data.pedidoId, e.data.acao, e.data.motivo, u, await contexto());
  if (!r.ok) return r;
  let emailEnviado = false;
  if (r.documento && smtpConfigurado()) {
    const primeiro = r.documento.nome.split(/\s+/)[0] ?? "";
    const validade = r.documento.expiraEm.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    const m = moldeEmail({
      painel: false,
      titulo: `Confirme seu pedido #${r.numero}`,
      paragrafos: [
        `Olá${primeiro ? `, ${primeiro}` : ""}! Para liberar o seu pedido com segurança, precisamos confirmar que é você quem está comprando.`,
        "É rápido: pelo link abaixo, envie uma foto do seu documento (RG ou CNH) e uma selfie segurando o mesmo documento.",
        `O link vale até ${validade}. As fotos ficam guardadas com acesso restrito e são apagadas depois da conferência.`,
      ],
      botao: { texto: "Enviar documento", url: r.documento.link },
      rodape: "Se você não fez este pedido, responda este e-mail ou fale com a gente no WhatsApp.",
    });
    emailEnviado = await enviarEmail({ para: r.documento.email, assunto: `ShopBike · confirme seu pedido #${r.numero}`, texto: m.texto, html: m.html })
      .then((r) => !r.bloqueado)
      .catch((err) => {
        console.log(JSON.stringify({ nivel: "aviso", evento: "antifraude.email_documento_falhou", motivo: err instanceof Error ? err.message : String(err) }));
        return false;
      });
  }
  atualizar();
  return { ok: true as const, numero: r.numero, status: r.status, link: r.documento?.link ?? null, emailEnviado, efeito: r.efeito ?? null };
}

/** Pedidos de documento do pedido (com o link enquanto vale). */
export async function verDocumentos(pedidoId: string) {
  await exigirUsuarioAcao("antifraude.fila");
  return repo.documentosDoPedido(Id.parse(pedidoId));
}

const Chargeback = z.object({
  numero: z.coerce.number().int().positive("Informe o número do pedido."),
  tipo: z.enum(TIPOS_CHARGEBACK),
  valorCentavos: z.number().int().positive("Informe o valor."),
  motivo: z.string().trim().min(3, "Escreva o motivo.").max(300),
  recebidoEm: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data."),
  situacao: z.enum(SITUACOES_CHARGEBACK).nullable().default(null),
  bloquear: z.boolean().default(true),
});

/** Registra chargeback ou fraude confirmada; com "bloquear", os dados vão para a lista e os ligados são reavaliados. */
export async function registrarChargeback(entrada: unknown) {
  const u = await exigirUsuarioAcao("antifraude.fila");
  const e = Chargeback.safeParse(entrada);
  if (!e.success) return { ok: false as const, erro: e.error.issues[0].message };
  // data informada é do dia, no horário de Brasília (meio-dia, para não cair no dia anterior)
  const recebidoEm = new Date(`${e.data.recebidoEm}T12:00:00-03:00`);
  const r = await repo.registrarChargeback({ ...e.data, recebidoEm }, u, await contexto());
  if (!r.ok) return r;
  const efeito = r.dados.length ? await reavaliarPedidos(await repo.pedidosComDado(r.dados), u.nome) : { reavaliados: 0, barrados: 0 };
  atualizar();
  return { ok: true as const, incluidos: r.incluidos, ...efeito };
}

export async function mudarSituacaoChargeback(id: string, situacao: string) {
  const u = await exigirUsuarioAcao("antifraude.fila");
  const s = z.enum(SITUACOES_CHARGEBACK).safeParse(situacao);
  if (!s.success) return { ok: false as const, erro: "Situação inválida." };
  const r = await repo.mudarSituacaoChargeback(Id.parse(id), s.data, u, await contexto());
  atualizar();
  return r;
}

/** Estorno pendente de pedido pago no cartão: a Rede devolve (Passo 17). Auditado no repositório. */
export async function estornarNaRede(pedidoId: string) {
  const u = await exigirUsuarioAcao("pagamentos.estornar");
  const r = await estornarPedidoNaRede(Id.parse(pedidoId), u, await contexto());
  atualizar();
  return r;
}

/** Estorno feito por fora (portal da Rede ou banco; Pix até o Passo 18). */
export async function marcarEstorno(pedidoId: string) {
  const u = await exigirUsuarioAcao("pagamentos.estornar");
  const r = await marcarEstornoFeito(Id.parse(pedidoId), u, await contexto());
  atualizar();
  return r;
}
