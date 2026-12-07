/*
 * Busca da loja (Passo 15): regras puras. O Meilisearch faz a busca com tolerância a erro de digitação
 * e sinônimos; a curadoria (produtos fixados num termo) e o log ficam na aplicação (DECISOES §4).
 */

/** Termo como fica guardado e comparado: minúsculo, sem acento, sem espaço sobrando, até 100 letras. */
export function normalizarTermo(q: string) {
  return q
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
}

/**
 * Lista de equivalentes digitada no painel ("road, Estrada , tênis de clip") → minúsculos e com acento (para
 * ler no painel), sem repetir e sem o próprio termo. A comparação é sem acento.
 */
export function lerEquivalentes(texto: string | string[], termo: string): string[] {
  const vistos = new Set([normalizarTermo(termo)]);
  const r: string[] = [];
  for (const bruto of Array.isArray(texto) ? texto : texto.split(/[,;\n]/)) {
    const t = bruto.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 100);
    const n = normalizarTermo(t);
    if (n.length < 2 || vistos.has(n)) continue;
    vistos.add(n);
    r.push(t);
  }
  return r.slice(0, 20);
}

/**
 * Sinônimos no formato do Meilisearch, nos dois sentidos: cada palavra do grupo aponta para as outras.
 * Dois cadastros com a mesma palavra se juntam ("bike" → bicicleta; "bicicleta" → magrela).
 */
export function sinonimosParaMeili(grupos: { termo: string; equivalentes: string[] }[]): Record<string, string[]> {
  const mapa = new Map<string, Set<string>>();
  for (const g of grupos) {
    const todos = [g.termo, ...g.equivalentes].map(normalizarTermo).filter(Boolean);
    for (const a of todos) {
      const s = mapa.get(a) ?? new Set<string>();
      for (const b of todos) if (b !== a) s.add(b);
      mapa.set(a, s);
    }
  }
  return Object.fromEntries([...mapa].filter(([, s]) => s.size).map(([k, s]) => [k, [...s].sort()]));
}

/** Fixados primeiro (na ordem da curadoria, só os que existem na loja), depois o resto sem repetir. */
export function aplicarFixados(ids: string[], fixados: string[], existentes?: Set<string>): string[] {
  const topo = fixados.filter((id, i) => fixados.indexOf(id) === i && (!existentes || existentes.has(id)));
  return [...topo, ...ids.filter((id) => !topo.includes(id))];
}

/* ---------------------------------------------------------------- documento do índice */

/** O que vai para o índice: só texto para achar e o que filtra/ordena. Preço e foto vêm do banco na hora. */
export type DocumentoBusca = {
  id: string;
  nome: string;
  marca: string;
  /** nomes das categorias do produto e das de cima (achar "mountain bike" pela categoria) */
  categorias: string[];
  categoriaIds: string[];
  codigo: string;
  skus: string[];
  eans: string[];
  tags: string[];
  aros: string[];
  tamanhos: string[];
  cores: string[];
  /** "aro 29", "quadro 17": o cliente busca assim */
  atributos: string[];
  /** 1 = tem estoque (desempate: com estoque antes de esgotado) */
  emEstoque: number;
};

export function documentoDoProduto(p: {
  id: string;
  nome: string;
  marca: string;
  codigo: string;
  ean: string | null;
  tags: string[];
  categorias: { id: string; nome: string }[];
  variacoes: { sku: string; ean: string | null; tamanho: string; cor: string; aro: string | null; disponivel: number }[];
  ficha: { nome: string; valor: string }[];
  sobConsulta: boolean;
}): DocumentoBusca {
  const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => (x ?? "").trim()).filter(Boolean))];
  const aroDaFicha = p.ficha.find((f) => normalizarTermo(f.nome) === "aro")?.valor;
  const aros = uniq([...p.variacoes.map((v) => v.aro), aroDaFicha]);
  const tamanhos = uniq(p.variacoes.map((v) => v.tamanho));
  return {
    id: p.id,
    nome: p.nome,
    marca: p.marca,
    categorias: uniq(p.categorias.map((c) => c.nome)),
    categoriaIds: uniq(p.categorias.map((c) => c.id)),
    codigo: p.codigo,
    skus: uniq(p.variacoes.map((v) => v.sku)),
    eans: uniq([p.ean, ...p.variacoes.map((v) => v.ean)]),
    tags: uniq(p.tags),
    aros,
    tamanhos,
    cores: uniq(p.variacoes.map((v) => v.cor)),
    atributos: [...aros.map((a) => `aro ${a}`), ...tamanhos.map((t) => `tamanho ${t}`)],
    emEstoque: p.sobConsulta || p.variacoes.some((v) => v.disponivel > 0) ? 1 : 0,
  };
}

/** Configuração do índice: onde procurar (em ordem de peso), o que filtra e o desempate. */
export const CONFIG_INDICE = {
  searchableAttributes: ["nome", "marca", "categorias", "atributos", "codigo", "skus", "eans", "tags", "cores"],
  filterableAttributes: ["categoriaIds", "emEstoque"],
  sortableAttributes: [],
  displayedAttributes: ["id"],
  rankingRules: ["words", "typo", "proximity", "attribute", "sort", "exactness", "emEstoque:desc"],
  // código, SKU e EAN não aceitam erro de digitação (senão "OGBW7" acha "OGBW8")
  typoTolerance: { enabled: true, minWordSizeForTypos: { oneTypo: 4, twoTypos: 8 }, disableOnAttributes: ["codigo", "skus", "eans"] },
  pagination: { maxTotalHits: 1000 },
} as const;

/** Relevância explicada no painel (mesma ordem de CONFIG_INDICE). */
export const RELEVANCIA = [
  "Todas as palavras da busca (com sinônimos)",
  "Menos erros de digitação",
  "Palavras mais próximas umas das outras",
  "Onde achou: nome, marca, categoria, aro/tamanho, código/SKU/EAN, etiquetas, cor",
  "Termo exato antes do parecido",
  "Com estoque antes de esgotado",
] as const;
