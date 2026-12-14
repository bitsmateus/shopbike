/*
 * Cliente da e.Rede (Itaú), API REST v2 com OAuth2 (client_credentials), Passo 17. Porta de
 * `lib/rede.js` da SB Place. O PV é o client_id e o token de integração é o client_secret; tudo
 * vem do ambiente e nada disso vai para o navegador.
 *
 * O cartão passa por aqui só em memória, a caminho da Rede: nunca é gravado nem escrito em log.
 * Erros e logs levam só status HTTP e código de retorno da Rede.
 */
import "server-only";
import { corpoPix, lerCobrancaPix, lerConsultaPix, type CobrancaPix, type ConsultaPix } from "./pix-regras";
import { aparelho3DS, configRede, lerAutorizacao, lerCancelamento, lerCaptura, lerConsulta, type Aparelho3DS, type Autorizacao, type Cartao, type Consulta } from "./regras";

const TIMEOUT_MS = 30_000;

let tokenGuardado: { valor: string; chave: string; expira: number } | null = null;
let urlTokenQueFunciona: string | null = null;

/** Para os testes trocarem de credencial sem reaproveitar o token anterior. */
export function esquecerToken() {
  tokenGuardado = null;
  urlTokenQueFunciona = null;
}

class FalhaAutenticacao extends Error {}

async function buscar(url: string, init: RequestInit) {
  return fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
}

async function tokenDeAcesso(forcar = false): Promise<string> {
  const cfg = configRede();
  const chave = `${cfg.pv}|${cfg.tokenUrls.join(",")}`;
  if (!forcar && tokenGuardado && tokenGuardado.chave === chave && tokenGuardado.expira > Date.now() + 30_000) return tokenGuardado.valor;
  const basic = Buffer.from(`${cfg.pv}:${cfg.token}`).toString("base64");
  const urls = urlTokenQueFunciona && cfg.tokenUrls.includes(urlTokenQueFunciona) ? [urlTokenQueFunciona, ...cfg.tokenUrls.filter((u) => u !== urlTokenQueFunciona)] : cfg.tokenUrls;
  const problemas: string[] = [];
  for (const url of urls) {
    try {
      const r = await buscar(url, { method: "POST", headers: { authorization: `Basic ${basic}`, "content-type": "application/x-www-form-urlencoded" }, body: "grant_type=client_credentials" });
      const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
      if (r.ok && typeof d.access_token === "string") {
        const ttl = Number(d.expires_in) || 300;
        tokenGuardado = { valor: d.access_token, chave, expira: Date.now() + ttl * 1000 };
        urlTokenQueFunciona = url;
        return d.access_token;
      }
      // só o status e o erro da Rede, nunca as credenciais
      const por = String(d.error_description ?? d.error ?? d.message ?? "").slice(0, 120);
      problemas.push(`${new URL(url).pathname} → HTTP ${r.status}${por ? ` (${por})` : ""}`);
    } catch (e) {
      problemas.push(`${new URL(url).pathname} → ${(e as Error).name === "TimeoutError" ? "sem resposta" : "erro de conexão"}`);
    }
  }
  throw new FalhaAutenticacao(`Rede: falha na autenticação: ${problemas.join("; ")}`);
}

/** Chamada autenticada; token vencido (401) renova e tenta uma vez. */
async function chamar(url: string, init: RequestInit): Promise<{ status: number; corpo: Record<string, unknown> | null }> {
  for (let i = 0; i < 2; i++) {
    const token = await tokenDeAcesso(i > 0);
    const r = await buscar(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });
    if (r.status !== 401 || i === 1) return { status: r.status, corpo: (await r.json().catch(() => null)) as Record<string, unknown> | null };
  }
  throw new Error("inalcançável");
}

export type Autorizar = {
  referencia: string;
  valorCentavos: number;
  parcelas: number;
  cartao: Cartao;
  /** 3DS 2: dados do navegador e para onde o banco devolve o cliente */
  tresDS?: { aparelho?: Aparelho3DS; navegador: string; urlSucesso: string; urlFalha: string };
};

