/*
 * Endereços da loja antiga (Climba) → loja nova (Passo 28). Funções puras, com teste.
 *
 * Padrões da Climba (sitemap de 08/12/2026, 3.010 endereços):
 *   produto    /{slug}/p/{id}                     ex.: /pedal-shimano-m520-clip/p/2366
 *   categoria  /{pai}/.../{slug}/c/{id}[/pagina-2][/filtro/...]
 *   marca      /marcas/{slug}[/pagina-2...]       ex.: /marcas/shimano-2
 *   tag        /t/{slug}                          ex.: /t/12v, /t/1000-lumens
 *   busca      /procura?... ou /procura/{termo}
 *   página     /{slug} (quem-somos, contato...): atendida pela página do editor com o mesmo slug
 *              /pages/{slug}: vai para /{slug} se houver a página no editor
 *
 * Os padrões de produto e categoria não colidem com os da loja nova (/p/{slug}, /c/{slug}):
 * na Climba o "p" e o "c" vêm depois do slug e o último pedaço é um número.
 */

export type TipoEndereco = "produto" | "categoria" | "marca" | "tag" | "busca" | "pagina";

export type EnderecoLido = {
  tipo: TipoEndereco;
  /** id numérico da Climba (produto e categoria) */
  climbaId?: number;
  /** slugs do caminho, do mais geral ao mais específico (categoria: pai → filha) */
  slugs: string[];
  /** termo da busca antiga */
  termo?: string;
  /** página no formato /pages/{slug} (a loja nova usa /{slug}) */
  emPages?: boolean;
};

