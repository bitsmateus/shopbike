/*
 * Produtos da Bruning → catálogo da loja (Passo 11). Funções puras, com teste.
 *
 * Na Bruning, cada cor × tamanho é um produto com id próprio; os da mesma grade têm o mesmo
 * `grade_agrupa`. Na loja: id da Bruning = variação (variacao.codigo_erp) e a grade = produto
 * (produto.codigo_erp). A Bruning manda preço, estoque, ativo e custo; nome, descrição, fotos,
 * categorias e SEO são da equipe (o produto novo entra como rascunho e nunca é sobrescrito).
 * Documentação: docs/bruning/API-Bruning-Sistemas.md e docs/bruning/INTEGRACAO.md.
 */

export type ItemErp = {
  /** id do produto na Bruning */
  id: string;
  /** chave do produto da loja: a grade (G + grade_agrupa) ou, sem grade, o próprio id */
  chave: string;
  nome: string;
  descricao: string;
  grupo: string;
  subgrupo: string;
  marca: string;
  referencia: string;
  /** cod_barras (EAN/GTIN quando a loja cadastrou) */
  ean: string | null;
  unidade: string;
  tamanho: string;
  cor: string;
  ativo: boolean;
  quantidade: number;
  custoCentavos: number | null;
  /** preco1..preco4 em centavos (null = sem valor) */
  precos: [number | null, number | null, number | null, number | null];
  pesoGramas: number | null;
  alturaCm: number | null;
  larguraCm: number | null;
  comprimentoCm: number | null;
};

const texto = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/**
 * Valor da Bruning → centavos. Aceita número (124.8) e texto ("124,80", "1.234,56", "124.80").
 * Vazio, zero ou inválido = null (sem preço).
 */