/** Autoriza sem capturar (decisão do Passo 8): a captura segue o antifraude. Nunca lança. */
export async function autorizar(a: Autorizar): Promise<Autorizacao> {
  const cfg = configRede();
  const autenticacao = a.tresDS
    ? {
        threeDSecure: { embedded: true, onFailure: "decline", threeDIndicator: "2", userAgent: a.tresDS.navegador.slice(0, 500), device: aparelho3DS(a.tresDS.aparelho) },
        urls: [
          { kind: "threeDSecureSuccess", url: a.tresDS.urlSucesso },
          { kind: "threeDSecureFailure", url: a.tresDS.urlFalha },
        ],
      }
    : {};
  try {
    const r = await chamar(`${cfg.apiUrl}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        capture: false,
        kind: "credit",
        reference: a.referencia,
        amount: a.valorCentavos,
        installments: a.parcelas,
        cardholderName: a.cartao.titular,
        cardNumber: a.cartao.numero,
        expirationMonth: a.cartao.mes,
        expirationYear: a.cartao.ano,
        securityCode: a.cartao.cvv,
        ...(cfg.softDescriptor ? { softDescriptor: cfg.softDescriptor } : {}),
        subscription: false,
        origin: 1,
        ...autenticacao,
      }),
    });
    return lerAutorizacao(r.status, r.corpo);
  } catch (e) {
    const vazio = { tid: "", nsu: "", autorizacao: "", codigo: "", mensagem: "" };
    if (e instanceof FalhaAutenticacao) return { resultado: "recusado", dados: vazio, erroConfig: e.message };
    return { resultado: "desconhecido", dados: vazio };
  }
}

/** Consulta pelo TID (quando já existe) ou pela referência. Nunca lança. */
export async function consultar(q: { tid?: string | null; referencia: string }): Promise<Consulta | { erro: string }> {
  const cfg = configRede();
  const url = q.tid ? `${cfg.apiUrl}/${encodeURIComponent(q.tid)}` : `${cfg.apiUrl}?reference=${encodeURIComponent(q.referencia)}`;
  try {
    const r = await chamar(url, { method: "GET", headers: { accept: "application/json" } });
    return lerConsulta(r.status, r.corpo);
  } catch (e) {
    return { erro: e instanceof FalhaAutenticacao ? e.message : "Não foi possível falar com a Rede agora." };
  }
}

/** Captura a autorização (valor inteiro). Nunca lança. */
export async function capturar(tid: string, valorCentavos: number): Promise<{ ok: boolean; codigo: string; mensagem: string }> {
  const cfg = configRede();
  try {
    const r = await chamar(`${cfg.apiUrl}/${encodeURIComponent(tid)}`, { method: "PUT", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ amount: valorCentavos }) });
    return lerCaptura(r.status, r.corpo);
  } catch (e) {
    return { ok: false, codigo: "", mensagem: e instanceof FalhaAutenticacao ? e.message : "sem resposta da Rede" };
  }
}

/** Cancela a autorização (ou estorna, se já capturada). Nunca lança. */
export async function cancelar(tid: string, valorCentavos: number): Promise<{ ok: boolean; codigo: string; mensagem: string }> {
  const cfg = configRede();
  try {
    const r = await chamar(`${cfg.apiUrl}/${encodeURIComponent(tid)}/refunds`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ amount: valorCentavos }) });
    return lerCancelamento(r.status, r.corpo);
  } catch (e) {
    return { ok: false, codigo: "", mensagem: e instanceof FalhaAutenticacao ? e.message : "sem resposta da Rede" };
  }
}

/* ================================================================ Pix (Passo 18) */

/** Gera o QR do Pix. Nunca lança: sem resposta vira falha (o cliente gera outro). */
export async function cobrarPix(referencia: string, valorCentavos: number, venceEm: Date): Promise<CobrancaPix> {
  const cfg = configRede();
  try {
    const r = await chamar(cfg.apiUrl, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(corpoPix(referencia, valorCentavos, venceEm)) });
    return lerCobrancaPix(r.status, r.corpo);
  } catch (e) {
    if (e instanceof FalhaAutenticacao) return { ok: false, tid: "", codigo: "", mensagem: e.message, erroConfig: true };
    return { ok: false, tid: "", codigo: "", mensagem: "sem resposta da Rede" };
  }
}

/** Consulta a cobrança Pix pelo TID. Nunca lança. */
export async function consultarPix(tid: string): Promise<ConsultaPix | { erro: string }> {
  const cfg = configRede();
  try {
    const r = await chamar(`${cfg.apiUrl}/${encodeURIComponent(tid)}`, { method: "GET", headers: { accept: "application/json" } });
    return lerConsultaPix(r.status, r.corpo);
  } catch (e) {
    return { erro: e instanceof FalhaAutenticacao ? e.message : "Não foi possível falar com a Rede agora." };
  }
}