const SLUG = "[a-z0-9]+(?:-[a-z0-9]+)*";
const RE_PRODUTO = new RegExp(`^/(${SLUG})/p/(\\d{1,9})/?$`, "i");
const RE_CATEGORIA = new RegExp(`^/((?:${SLUG}/)+)c/(\\d{1,9})(?:/.*)?$`, "i");
const RE_MARCA = new RegExp(`^/marcas/(${SLUG})(?:/.*)?$`, "i");
const RE_TAG = new RegExp(`^/t/(${SLUG})(?:/.*)?$`, "i");
const RE_PROCURA = /^\/procura(?:\/([^/?#]+))?\/?$/i;
const RE_PAGINA = new RegExp(`^/(?:pages/)?(${SLUG})/?$`, "i");
const RE_PAGES = new RegExp(`^/pages/(${SLUG})/?$`, "i");
// parâmetros que a busca antiga pode usar para o termo
const PARAMS_TERMO = ["q", "procura", "busca", "termo", "palavra"];

/** Caminho sem domínio, sem barra no fim e sem query (a chave da tabela). */
export function normalizarCaminho(entrada: string) {
  let c = entrada.trim();
  try {
    if (/^https?:\/\//i.test(c)) c = new URL(c).pathname;
  } catch {
    return "";
  }
  c = c.split(/[?#]/)[0];
  try {
    c = decodeURIComponent(c);
  } catch {
    // mantém como veio
  }
  if (!c.startsWith("/")) c = "/" + c;
  if (c.length > 1) c = c.replace(/\/+$/, "");
  return c.toLowerCase();
}

/** Lê um caminho no padrão da Climba. null = não é endereço da loja antiga. */
export function lerCaminhoClimba(caminho: string, busca?: URLSearchParams): EnderecoLido | null {
  const c = normalizarCaminho(caminho);
  let m = RE_PRODUTO.exec(c);
  if (m) return { tipo: "produto", climbaId: Number(m[2]), slugs: [m[1]] };
  m = RE_CATEGORIA.exec(c);
  if (m) return { tipo: "categoria", climbaId: Number(m[2]), slugs: m[1].split("/").filter(Boolean) };
  m = RE_MARCA.exec(c);
  if (m) return { tipo: "marca", slugs: [m[1]] };
  m = RE_TAG.exec(c);
  if (m) return { tipo: "tag", slugs: [m[1]] };
  m = RE_PAGES.exec(c);
  if (m) return { tipo: "pagina", slugs: [m[1]], emPages: true };
  m = RE_PROCURA.exec(c);
  if (m) {
    const termo = (m[1] ?? PARAMS_TERMO.map((p) => busca?.get(p)).find(Boolean) ?? "").replace(/[-+]/g, " ").trim();
    return { tipo: "busca", slugs: [], termo: termo.slice(0, 100) };
  }
  return null;
}

/** Página institucional (/quem-somos, /pages/seguro): para o sitemap e o relatório. */
export function lerPaginaClimba(caminho: string): EnderecoLido | null {
  const c = normalizarCaminho(caminho);
  const m = RE_PAGINA.exec(c);
  return m ? { tipo: "pagina", slugs: [m[1]], ...(c.startsWith("/pages/") ? { emPages: true } : {}) } : null;
}

/** O proxy só desvia estes (barato: só regex). Páginas de um segmento ficam com a rota [slug]. */
export function ehEnderecoClimba(caminho: string) {
  return RE_PRODUTO.test(caminho) || RE_CATEGORIA.test(caminho) || RE_MARCA.test(caminho) || RE_PROCURA.test(caminho) || RE_PAGES.test(caminho) || RE_TAG.test(caminho);
}

/** Caminhos do sitemap da Climba (XML já descomprimido). Só o domínio da loja; sem a home. */
export function lerSitemap(xml: string, dominios = ["shopbike.com.br", "www.shopbike.com.br"]) {
  const vistos = new Set<string>();
  for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    let url: URL;
    try {
      url = new URL(m[1].replace(/&amp;/g, "&"));
    } catch {
      continue;
    }
    if (!dominios.includes(url.hostname.toLowerCase())) continue;
    const c = normalizarCaminho(url.pathname);
    if (c && c !== "/" && c.length <= 500) vistos.add(c);
  }
  return [...vistos];
}

/** Marca da Climba: "shimano-2" → candidatos "shimano-2", "shimano". */
export function candidatosMarca(slug: string) {
  const sem = slug.replace(/-\d+$/, "");
  return sem !== slug ? [slug, sem] : [slug];
}

/* ------------------------------------------------------------------ resolução */

export type Indices = {
  /** produto ativo: id → slug atual */
  produtoPorId: Map<string, string>;
  /** slug atual ou antigo de produto ativo → slug atual */
  produtoPorSlug: Map<string, string>;
  /** categoria ativa: id → slug atual */
  categoriaPorId: Map<string, string>;
  /** slug atual ou antigo de categoria ativa → slug atual */
  categoriaPorSlug: Map<string, string>;
  /** slug da marca → nome */
  marcaPorSlug: Map<string, string>;
  /** slugs das páginas do editor no ar (sem a barra) */
  paginas: Set<string>;
};

export type Vinculo = { destinoManual?: string | null; produtoId?: string | null; categoriaId?: string | null };

/**
 * certo      = 301, destino definitivo
 * provisorio = 302 (vai para a busca ou para a home enquanto não há vínculo; não passa a força do SEO)
 * faltando   = página institucional sem página no editor (404)
 */
export type Situacao = "certo" | "provisorio" | "faltando";
export type Resolucao = { destino: string | null; status: 301 | 302 | 404; situacao: Situacao; como: string };

const certo = (destino: string, como: string): Resolucao => ({ destino, status: 301, situacao: "certo", como });
const provisorio = (destino: string, como: string): Resolucao => ({ destino, status: 302, situacao: "provisorio", como });
const buscaPor = (t: string) => (t ? `/busca?q=${encodeURIComponent(t)}` : "/busca");
const termoDoSlug = (s: string) => s.replace(/-/g, " ").trim();

/** Destino de um endereço antigo. Ordem: manual → vínculo da exportação → slug igual → provisório. */
export function resolverEndereco(e: EnderecoLido, v: Vinculo, idx: Indices): Resolucao {
  if (v.destinoManual) return certo(v.destinoManual, "manual");

  if (e.tipo === "produto") {
    const porId = v.produtoId ? idx.produtoPorId.get(v.produtoId) : undefined;
    if (porId) return certo(`/p/${porId}`, "vinculo");
    const porSlug = idx.produtoPorSlug.get(e.slugs[0]);
    if (porSlug) return certo(`/p/${porSlug}`, "slug");
    return provisorio(buscaPor(termoDoSlug(e.slugs[0])), "busca");
  }

  if (e.tipo === "categoria") {
    const porId = v.categoriaId ? idx.categoriaPorId.get(v.categoriaId) : undefined;
    if (porId) return certo(`/c/${porId}`, "vinculo");
    const proprio = idx.categoriaPorSlug.get(e.slugs.at(-1)!);
    if (proprio) return certo(`/c/${proprio}`, "slug");
    // sobe para a categoria-mãe que existir (provisório: o conteúdo não é o mesmo)
    for (let i = e.slugs.length - 2; i >= 0; i--) {
      const pai = idx.categoriaPorSlug.get(e.slugs[i]);
      if (pai) return provisorio(`/c/${pai}`, "categoria_mae");
    }
    return provisorio("/", "inicio");
  }

  if (e.tipo === "marca") {
    for (const s of candidatosMarca(e.slugs[0])) {
      if (idx.paginas.has(s)) return certo(`/${s}`, "pagina");
      const cat = idx.categoriaPorSlug.get(s);
      if (cat) return certo(`/c/${cat}`, "slug");
      const nome = idx.marcaPorSlug.get(s);
      if (nome) return certo(buscaPor(nome), "marca");
    }
    return provisorio(buscaPor(termoDoSlug(candidatosMarca(e.slugs[0]).at(-1)!)), "busca");
  }

  if (e.tipo === "tag") {
    const s = e.slugs[0];
    if (idx.paginas.has(s)) return certo(`/${s}`, "pagina");
    const cat = idx.categoriaPorSlug.get(s);
    if (cat) return certo(`/c/${cat}`, "slug");
    // a busca acha a tag nos produtos (12v, 1000 lumens)
    return certo(buscaPor(termoDoSlug(s)), "tag");
  }

  if (e.tipo === "busca") return certo(buscaPor(e.termo ?? ""), "busca");

  // página institucional: a rota [slug] já atende se houver página no editor com o mesmo slug
  if (idx.paginas.has(e.slugs[0])) return e.emPages ? certo(`/${e.slugs[0]}`, "pagina") : { destino: null, status: 301, situacao: "certo", como: "mesma_pagina" };
  return { destino: null, status: 404, situacao: "faltando", como: "sem_pagina" };
}

/** Destino manual digitado no painel: só caminho interno, sem esquema nem "//". */
export function destinoValido(d: string) {
  const t = d.trim();
  if (!t.startsWith("/") || t.startsWith("//") || t.length > 500 || /[\s\\]/.test(t)) return null;
  return t;
}

/** Junta a query antiga (utm, gclid) ao destino, sem sobrescrever o que o destino já tem. */
export function comQuery(destino: string, antiga: URLSearchParams, ignorar: string[] = PARAMS_TERMO) {
  const [caminho, q = ""] = destino.split("?");
  const nova = new URLSearchParams(q);
  for (const [k, val] of antiga) if (!ignorar.includes(k) && !nova.has(k)) nova.append(k, val);
  const s = nova.toString();
  return s ? `${caminho}?${s}` : caminho;
}

export const ROTULO_TIPO: Record<TipoEndereco, string> = { produto: "Produto", categoria: "Categoria", marca: "Marca", tag: "Tag", busca: "Busca", pagina: "Página" };
export const ROTULO_SITUACAO: Record<Situacao, string> = { certo: "301 definitivo", provisorio: "302 provisório", faltando: "Sem página (404)" };
export const ROTULO_COMO: Record<string, string> = {
  manual: "destino manual",
  vinculo: "vínculo da exportação",
  slug: "mesmo endereço",
  busca: "busca pelo nome",
  categoria_mae: "categoria-mãe",
  inicio: "página inicial",
  marca: "busca pela marca",
  tag: "busca pela tag",
  pagina: "página do editor",
  mesma_pagina: "página do editor com o mesmo endereço",
  sem_pagina: "criar a página no editor ou definir destino",
};
