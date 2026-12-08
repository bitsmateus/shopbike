/*
 * Chamadas HTTP à API Z-PRO da NX (CRM), Passo 26. O token vai só no cabeçalho Authorization;
 * nenhuma mensagem de erro leva token, corpo enviado ou número de telefone (ver `textoSeguro`).
 */
import "server-only";
import { configCrm, lerRespostaNx, textoSeguro } from "./regras";

const TIMEOUT_MS = 15_000;

export type RespostaNx = Awaited<ReturnType<typeof postarNx>>;

/** POST em uma rota da API externa (ex.: "createOpportunity"). Nunca lança: erro de rede vira { ok: false }. */
export async function postarNx(rota: string, corpo: unknown) {
  const cfg = configCrm();
  const token = process.env.NX_API_TOKEN ?? "";
  const inicio = Date.now();
  try {
    const r = await fetch(`${cfg.base}/${rota}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    const lido = lerRespostaNx(r.status, (await r.text()).slice(0, 2000));
    return lido.ok ? { ...lido, ms: Date.now() - inicio } : { ...lido, erro: textoSeguro(lido.erro, token), ms: Date.now() - inicio };
  } catch (e) {
    const nome = (e as Error).name;
    const erro = nome === "TimeoutError" ? `o CRM NX não respondeu em ${TIMEOUT_MS / 1000} s` : `sem conexão com o CRM NX (${textoSeguro((e as Error).message, token)})`;
    return { ok: false as const, erro, tentarDeNovo: true, ms: Date.now() - inicio };
  }
}
