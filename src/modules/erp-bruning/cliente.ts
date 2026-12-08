/*
 * Chamadas HTTP à API da Bruning (Passo 11). A Bruning exige o token na URL (?token=), então
 * a URL completa nunca vai para log, erro ou tela: toda mensagem passa por `semToken`.
 */
import "server-only";

// endereços publicados na documentação (docs/bruning/API-Bruning-Sistemas.md); a conta é escolhida pelo token
const URL_PRODUTOS = "https://wt6uqxxpx5.execute-api.sa-east-1.amazonaws.com/v1/produtos";
const URL_VENDAS = "https://xysxl4d0mc.execute-api.sa-east-1.amazonaws.com/v1/vendas";
const MAX_PAGINAS = 60;

export type ConfigBruning = {
  configurado: boolean;
  urlProdutos: string;
  urlVendas: string;
  tabela: 1 | 2 | 3 | 4;
  intervaloMin: number;
  enviarPedidos: boolean;
  idRepresentante: string;
  idOrigem: string | null;
};

/** Lida a cada uso (os testes trocam pelo ambiente). */
export function configBruning(): ConfigBruning {
  const tabela = Number(process.env.BRUNING_TABELA_PRECO || 1);
  const intervalo = Number(process.env.BRUNING_INTERVALO_MIN || 15);
  return {
    configurado: Boolean(process.env.BRUNING_TOKEN),
    urlProdutos: process.env.BRUNING_URL_PRODUTOS || URL_PRODUTOS,
    urlVendas: process.env.BRUNING_URL_VENDAS || URL_VENDAS,
    tabela: ([1, 2, 3, 4].includes(tabela) ? tabela : 1) as 1 | 2 | 3 | 4,
    intervaloMin: Number.isFinite(intervalo) && intervalo >= 1 ? Math.floor(intervalo) : 15,
    enviarPedidos: process.env.BRUNING_ENVIAR_PEDIDOS === "1",
    // TODO(confirmar): código do vendedor "site" na Bruning
    idRepresentante: process.env.BRUNING_ID_REPRESENTANTE || "1",
    idOrigem: process.env.BRUNING_ID_ORIGEM || null,
  };
}

/** Tira o token de qualquer texto (mensagem de erro com a URL, por exemplo). */
export function semToken(t: string): string {
  const token = process.env.BRUNING_TOKEN;
  let s = t.replace(/([?&]token=)[^&\s"']+/gi, "$1•••");
  if (token) s = s.split(token).join("•••");
  return s.slice(0, 300);
}

export class ErroBruning extends Error {
  constructor(
    mensagem: string,
    public status: number | null,
  ) {
    super(semToken(mensagem));
  }
}

async function chamar(base: string, params: Record<string, string>, init: RequestInit & { timeoutMs: number }) {
  const token = process.env.BRUNING_TOKEN;
  if (!token) throw new ErroBruning("Integração com a Bruning não configurada (BRUNING_TOKEN vazio).", null);
  const url = new URL(base);
  url.searchParams.set("token", token);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const inicio = Date.now();
  let r: Response;
  try {
    r = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeoutMs), cache: "no-store" });
  } catch (e) {
    const nome = (e as Error).name;
    throw new ErroBruning(nome === "TimeoutError" ? `A Bruning não respondeu em ${init.timeoutMs / 1000} s.` : `Sem conexão com a Bruning (${(e as Error).message}).`, null);
  }
  const texto = await r.text();
  return { status: r.status, texto, ms: Date.now() - inicio };
}

function json(texto: string, status: number): unknown {
  try {
    const j = JSON.parse(texto) as unknown;
    // resposta no formato de proxy da AWS: { statusCode, body: "<json>" }
    if (j && typeof j === "object" && !Array.isArray(j) && "statusCode" in j && "body" in j) {
      const o = j as { statusCode: number; body: unknown };
      if (o.statusCode >= 400) throw new ErroBruning(`A Bruning respondeu ${o.statusCode}: ${String(o.body).slice(0, 200)}`, o.statusCode);
      return typeof o.body === "string" ? JSON.parse(o.body) : o.body;
    }
    return j;
  } catch (e) {
    if (e instanceof ErroBruning) throw e;
    throw new ErroBruning(`Resposta da Bruning não é JSON (HTTP ${status}): ${texto.slice(0, 120)}`, status);
  }
}

/**
 * Todos os produtos, página por página (`pagina=1, 2, ...`). Na API real (08/12/2026) cada página
 * traz 5.000 itens; sem "pagina", ou com 0, vem a 1. Para quando a página vem vazia, menor que a
 * maior já vista (a última) ou igual à anterior (a API ignorou "pagina"). Assim não depende do tamanho exato.
 */
export async function buscarProdutos(): Promise<{ itens: unknown[]; paginas: number; ms: number }> {
  const itens: unknown[] = [];
  let ms = 0;
  let anteriorPrimeiro = "";
  let maior = 0;
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const r = await chamar(configBruning().urlProdutos, { pagina: String(pagina) }, { method: "GET", timeoutMs: 60_000 });
    ms += r.ms;
    if (r.status < 200 || r.status >= 300) throw new ErroBruning(`A Bruning respondeu ${r.status} na lista de produtos: ${r.texto.slice(0, 200)}`, r.status);
    const lista = json(r.texto, r.status);
    if (!Array.isArray(lista)) throw new ErroBruning("A lista de produtos da Bruning não veio no formato esperado.", r.status);
    // página repetida (a API ignorou "pagina"): para, senão leria tudo de novo
    if (!lista.length) return { itens, paginas: pagina - 1, ms };
    const primeiro = JSON.stringify((lista[0] as { id?: unknown } | undefined)?.id ?? "");
    if (pagina > 1 && primeiro === anteriorPrimeiro) return { itens, paginas: pagina - 1, ms };
    anteriorPrimeiro = primeiro;
    itens.push(...lista);
    if (lista.length < maior) return { itens, paginas: pagina, ms };
    maior = lista.length;
  }
  throw new ErroBruning(`Mais de ${MAX_PAGINAS} páginas de produtos: a leitura parou para não repetir.`, null);
}

/** Envia a venda. Devolve o status e o corpo cru (quem lê é lerRespostaEnvio). */
export async function postarVenda(venda: unknown) {
  return chamar(configBruning().urlVendas, {}, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(venda), timeoutMs: 30_000 });
}

/** Procura a venda pelo número do pedido do site. */
export async function consultarVendaDoSite(numero: number): Promise<{ json: unknown; ms: number }> {
  const r = await chamar(configBruning().urlVendas, { id_venda: String(numero), utiliza_id_venda_site: "1" }, { method: "GET", timeoutMs: 30_000 });
  if (r.status === 404) return { json: [], ms: r.ms };
  if (r.status < 200 || r.status >= 300) throw new ErroBruning(`A Bruning respondeu ${r.status} na consulta da venda: ${r.texto.slice(0, 200)}`, r.status);
  return { json: json(r.texto, r.status), ms: r.ms };
}
