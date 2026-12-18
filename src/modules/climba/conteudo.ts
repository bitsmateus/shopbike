/*
 * Conteúdo da loja antiga (Climba): leitura da página pública de produto e pareamento pelo nome com os
 * produtos novos (Bruning). A página só traz o código interno da Climba (sem EAN nem referência), então
 * o par é uma SUGESTÃO pelo nome: a equipe confirma antes de valer.
 */
import { ajustarNome } from "@/modules/catalogo/nome";

export type PaginaProduto = { nome: string; marca: string; categoria: string; descricao: string; imagens: string[] };

const ENTIDADES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
  ordm: "º",
  ordf: "ª",
  deg: "°",
  middot: "·",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
  bull: "•",
  times: "×",
  frac12: "½",
  frac14: "¼",
  frac34: "¾",
  sup2: "²",
  sup3: "³",
  reg: "®",
  trade: "™",
  copy: "©",
};
const ACENTOS: Record<string, string> = { acute: "́", grave: "̀", circ: "̂", tilde: "̃", uml: "̈", cedil: "̧" };

/** &ccedil; → ç, &#233; → é, &nbsp; → espaço. Entidade desconhecida fica como está. */
export function decodificarEntidades(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    if (ENTIDADES[e]) return ENTIDADES[e];
    const a = /^([a-z])(acute|grave|circ|tilde|uml|cedil)$/i.exec(e);
    if (a) return (a[1] + ACENTOS[a[2]]).normalize("NFC");
    if (/^(aelig|szlig|oslash)$/i.test(e)) return { aelig: "æ", szlig: "ß", oslash: "ø" }[e.toLowerCase()]!;
    return m;
  });
}

/** HTML da descrição → texto com parágrafos (linha em branco entre eles) e itens em linhas. */
export function htmlParaTexto(html: string): string {
  const t = decodificarEntidades(
    html
      .replace(/<(script|style|iframe)[\s\S]*?<\/\1>/gi, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|h[1-6]|ul|ol|table|tr)>/gi, "\n\n")
      .replace(/<li[^>]*>/gi, "\n- ")
      .replace(/<[^>]+>/g, ""),
  );
  return t
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\n\n(?=- )/g, "\n") // itens de lista um embaixo do outro
    .trim();
}

