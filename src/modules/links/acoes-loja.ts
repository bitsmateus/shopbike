"use server";

/*
 * O cliente confirma o link de pagamento (/pagar/<token>): mesmas validações do checkout
 * (src/modules/pedidos/borda.ts) e o mesmo antifraude. Nada de dado de cartão passa por aqui.
 */
import { z } from "zod";
import { aparelho, comDestinatario, Contato, contexto, Endereco, rastreio } from "@/modules/pedidos/borda";
import { FORMAS_ONLINE } from "@/modules/pedidos/regras";
import { comprasLigadas, MENSAGEM_COMPRAS_FECHADAS } from "@/modules/loja/compras";
import * as repo from "./repositorio";

const Pagar = z.object({
  contato: Contato,
  aceitaWhatsapp: z.boolean(),
  endereco: Endereco,
  forma: z.enum(FORMAS_ONLINE),
  parcelas: z.number().int().min(1).max(21),
  totalEsperado: z.number().int().min(0),
});

export type RespostaPagar = { ok: true; token: string } | { ok: false; erro: string; mudou?: boolean };

export async function pagarLink(token: string, entrada: unknown): Promise<RespostaPagar> {
  if (!comprasLigadas()) return { ok: false, erro: MENSAGEM_COMPRAS_FECHADAS };
  const r = Pagar.safeParse(entrada);
  if (!r.success) return { ok: false, erro: r.error.issues[0]?.message ?? "Confira os dados." };
  const t = z.string().max(64).safeParse(token);
  if (!t.success) return { ok: false, erro: "Link inválido." };
  const e = r.data;
  const res = await repo.pagarLink(t.data, { ...e, endereco: comDestinatario(e.endereco, e.contato.nome) }, { ...(await contexto()), aparelho: await aparelho(), rastreio: await rastreio() });
  return res.ok ? { ok: true, token: res.token } : res;
}
