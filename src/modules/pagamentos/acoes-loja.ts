"use server";

/*
 * Pagamento com cartão e Pix na página do pedido (Passos 17 e 18). O cartão chega aqui, é conferido com Zod e
 * segue só em memória para a Rede: não vai para log, banco nem resposta (CLAUDE.md).
 */
import QRCode from "qrcode";
import { z } from "zod";
import { comprasLigadas, MENSAGEM_COMPRAS_FECHADAS } from "@/modules/loja/compras";
import { contexto } from "@/modules/pedidos/borda";
import { conferirPixDoPedido, gerarPix } from "./pix";
import { pagarComCartao, pagarComDoisCartoes, pagarComPixECartao, pagarComPixEDoisCartoes, type ResultadoCartao } from "./repositorio";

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
const EntradaPix = z.object({ token: z.string().min(10).max(100), cartao: Cartao, cartaoCentavos: z.number().int().positive().max(100_000_000), aparelho: Aparelho });
const Centavos = z.number().int().positive().max(100_000_000);
const EntradaPixDois = z.object({ token: z.string().min(10).max(100), cartoes: z.tuple([Cartao, Cartao]), cartoesCentavos: z.tuple([Centavos, Centavos]), aparelho: Aparelho });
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

/** Pix + cartão (Passo 19): o cartão só em memória; o QR do resto aparece na página depois da autorização. */
export async function pagarComPixECartaoNaLoja(bruto: unknown): Promise<ResultadoCartao> {
  if (!comprasLigadas()) return { ok: false, erro: MENSAGEM_COMPRAS_FECHADAS };
  const e = EntradaPix.safeParse(bruto);
  if (!e.success) return { ok: false, erro: "Confira os dados do cartão e o valor no cartão." };
  try {
    return await pagarComPixECartao(e.data.token, { cartao: e.data.cartao, cartaoCentavos: e.data.cartaoCentavos, aparelho: e.data.aparelho }, await contexto());
  } catch {
    console.log(JSON.stringify({ nivel: "erro", evento: "rede.pagamento_falhou", pix: true }));
    return FALHOU;
  }
}

/** Pix + 2 cartões: os dois cartões só em memória; o QR do resto aparece depois das duas autorizações. */
export async function pagarComPixEDoisCartoesNaLoja(bruto: unknown): Promise<ResultadoCartao> {
  if (!comprasLigadas()) return { ok: false, erro: MENSAGEM_COMPRAS_FECHADAS };
  const e = EntradaPixDois.safeParse(bruto);
  if (!e.success) return { ok: false, erro: "Confira os dados dos cartões e o valor de cada um." };
  try {
    return await pagarComPixEDoisCartoes(e.data.token, { cartoes: e.data.cartoes, cartoesCentavos: e.data.cartoesCentavos, aparelho: e.data.aparelho }, await contexto());
  } catch {
    console.log(JSON.stringify({ nivel: "erro", evento: "rede.pagamento_falhou", cartoes: 2, pix: true }));
    return FALHOU;
  }
}

/* ================================================================ Pix (Passo 18) */

const Token = z.string().regex(/^[A-Za-z0-9_-]{32}$/);
export type PixNaLoja = { ok: true; copiaECola: string; imagem: string; venceEm: string; valorCentavos: number } | { ok: true; pago: true } | { ok: false; erro: string };

/** QR do Pix do pedido (o que ainda vale ou um novo). A imagem é desenhada aqui, a partir do copia e cola. */
export async function gerarPixNaLoja(bruto: unknown): Promise<PixNaLoja> {
  if (!comprasLigadas()) return { ok: false, erro: MENSAGEM_COMPRAS_FECHADAS };
  const t = Token.safeParse(bruto);
  if (!t.success) return { ok: false, erro: "Pedido não encontrado." };
  try {
    const r = await gerarPix(t.data, await contexto());
    if (!r.ok || "pago" in r) return r;
    const imagem = await QRCode.toDataURL(r.qr.copiaECola, { margin: 1, width: 480, errorCorrectionLevel: "M" });
    return { ok: true, ...r.qr, imagem };
  } catch {
    console.log(JSON.stringify({ nivel: "erro", evento: "rede.pix_falhou" }));
    return { ok: false, erro: "Não conseguimos gerar o Pix agora. Tente de novo em instantes." };
  }
}

/** A página pergunta se o Pix já foi pago (consulta a Rede, no máximo a cada poucos segundos). */
export async function conferirPixNaLoja(bruto: unknown): Promise<"pago" | "aguardando" | "vencido"> {
  const t = Token.safeParse(bruto);
  if (!t.success) return "vencido";
  try {
    return await conferirPixDoPedido(t.data);
  } catch {
    return "aguardando";
  }
}
