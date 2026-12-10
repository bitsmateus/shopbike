"use server";

/*
 * Pagamento com cartão na página do pedido (Passo 17). O cartão chega aqui, é conferido com Zod e
 * segue só em memória para a Rede: não vai para log, banco nem resposta (CLAUDE.md).
 */
import { z } from "zod";
import { contexto } from "@/modules/pedidos/borda";
import { pagarComCartao, type ResultadoCartao } from "./repositorio";

const Entrada = z.object({
  token: z.string().min(10).max(100),
  cartao: z.object({
    numero: z.string().max(30),
    cvv: z.string().max(4),
    mes: z.string().max(2),
    ano: z.string().max(4),
    titular: z.string().max(60),
  }),
  aparelho: z
    .object({ colorDepth: z.number().optional(), screenHeight: z.number().optional(), screenWidth: z.number().optional(), timeZoneOffset: z.number().optional() })
    .partial()
    .optional()
    .catch(undefined),
});

export async function pagarComCartaoNaLoja(bruto: unknown): Promise<ResultadoCartao> {
  const e = Entrada.safeParse(bruto);
  // a mensagem de erro do Zod nunca volta (poderia repetir o que foi digitado)
  if (!e.success) return { ok: false, erro: "Confira os dados do cartão." };
  try {
    return await pagarComCartao(e.data.token, { cartao: e.data.cartao, aparelho: e.data.aparelho }, await contexto());
  } catch {
    console.log(JSON.stringify({ nivel: "erro", evento: "rede.pagamento_falhou" }));
    return { ok: false, erro: "Não foi possível processar o pagamento agora. Nada foi cobrado. Tente de novo em instantes." };
  }
}
