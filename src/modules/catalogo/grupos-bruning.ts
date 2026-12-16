/*
 * Categorias pelos grupos da Bruning: regras puras.
 * Cada produto da Bruning traz grupo e subgrupo (ex.: "PEÇAS" > "CÂMARA DE AR"). A loja antiga (Climba) tem
 * categorias com esses mesmos nomes (/pecas/camara-de-ar/c/123). A sugestão cria a categoria nova com o MESMO
 * endereço da antiga: assim o 301 da virada acha a categoria sozinho (src/modules/climba/regras.ts).
 */
import { gerarSlug } from "./regras";

export type CategoriaSugerida = { nome: string; slug: string; pai: { nome: string; slug: string } | null };

/** Siglas que ficam em maiúsculas no nome da categoria. */
const SIGLAS = new Set(["mtb", "bmx", "gps", "co2", "led", "usb", "tpu", "abs", "epi"]);

/** "CÂMARA DE AR" → "Câmara de ar"; "SCOOTER ( AUTOPROPELIDO )" → "Scooter (autopropelido)". */
export function nomeDeCategoria(texto: string) {
  const limpo = texto.replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim().toLocaleLowerCase("pt-BR");
  const palavras = limpo.split(" ").map((p) => (SIGLAS.has(p.replace(/[^a-z0-9]/g, "")) ? p.toUpperCase() : p));
  const s = palavras.join(" ");
  return s.charAt(0).toLocaleUpperCase("pt-BR") + s.slice(1);
}

/** "pecas-seminovas" → "Pecas seminovas" (sem acento: só quando não há nome melhor). */
const nomeDeSlug = (slug: string) => nomeDeCategoria(slug.replace(/-\d+$/, "").replace(/-/g, " "));
const semSufixo = (s: string) => s.replace(/-\d+$/, "");

/**
 * Categoria sugerida para um grupo/subgrupo, a partir dos caminhos de categoria da loja antiga
 * (cada caminho = slugs do mais geral ao mais específico). Sem par na loja antiga: null.
 * `nomes` = slug → nome com acento (os grupos da Bruning), para a categoria-mãe.
 */
export function sugerirCategoria(grupo: string, subgrupo: string, caminhos: string[][], nomes: Map<string, string> = new Map()): CategoriaSugerida | null {
  const gs = gerarSlug(grupo);
  const ss = gerarSlug(subgrupo);
  if (!gs) return null;
  const nomeDe = (slug: string) => nomes.get(semSufixo(slug)) ?? (slug === gs ? nomeDeCategoria(grupo) : nomeDeSlug(slug));
  if (!ss) {
    const topo = caminhos.find((c) => c.length === 1 && c[0] === gs);
    return topo ? { nome: nomeDeCategoria(grupo), slug: gs, pai: null } : null;
  }
  const mesmos = caminhos.filter((c) => c.length > 0 && semSufixo(c.at(-1)!) === ss);
  const escolhido = mesmos.find((c) => c.length === 2 && c[0] === gs) ?? mesmos.find((c) => c[0] === gs) ?? mesmos.sort((a, b) => a.length - b.length)[0];
  if (!escolhido) return null;
  const slug = escolhido.at(-1)!;
  const paiSlug = escolhido.length >= 2 ? escolhido.at(-2)! : null;
  return { nome: nomeDeCategoria(subgrupo), slug, pai: paiSlug ? { nome: nomeDe(paiSlug), slug: paiSlug } : null };
}

/** Rótulo de um grupo/subgrupo na tela. */
export const rotuloGrupo = (grupo: string, subgrupo: string) =>
  subgrupo ? `${nomeDeCategoria(grupo || "Sem grupo")} › ${nomeDeCategoria(subgrupo)}` : `${nomeDeCategoria(grupo || "Sem grupo")} (grupo inteiro)`;
