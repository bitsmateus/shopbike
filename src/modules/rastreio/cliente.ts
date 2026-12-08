/*
 * Chamadas à API de Conversões da Meta e ao Measurement Protocol do GA4 (Passo 26).
 * Os dois levam o segredo na URL: a URL nunca vai para log, erro nem tela (ver erroSeguro).
 */
import "server-only";
import { configRastreio, erroSeguro } from "./regras";

const TIMEOUT_MS = 10_000;
type Resultado = { ok: true; ms: number } | { ok: false; erro: string; tentarDeNovo: boolean; ms: number };

async function postar(url: string, corpo: unknown, segredos: (string | null)[]): Promise<Resultado> {
  const inicio = Date.now();
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    const texto = (await r.text()).slice(0, 1000);
    if (r.ok) return { ok: true, ms: Date.now() - inicio };
    let msg = texto;
    try {
      const j = JSON.parse(texto) as { error?: { message?: string } | string };
      msg = typeof j.error === "string" ? j.error : (j.error?.message ?? texto);
    } catch {
      /* texto puro */
    }
    return { ok: false, erro: erroSeguro(`respondeu ${r.status}: ${msg}`, segredos), tentarDeNovo: r.status >= 500 || r.status === 429, ms: Date.now() - inicio };
  } catch (e) {
    const nome = (e as Error).name;
    return { ok: false, erro: nome === "TimeoutError" ? `não respondeu em ${TIMEOUT_MS / 1000} s` : erroSeguro(`sem conexão (${(e as Error).message})`, segredos), tentarDeNovo: true, ms: Date.now() - inicio };
  }
}

export function postarMeta(corpo: unknown) {
  const c = configRastreio();
  return postar(`${c.urlMeta}/${c.pixelId}/events?access_token=${encodeURIComponent(c.metaToken ?? "")}`, corpo, [c.metaToken]);
}

export function postarGa4(corpo: unknown) {
  const c = configRastreio();
  return postar(`${c.urlGa4}/mp/collect?measurement_id=${encodeURIComponent(c.ga4Id ?? "")}&api_secret=${encodeURIComponent(c.ga4Segredo ?? "")}`, corpo, [c.ga4Segredo]);
}
