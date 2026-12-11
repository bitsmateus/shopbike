"use server";

/*
 * Pagamento com cartão na página do pedido (Passo 17). O cartão chega aqui, é conferido com Zod e
 * segue só em memória para a Rede: não vai para log, banco nem resposta (CLAUDE.md).
 */
import { z } from "zod";
import { comprasLigadas, MENSAGEM_COMPRAS_FECHADAS } from "@/modules/loja/compras";
import { contexto } from "@/modules/pedidos/borda";
import { pagarComCartao, pagarComDoisCartoes, type ResultadoCartao } from "./repositorio";

const Cartao = z.object({
  numero: z.string().max(30),
  cvv: z.string().max(4),
  mes: z.string().max(2),
  ano: z.string().max(4),
  titular: z.string().max(60),
});
const Aparelho = z
  .object({ colorDepth: z.number().optional(), screenHeight: z.number().optional(), screenWidth: z.number().optional(), timeZoneOffset: z.number().optional() })
  .partial()
  .optional()
  .catch(undefined);

const Entrada = z.object({ token: z.string().min(10).max(100), cartao: Cartao, aparelho: Aparelho });
const EntradaDois = z.object({ token: z.string().min(10).max(100), cartoes: z.tuple([Cartao, Cartao]), primeiraCentavos: z.number().int().positive().max(100_000_000), aparelho: Aparelho });

const FALHOU: ResultadoCartao = { ok: false, erro: "Não foi possível processar o pagamento agora. Nada foi cobrado. Tente de novo em instantes." };

export async function pagarComCartaoNaLoja(bruto: unknown): Promise<ResultadoCartao> {
  if (!comprasLigadas()) return { ok: false, erro: MENSAGEM_COMPRAS_FECHADAS };
  const e = Entrada.safeParse(bruto);
  // a mensagem de erro do Zod nunca volta (poderia repetir o que foi digitado)
  if (!e.success) return { ok: false, erro: "Confira os dados do cartão." };
  try {
    return await pagarComCartao(e.data.token, { cartao: e.data.cartao, aparelho: e.data.aparelho }, await contexto());
  } catch {
    console.log(JSON.stringify({ nivel: "erro", evento: "rede.pagamento_falhou" }));
    return FALHOU;
  }
}

/** 2 cartões (Passo 19): mesmo cuidado, os dois só em memória. */
export async function pagarComDoisCartoesNaLoja(bruto: unknown): Promise<ResultadoCartao> {
  if (!comprasLigadas()) return { ok: false, erro: MENSAGEM_COMPRAS_FECHADAS };
  const e = EntradaDois.safeParse(bruto);
  if (!e.success) return { ok: false, erro: "Confira os dados dos cartões e o valor de cada um." };
  try {
    return await pagarComDoisCartoes(e.data.token, { cartoes: e.data.cartoes, primeiraCentavos: e.data.primeiraCentavos, aparelho: e.data.aparelho }, await contexto());
  } catch {
    console.log(JSON.stringify({ nivel: "erro", evento: "rede.pagamento_falhou", cartoes: 2 }));
    return FALHOU;
  }
}