/** Tira os caracteres invisíveis que a loja antiga usa para "encher" o nome (ㅤ, espaço de largura zero). */
export function limparNome(s: string): string {
  return s
    .replace(/[\u3164\u115f\u1160\u200b-\u200d\u2060\u2800\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function json<T>(s: string | undefined): T | null {
  if (!s) return null;
  try {
    return JSON.parse(s) as T;
  } catch {
    return null;
  }
}

/** Lê a página de produto da Climba. Devolve null se não for página de produto (sem nome). */
export function lerPaginaProduto(html: string): PaginaProduto | null {
  const item = json<{ items?: { item_name?: string; item_brand?: string }[] }>(/'view_item',\s*(\{[^\n]*?\})\);/.exec(html)?.[1])?.items?.[0];
  const og = /<meta property="og:title" content="([^"]*)"/.exec(html)?.[1];
  const nome = limparNome(decodificarEntidades(item?.item_name || (og ? og.replace(/\s*-\s*Shopbike\s*$/i, "") : "")));
  if (!nome) return null;

  let categoria = "";
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    const j = json<{ "@type"?: string; itemListElement?: { name?: string; position?: number }[] }>(m[1]);
    if (j?.["@type"] === "BreadcrumbList" && j.itemListElement) {
      categoria = j.itemListElement
        .filter((i) => (i.position ?? 0) > 1 && i.name)
        .map((i) => i.name!.trim())
        .join(" › ");
      break;
    }
  }

  // só o bloco do produto: depois vem o texto padrão da loja (endereço, WhatsApp) e o vídeo
  const ini = html.indexOf('class="texto-descricao"');
  let descricao = "";
  if (ini >= 0) {
    const resto = html.slice(html.indexOf(">", ini) + 1);
    const fim = resto.search(/<div class="(descricao-item-estoque|default-text-pdt|gradientback)"/);
    descricao = htmlParaTexto(fim >= 0 ? resto.slice(0, fim) : resto.slice(0, 20_000));
  }

  // fotos em tamanho cheio (as pastas tiny/ e media/ são miniaturas, inclusive de produtos relacionados)
  const imagens = [...new Set(html.match(/https:\/\/static\.shopbike\.com\.br\/public\/shopbike\/imagens\/produtos\/[^"'\s)/]+\.(?:png|jpe?g|webp|gif)/gi) ?? [])];

  return { nome, marca: limparNome(item?.item_brand ?? ""), categoria, descricao: descricao.slice(0, 20_000), imagens: imagens.slice(0, 30) };
}

/* ---------------------------------------------------------------- pareamento pelo nome */

const TROCAS: [RegExp, string][] = [
  [/\bc\//g, "com "],
  [/\bs\//g, "sem "],
  [/\bshim\b/g, "shimano"],
  [/\bmac(an|ane|aneta)?\b/g, "macaneta"],
  [/\bvel\b/g, "v"],
  [/\bvelocidades?\b/g, "v"],
  [/\baro\s+(\d)/g, "aro$1"],
];
const VAZIAS = new Set(["de", "da", "do", "das", "dos", "e", "com", "para", "p", "em", "a", "o", "cor", "unidade", "un", "kit"]);

/** Palavras do nome para comparar: minúsculas, sem acento, abreviações trocadas, "48/38/28d" vira 48 38 28. */
export function palavrasDoNome(nome: string): string[] {
  let s = nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  for (const [de, para] of TROCAS) s = s.replace(de, para);
  s = s.replace(/(\d)\s*(v|d|t|mm|cm|kg|g)\b/g, "$1$2").replace(/(\d),(\d)/g, "$1.$2");
  const ps = s
    .split(/[^a-z0-9.]+/)
    .map((p) => p.replace(/^\.+|\.+$/g, ""))
    .filter((p) => p && !VAZIAS.has(p))
    .map((p) => p.replace(/^(\d+)d$/, "$1"));
  return [...new Set(ps)];
}

const numerica = (p: string) => /\d/.test(p);

/**
 * Nota de 0 a 1 para "é o mesmo produto". Palavras em comum (números valem mais), marca igual ajuda,
 * número que só um dos dois tem pesa contra, e "seminovo" de um lado só derruba.
 */
export function notaDoPar(climba: { nome: string; marca: string }, novo: { nome: string; marca: string | null }): number {
  const a = palavrasDoNome(climba.nome);
  const b = palavrasDoNome(novo.nome);
  if (!a.length || !b.length) return 0;
  const sb = new Set(b);
  const peso = (p: string) => (numerica(p) ? 1.5 : 1);
  const comum = a.filter((p) => sb.has(p));
  const uniao = new Set([...a, ...b]);
  let nota = comum.reduce((s, p) => s + peso(p), 0) / [...uniao].reduce((s, p) => s + peso(p), 0);
  const marcaA = palavrasDoNome(climba.marca).join(" ");
  const marcaB = palavrasDoNome(novo.marca ?? "").join(" ");
  if (marcaA && marcaB) nota += marcaA === marcaB ? 0.1 : -0.15;
  const numA = a.filter(numerica);
  const numB = b.filter(numerica);
  if (numA.length && numB.length && !numA.some((n) => sb.has(n))) nota -= 0.2;
  const semi = (ps: string[]) => ps.some((p) => p.startsWith("semi"));
  if (semi(a) !== semi(b)) nota -= 0.5;
  return Math.max(0, Math.min(1, Math.round(nota * 100) / 100));
}

/** Nota mínima para a tela marcar a sugestão como "provável". Abaixo disso a equipe escolhe. */
export const NOTA_PROVAVEL = 0.7;
/** Distância mínima para a segunda opção: dois candidatos quase iguais não contam como provável. */
export const FOLGA_PROVAVEL = 0.1;

export type Candidato = { id: string; nome: string; marca: string | null };

/** Os melhores candidatos para um produto da Climba, do mais provável para o menos. */
export function melhoresCandidatos(climba: { nome: string; marca: string }, candidatos: Candidato[], quantos = 3): { id: string; nome: string; nota: number; igual: boolean }[] {
  const chave = palavrasDoNome(climba.nome).sort().join(" ");
  return candidatos
    .map((c) => ({ id: c.id, nome: c.nome, nota: notaDoPar(climba, c), igual: palavrasDoNome(c.nome).sort().join(" ") === chave }))
    .filter((c) => c.nota > 0.2)
    .sort((x, y) => y.nota - x.nota)
    .slice(0, quantos);
}

/**
 * Sugestão provável: nota alta e bem à frente da segunda; ou nome com exatamente as mesmas palavras e
 * nenhum outro igual (a outra cor do mesmo modelo fica perto na nota, mas não é igual).
 */
export function provavel(cs: { nota: number; igual?: boolean }[]): boolean {
  if (!cs.length) return false;
  if (cs[0].igual && !cs.slice(1).some((c) => c.igual)) return true;
  return cs[0].nota >= NOTA_PROVAVEL && (cs.length < 2 || cs[0].nota - cs[1].nota >= FOLGA_PROVAVEL);
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Nome da loja antiga para o produto novo. Na Climba cada cor costuma ser um produto ("Camisa Furbo
 * Euro Essence Cacau"); na loja nova as cores são variações de um produto só. Então, se o produto
 * tem mais de uma variação, tira do fim do nome as palavras que são cor ou tamanho de alguma delas.
 * Devolve null se o nome não serve (vazio, todo em maiúsculas ou curto demais depois de limpar).
 */
export function nomeParaProduto(nomeAntigo: string, variacoes: { cor: string; tamanho: string }[]): string | null {
  const nome = limparNome(nomeAntigo);
  if (!nome || nome === nome.toLocaleUpperCase("pt-BR")) return null;
  if (variacoes.length < 2) return ajustarNome(nome);
  const extras = new Set(variacoes.flatMap((v) => `${v.cor} ${v.tamanho}`.split(/[\s/,-]+/)).map(semAcento).filter(Boolean));
  const palavras = nome.split(" ");
  while (palavras.length > 1) {
    const ultima = palavras[palavras.length - 1];
    const limpa = semAcento(ultima).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    const partes = limpa.split(/[/-]/).filter(Boolean);
    // "Branca e Laranja": tirada a última cor, o "e" e a cor de antes saem juntos
    const conector = ["e", "com"].includes(limpa) && palavras.length > 2 && extras.has(semAcento(palavras[palavras.length - 2]).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""));
    if (!limpa || ["-", "–", "|"].includes(ultima) || conector || (partes.length && partes.every((p) => extras.has(p)))) palavras.pop();
    else break;
  }
  const saida = palavras.join(" ").replace(/[\s\-–|,]+$/, "");
  return saida.length >= 3 ? ajustarNome(saida) : null;
}