export function centavos(v: unknown): number | null {
  let n: number;
  if (typeof v === "number") n = v;
  else if (typeof v === "string") {
    let s = v.trim().replace(/^R\$\s*/, "");
    if (!s) return null;
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    n = Number(s);
  } else return null;
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

/** Quantidade em estoque: inteiro, nunca negativo (a Bruning pode mandar fração ou negativo). */
export function quantidade(v: unknown): number {
  const n = typeof v === "number" ? v : Number(texto(v).replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Medida positiva arredondada (0 ou vazio = não informado). */
function medida(v: unknown, fator: number): number | null {
  const n = typeof v === "number" ? v : Number(texto(v).replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.max(1, Math.round(n * fator)) : null;
}

/** Um item cru da Bruning → item conferido. Sem id não dá para ligar a nada. */
export function lerItem(cru: unknown): { ok: true; item: ItemErp } | { ok: false; erro: string } {
  if (!cru || typeof cru !== "object") return { ok: false, erro: "item que não é objeto" };
  const r = cru as Record<string, unknown>;
  const id = texto(r.id);
  if (!/^\d+$/.test(id)) return { ok: false, erro: `item sem id numérico (${id || "vazio"})` };
  const grade = texto(r.grade_agrupa);
  // grade_agrupa = código da grade (itens com o mesmo valor = um produto); o id de cada item é o da cor/tamanho
  // (confirmado nos dados reais e pela Bruning em 17/12/2026)
  const chave = grade && grade !== "0" ? `G${grade}` : id;
  const nome = texto(r.nome) || `Produto ${id}`;
  const descricao = texto(r.descricao_completa);
  return {
    ok: true,
    item: {
      id,
      chave,
      nome,
      descricao: descricao === nome ? "" : descricao,
      grupo: texto(r.grupo),
      subgrupo: texto(r.subgrupo),
      marca: texto(r.marca),
      referencia: texto(r.referencia),
      ean: texto(r.cod_barras) || null,
      unidade: texto(r.unidade) || "UN",
      tamanho: texto(r.tamanho),
      cor: texto(r.cor),
      // ausente conta como ativo; 0, "0", "N" e false desligam
      ativo: !(r.ativo === 0 || r.ativo === false || ["0", "N", "n", "false"].includes(texto(r.ativo))),
      quantidade: quantidade(r.quantidade),
      custoCentavos: centavos(r.custo_total),
      precos: [centavos(r.preco1), centavos(r.preco2), centavos(r.preco3), centavos(r.preco4)],
      // TODO(confirmar): unidades da Bruning. Suposto: peso em kg, medidas em cm.
      pesoGramas: medida(r.peso, 1000),
      alturaCm: medida(r.altura, 1),
      larguraCm: medida(r.largura, 1),
      comprimentoCm: medida(r.comprimento, 1),
    },
  };
}

/**
 * Qual preço da Bruning a loja usa: uma das quatro tabelas, ou "2ou1" = o preço 2 quando tiver
 * valor, senão o 1 (o que a Climba pratica hoje, segundo a Bruning em 17/12/2026).
 * TODO(confirmar): a ShopBike decide; até lá o padrão continua 1.
 */
export type TabelaPreco = 1 | 2 | 3 | 4 | "2ou1";

export function lerTabela(v: string | undefined): TabelaPreco {
  const s = (v ?? "").trim().toLowerCase();
  if (s === "2ou1") return "2ou1";
  const n = Number(s || 1);
  return [1, 2, 3, 4].includes(n) ? (n as 1 | 2 | 3 | 4) : 1;
}

export function precoDaTabela(precos: ItemErp["precos"], tabela: TabelaPreco): number | null {
  if (tabela === "2ou1") return precos[1] ?? precos[0];
  return precos[tabela - 1];
}

export const rotuloTabela = (t: TabelaPreco) => (t === "2ou1" ? "2 (ou 1, sem o 2)" : String(t));

/** O que já está na loja e interessa para comparar. */
export type VariacaoAtual = { id: string; codigoErp: string; produtoId: string; estoque: number; reservado: number; ativo: boolean; custoCentavos: number | null };
export type ProdutoAtual = { id: string; codigoErp: string; nome: string; precoCentavos: number };

export type PlanoSincronizacao = {
  /** variações que mudaram (estoque, ativo ou custo) */
  variacoes: { id: string; produtoId: string; estoque: number; ativo: boolean; custoCentavos: number | null; antes: { estoque: number; ativo: boolean } }[];
  /** preço do produto mudou */
  precos: { produtoId: string; precoCentavos: number; antes: number }[];
  /** cor × tamanho novo numa grade que já é produto da loja */
  novasVariacoes: { produtoId: string; item: ItemErp }[];
  /** grade nova: produto novo (rascunho), com as variações */
  novosProdutos: { chave: string; itens: ItemErp[]; precoCentavos: number }[];
  /** grades novas que não viraram produto porque nenhuma cor/tamanho tem estoque */
  semEstoque: number;
  avisos: string[];
};

/**
 * Compara a lista da Bruning com a loja e diz o que muda. Não toca em nome, descrição, fotos,
 * categorias nem SEO de produto que já existe.
 * - Estoque = quantidade da Bruning menos o que a loja já vendeu e a Bruning ainda não recebeu
 *   (`vendidoForaDoErp`, por variação), nunca negativo.
 * - Preço da grade = o da tabela escolhida; se as cores/tamanhos tiverem preços diferentes, vale o
 *   maior (nunca vender abaixo) e sai um aviso. Sem preço na tabela: o preço da loja não muda.
 * - Grade nova só vira produto se alguma cor/tamanho tiver estoque (o cadastro da Bruning tem
 *   milhares de itens parados); quando o estoque chegar, a próxima leitura cria. `criarSemEstoque` desliga isso.
 */
export function planejar(
  itens: ItemErp[],
  atual: { variacoes: VariacaoAtual[]; produtos: ProdutoAtual[] },
  o: { tabela: TabelaPreco; vendidoForaDoErp?: Map<string, number>; criarSemEstoque?: boolean },
): PlanoSincronizacao {
  const plano: PlanoSincronizacao = { variacoes: [], precos: [], novasVariacoes: [], novosProdutos: [], semEstoque: 0, avisos: [] };
  const porCodigo = new Map(atual.variacoes.map((v) => [v.codigoErp, v]));
  const produtoPorChave = new Map(atual.produtos.map((p) => [p.codigoErp, p]));
  const produtoPorId = new Map(atual.produtos.map((p) => [p.id, p]));
  const vendido = o.vendidoForaDoErp ?? new Map<string, number>();

  // itens repetidos na lista: vale o último
  const unicos = [...new Map(itens.map((i) => [i.id, i])).values()];
  const grupos = new Map<string, ItemErp[]>();
  for (const i of unicos) {
    // variação já ligada: o produto dela manda (mesmo que a grade tenha mudado na Bruning);
    // item novo de uma grade que já é produto: entra no mesmo grupo (um preço por produto)
    const v = porCodigo.get(i.id);
    const existente = v ? v.produtoId : produtoPorChave.get(i.chave)?.id;
    const chave = existente ? `#${existente}` : i.chave;
    grupos.set(chave, [...(grupos.get(chave) ?? []), i]);
  }

  for (const [chave, lista] of grupos) {
    const precos = lista.map((i) => precoDaTabela(i.precos, o.tabela)).filter((p): p is number => p !== null);
    const preco = precos.length ? Math.max(...precos) : null;
    const produto = chave.startsWith("#") ? produtoPorId.get(chave.slice(1)) : undefined;
    if (!produto && !o.criarSemEstoque && !lista.some((i) => i.quantidade > 0)) {
      plano.semEstoque++;
      continue;
    }
    const rotulo = produto ? `"${produto.nome}"` : `grade ${chave} ("${lista[0].nome}")`;
    if (precos.length && new Set(precos).size > 1) plano.avisos.push(`${rotulo}: as cores/tamanhos têm preços diferentes na Bruning; a loja usa o maior.`);
    if (!precos.length) plano.avisos.push(`${rotulo}: sem preço na tabela ${rotuloTabela(o.tabela)} da Bruning.`);

    if (!produto) {
      plano.novosProdutos.push({ chave, itens: lista, precoCentavos: preco ?? 0 });
      continue;
    }
    if (preco !== null && preco !== produto.precoCentavos) plano.precos.push({ produtoId: produto.id, precoCentavos: preco, antes: produto.precoCentavos });
    for (const i of lista) {
      const v = porCodigo.get(i.id);
      if (!v) {
        plano.novasVariacoes.push({ produtoId: produto.id, item: i });
        continue;
      }
      const estoque = Math.max(0, i.quantidade - (vendido.get(v.id) ?? 0));
      if (estoque < v.reservado) plano.avisos.push(`${rotulo}, ${[i.cor, i.tamanho].filter(Boolean).join(" ") || `item ${i.id}`}: estoque ${estoque} é menor que o reservado em pedidos abertos (${v.reservado}).`);
      if (estoque !== v.estoque || i.ativo !== v.ativo || i.custoCentavos !== v.custoCentavos)
        plano.variacoes.push({ id: v.id, produtoId: v.produtoId, estoque, ativo: i.ativo, custoCentavos: i.custoCentavos, antes: { estoque: v.estoque, ativo: v.ativo } });
    }
  }
  return plano;
}

/**
 * Nome do produto novo. Com 2+ itens: as palavras do começo que todos os nomes têm em comum (a Bruning
 * põe cor, tamanho e referência em qualquer ponto do nome); depois tira a cor e o tamanho do fim, se sobrarem.
 */
export function nomeDaGrade(itens: ItemErp[]): string {
  const base = itens[0].nome;
  if (itens.length < 2) return base;
  const palavras = itens.map((i) => i.nome.split(/\s+/).filter(Boolean));
  let comum = 0;
  while (comum < palavras[0].length && palavras.every((p) => p[comum] === palavras[0][comum])) comum++;
  let nome = comum >= 2 ? palavras[0].slice(0, comum).join(" ") : base;
  for (const extra of [itens[0].tamanho, itens[0].cor, itens[0].tamanho]) {
    if (!extra) continue;
    const re = new RegExp(`[\\s\\-/]+${extra.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
    nome = nome.replace(re, "").trim();
  }
  return nome || base;
}

export const SKU_ERP = (id: string) => `BR-${id}`;
export const CODIGO_PRODUTO_ERP = (chave: string) => `BRUNING-${chave}`;
