/*
 * Cliente mínimo do Meilisearch (API REST, sem dependência nova). Só no servidor: a chave nunca vai
 * para o navegador. Tempo limite curto: se a busca cair, a loja usa a busca reserva no Postgres.
 */
import "server-only";
import { CONFIG_INDICE, type DocumentoBusca } from "./regras";

const TEMPO_LIMITE_MS = 2_500;

export function meiliConfigurado() {
  return !!process.env.MEILISEARCH_URL;
}

/** Nome do índice (prefixo por ambiente: testes não mexem no índice do dia a dia). */
export const nomeIndice = (sufixo = "") => `${process.env.MEILISEARCH_PREFIXO ?? ""}produtos${sufixo}`;

export class ErroMeili extends Error {}

/** Depois de uma queda, a loja vai direto para a busca reserva por este tempo (não espera o limite a cada busca). */
const PAUSA_APOS_QUEDA_MS = 30_000;
let foraDoArAte = 0;

async function req<T = unknown>(metodo: string, caminho: string, corpo?: unknown, tempo = TEMPO_LIMITE_MS, conferirPausa = true): Promise<T> {
  const base = process.env.MEILISEARCH_URL?.replace(/\/+$/, "");
  if (!base) throw new ErroMeili("MEILISEARCH_URL vazia");
  if (conferirPausa && Date.now() < foraDoArAte) throw new ErroMeili("Meilisearch fora do ar (aguardando para tentar de novo)");
  const chave = process.env.MEILISEARCH_CHAVE;
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { "content-type": "application/json", ...(chave ? { authorization: `Bearer ${chave}` } : {}) },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    signal: AbortSignal.timeout(tempo),
    cache: "no-store",
  }).catch((e: Error) => {
    foraDoArAte = Date.now() + PAUSA_APOS_QUEDA_MS;
    throw new ErroMeili(`Meilisearch fora do ar (${e.name === "TimeoutError" ? "tempo esgotado" : e.message})`);
  });
  foraDoArAte = 0;
  if (r.status === 404 && metodo === "GET") throw new ErroMeili("404");
  if (!r.ok) throw new ErroMeili(`Meilisearch respondeu ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return (r.status === 204 ? undefined : await r.json()) as T;
}

type Tarefa = { taskUid: number };

/** Espera a tarefa (o Meilisearch grava em segundo plano). Usado na reconstrução e nos testes. */
export async function esperar(t: Tarefa | number, limiteMs = 60_000) {
  const uid = typeof t === "number" ? t : t.taskUid;
  const fim = Date.now() + limiteMs;
  for (let espera = 50; Date.now() < fim; espera = Math.min(espera * 2, 500)) {
    const s = await req<{ status: string; error?: { message: string } }>("GET", `/tasks/${uid}`);
    if (s.status === "succeeded") return;
    if (s.status === "failed" || s.status === "canceled") throw new ErroMeili(`Tarefa ${uid} ${s.status}: ${s.error?.message ?? ""}`);
    await new Promise((ok) => setTimeout(ok, espera));
  }
  throw new ErroMeili(`Tarefa ${uid} não terminou em ${limiteMs / 1000}s`);
}

export async function saude(): Promise<{ ok: boolean; documentos: number | null; erro?: string }> {
  if (!meiliConfigurado()) return { ok: false, documentos: null, erro: "não configurado" };
  try {
    await req("GET", "/health", undefined, TEMPO_LIMITE_MS, false); // o painel sempre confere de verdade
    const s = await req<{ numberOfDocuments: number }>("GET", `/indexes/${nomeIndice()}/stats`).catch((e) => {
      if (e instanceof ErroMeili && e.message === "404") return { numberOfDocuments: 0 };
      throw e;
    });
    return { ok: true, documentos: s.numberOfDocuments };
  } catch (e) {
    return { ok: false, documentos: null, erro: (e as Error).message };
  }
}

/** Cria o índice (se faltar) e grava a configuração e os sinônimos. */
export async function configurarIndice(sinonimos: Record<string, string[]>, indice = nomeIndice()) {
  // criar é uma tarefa: se o índice já existe, ela falha com "already exists" e segue
  await esperar(await req<Tarefa>("POST", "/indexes", { uid: indice, primaryKey: "id" })).catch((e) => {
    if (!(e instanceof ErroMeili && /already exists/i.test(e.message))) throw e;
  });
  return req<Tarefa>("PATCH", `/indexes/${indice}/settings`, { ...CONFIG_INDICE, synonyms: sinonimos });
}

export async function enviarDocumentos(docs: DocumentoBusca[], indice = nomeIndice()) {
  return req<Tarefa>("POST", `/indexes/${indice}/documents?primaryKey=id`, docs, 30_000);
}

export async function apagarDocumentos(ids: string[], indice = nomeIndice()) {
  return req<Tarefa>("POST", `/indexes/${indice}/documents/delete-batch`, ids);
}

/** Troca o índice novo (montado do zero) pelo atual, sem a loja ficar um segundo sem busca. */
export async function trocarIndices(a: string, b: string) {
  return req<Tarefa>("POST", "/swap-indexes", [{ indexes: [a, b] }]);
}

export async function apagarIndice(indice: string) {
  return req<Tarefa>("DELETE", `/indexes/${indice}`);
}

export async function pesquisar(q: string, o: { limite: number; filtro?: string }) {
  const r = await req<{ hits: { id: string }[]; estimatedTotalHits?: number }>("POST", `/indexes/${nomeIndice()}/search`, {
    q,
    limit: o.limite,
    attributesToRetrieve: ["id"],
    ...(o.filtro ? { filter: o.filtro } : {}),
  });
  return { ids: r.hits.map((h) => h.id), total: r.estimatedTotalHits ?? r.hits.length };
}
