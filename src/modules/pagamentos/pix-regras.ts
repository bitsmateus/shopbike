/*
 * Pix pela e.Rede (Passo 18): regras puras, com teste. O cliente HTTP fica em ./rede.ts e o fluxo do
 * pedido em ./pix.ts.
 *
 * Formato da Rede (manual, seção Pix; conferido no código de outra integração, porque o portal da Rede
 * não abre para leitura automática):
 * - cobrança: POST /v2/transactions com { kind: "pix", reference, amount, qrCode: { dateTimeExpiration } };
 * - resposta: tid, returnCode "00" e qrCodeResponse { qrCodeData (copia e cola), qrCodeImage, dateTimeExpiration };
 * - consulta: GET /v2/transactions/{tid}: pendente em qrCodeResponse.status = "Pending"; pago em
 *   authorization.status = "Approved"; "Canceled"; returnCode 3036 = QR vencido;
 * - aviso (webhook): { events: ["PV.UPDATE_TRANSACTION_PIX" | "PV.REFUND_PIX"], data: { id | qrcode } }.
 * TODO(confirmar) no sandbox da Rede: o formato de dateTimeExpiration (sem fuso, hora de Brasília), o prazo
 * mínimo e máximo do QR, e se a consulta devolve o CPF de quem pagou (sinal do antifraude, ESPECIFICACAO 5.8).
 */

type Env = Record<string, string | undefined>;
type Corpo = Record<string, unknown> | null | undefined;

/** Pix na loja: Rede configurada + REDE_PIX=sim (o Pix precisa estar habilitado no PV). */
export const pixLigado = (env: Env = process.env) => env.REDE_PIX === "sim";

/** QR gerados por pedido (cada QR vencido ou com erro conta uma). */
export const MAX_PIX_POR_PEDIDO = 5;
/** O QR vence antes da reserva do pedido: dá tempo de a consulta ver o pagamento antes de o pedido expirar. */
export const MARGEM_QR_MIN = 2;
/** Prazo mínimo do QR: com menos que isso, o cliente nem consegue pagar. */
export const QR_MINIMO_MIN = 5;
/** A página e a rotina não consultam a mesma cobrança mais que uma vez nesse intervalo. */
export const INTERVALO_CONSULTA_MS = 4_000;

/** Referência na Rede: número do pedido + P + tentativa (10234P2). Até 16 caracteres, só letras e números. */
export const referenciaPix = (numero: number, tentativa: number) => `${numero}P${tentativa}`.slice(0, 16);

/**
 * Até quando o QR vale: a reserva do pedido menos a margem. `null` = não dá tempo de pagar
 * (o pedido vence antes do prazo mínimo).
 */
export function validadeDoQr(reservaAte: Date | null, agora = new Date()): Date | null {
  const fim = reservaAte ? reservaAte.getTime() - MARGEM_QR_MIN * 60_000 : agora.getTime() + 30 * 60_000;
  return fim - agora.getTime() < QR_MINIMO_MIN * 60_000 ? null : new Date(Math.floor(fim / 1000) * 1000);
}

/** Data/hora de Brasília no formato do vencimento do QR: AAAA-MM-DDThh:mm:ss. */
export function horaDeBrasilia(d: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

/** Corpo da cobrança Pix. Valor em centavos. */
export const corpoPix = (referencia: string, valorCentavos: number, venceEm: Date) => ({ kind: "pix", reference: referencia, amount: valorCentavos, qrCode: { dateTimeExpiration: horaDeBrasilia(venceEm) } });

const texto = (v: unknown) => (v == null ? "" : String(v));

export type CobrancaPix = { ok: true; tid: string; copiaECola: string; codigo: string } | { ok: false; tid: string; codigo: string; mensagem: string; erroConfig?: boolean };

/** Resposta da cobrança. Sucesso = returnCode "00" com tid e o copia e cola. */
export function lerCobrancaPix(httpStatus: number, b: Corpo): CobrancaPix {
  const qr = ((b?.qrCodeResponse ?? {}) as Record<string, unknown>) || {};
  const codigo = texto(b?.returnCode);
  const tid = texto(b?.tid);
  const copiaECola = typeof qr.qrCodeData === "string" ? qr.qrCodeData : "";
  if (codigo === "00" && tid && copiaECola) return { ok: true, tid, copiaECola, codigo };
  // 401/403: credencial ou Pix não habilitado no PV (configuração, não culpa do cliente)
  return { ok: false, tid, codigo, mensagem: texto(b?.returnMessage ?? b?.message).slice(0, 200) || `HTTP ${httpStatus}`, erroConfig: httpStatus === 401 || httpStatus === 403 };
}

export type StatusPix = "pendente" | "pago" | "cancelado" | "expirado";
export type ConsultaPix = { status: StatusPix | null; codigo: string; mensagem: string; /** TODO(confirmar): campo do CPF de quem pagou */ pagadorDocumento: string | null };

/** Consulta da cobrança. `status: null` = resposta que não deu para entender (tenta de novo depois). */
export function lerConsultaPix(httpStatus: number, b: Corpo): ConsultaPix | { erro: string } {
  if (httpStatus >= 500 || httpStatus === 0) return { erro: `Rede indisponível (HTTP ${httpStatus})` };
  if (httpStatus === 401 || httpStatus === 403) return { erro: `Rede recusou a consulta (HTTP ${httpStatus})` };
  const bloco = ((b?.authorization ?? b?.qrCodeResponse ?? {}) as Record<string, unknown>) || {};
  const codigo = texto(b?.returnCode ?? bloco.returnCode);
  const mensagem = texto(b?.returnMessage ?? bloco.returnMessage).slice(0, 200);
  const doc = [bloco.payerDocument, (bloco.payer as Record<string, unknown> | undefined)?.document].find((x) => typeof x === "string" && /^\d{11,14}$/.test(x)) as string | undefined;
  const base = { codigo, mensagem, pagadorDocumento: doc ?? null };
  if (codigo === "3036") return { ...base, status: "expirado" };
  const s = texto(bloco.status).toLowerCase();
  if (s === "approved") return { ...base, status: "pago" };
  if (s === "canceled" || s === "cancelled") return { ...base, status: "cancelado" };
  if (s === "pending") return { ...base, status: "pendente" };
  return { ...base, status: null };
}

/** Do aviso da Rede, só o TID e os eventos. O aviso nunca vale sozinho: o sistema consulta a Rede. */
export function lerAvisoPix(b: unknown): { tid: string | null; eventos: string[] } {
  const j = (b && typeof b === "object" ? b : {}) as Record<string, unknown>;
  const d = (j.data && typeof j.data === "object" ? j.data : {}) as Record<string, unknown>;
  const tid = [d.id, d.qrcode, d.tid].find((x) => typeof x === "string" && /^[A-Za-z0-9]{6,40}$/.test(x)) as string | undefined;
  const eventos = Array.isArray(j.events) ? j.events.filter((e): e is string => typeof e === "string").map((e) => e.slice(0, 60)).slice(0, 10) : [];
  return { tid: tid ?? null, eventos };
}

export const ROTULO_STATUS_PIX: Record<string, string> = {
  gerando: "Gerando QR",
  pendente: "Aguardando pagamento",
  pago: "Pago",
  expirado: "QR vencido",
  cancelado: "Cancelado",
  erro: "Erro ao gerar",
};
