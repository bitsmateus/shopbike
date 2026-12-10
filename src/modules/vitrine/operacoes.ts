/*
 * Regras puras do editor e da loja: mover/duplicar blocos, qual página vale
 * como inicial agora, quais blocos aparecem e o preço exibido nos cards.
 */
import type { CardLoja } from "@/modules/loja";
import { parcelasPermitidas, precoAVista, valorParcela } from "@/modules/precos/parcelamento";
import { novoId } from "./padrao";
import type { FonteProdutos, Pagina, QualquerBloco, Site } from "./tipos";

const copia = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export function moverBloco(blocos: QualquerBloco[], id: string, delta: number): QualquerBloco[] {
  const i = blocos.findIndex((b) => b.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= blocos.length) return blocos;
  const n = [...blocos];
  const [b] = n.splice(i, 1);
  n.splice(j, 0, b);
  return n;
}

/** Move o bloco `id` para a posição `destino` (índice na lista antes de remover). */
export function moverPara(blocos: QualquerBloco[], id: string, destino: number): QualquerBloco[] {
  const i = blocos.findIndex((b) => b.id === id);
  if (i < 0) return blocos;
  const n = [...blocos];
  const [b] = n.splice(i, 1);
  n.splice(Math.max(0, Math.min(destino > i ? destino - 1 : destino, n.length)), 0, b);
  return n;
}

export function duplicarBloco(blocos: QualquerBloco[], id: string): { blocos: QualquerBloco[]; novo?: string } {
  const i = blocos.findIndex((b) => b.id === id);
  if (i < 0) return { blocos };
  const c = { ...copia(blocos[i]), id: novoId() };
  const n = [...blocos];
  n.splice(i + 1, 0, c);
  return { blocos: n, novo: c.id };
}

export function removerBloco(blocos: QualquerBloco[], id: string) {
  return blocos.filter((b) => b.id !== id);
}

export function inserirBloco(blocos: QualquerBloco[], bloco: QualquerBloco, posicao: number) {
  const n = [...blocos];
  n.splice(Math.max(0, Math.min(posicao, n.length)), 0, bloco);
  return n;
}

const dentro = (agora: Date, de: string, ate: string) => (!de || new Date(de) <= agora) && (!ate || agora <= new Date(ate));

/** A página está no ar agora? (publicada, ou agendada e dentro do período) */
export function paginaNoAr(p: Pagina, agora = new Date()) {
  if (p.status === "publicada") return !p.tirarEm || agora <= new Date(p.tirarEm);
  if (p.status === "agendada") return !!p.publicarEm && dentro(agora, p.publicarEm, p.tirarEm);
  return false;
}

/** Página inicial vigente: um hotsite marcado para substituir a inicial no período, senão a inicial. */
export function paginaInicialVigente(site: Site, agora = new Date()): Pagina {
  const hotsite = Object.entries(site.paginas).find(([k, p]) => k !== "inicial" && p.substituiInicial && p.publicarEm && paginaNoAr(p, agora) && dentro(agora, p.publicarEm, p.tirarEm));
  return hotsite ? hotsite[1] : site.paginas.inicial;
}

export function paginaPorSlug(site: Site, slug: string, agora = new Date()): Pagina | undefined {
  const alvo = "/" + slug.replace(/^\/+/, "");
  const p = Object.values(site.paginas).find((x) => x.slug === alvo && x.slug !== "/");
  return p && paginaNoAr(p, agora) ? p : undefined;
}

/** Blocos que entram na loja agora (o agendamento do bloco filtra aqui; o dispositivo filtra no CSS). */
export function blocosNoAr(p: Pagina, agora = new Date()) {
  return p.blocos.filter((b) => !b.agenda.ativa || dentro(agora, b.agenda.de, b.agenda.ate));
}

/* ---------- produtos dos blocos (vêm do catálogo: src/modules/loja/repositorio.ts) ---------- */

export const FONTES: Record<FonteProdutos, string> = {
  promocao: "Em promoção",
  "mais-vendidos": "Mais vendidos do mês",
  lancamentos: "Lançamentos (últimos que entraram na loja)",
  mtb: "Mountain bike",
  speed: "Speed",
  eletrica: "Elétricas",
  infantil: "Infantil",
  seminovas: "Seminovas",
  pecas: "Peças",
  acessorios: "Acessórios",
  vestuario: "Vestuário",
};

/** Fontes de produtos usadas nos blocos (a loja só busca as que a página mostra). */
export function fontesDosBlocos(blocos: QualquerBloco[]): FonteProdutos[] {
  return [...new Set(blocos.flatMap((b) => (b.tipo === "produtos" ? [b.props.fonte] : [])))];
}

/** Preço do card no padrão da loja: "de/por no cartão", "Nx R$ y" e "R$ z no pix". Centavos. */
export function precoDoCard(p: Pick<CardLoja, "preco" | "precoDe" | "parcelas" | "descontoPix">, parcelasMax: number) {
  const n = parcelasPermitidas(p.preco, Math.min(p.parcelas.maxParcelas, parcelasMax), { limiteLoja: p.parcelas.maxParcelas, parcelaMinimaCentavos: p.parcelas.parcelaMinimaCentavos });
  const temDe = !!p.precoDe && p.precoDe > p.preco;
  return {
    de: temDe ? p.precoDe! : undefined,
    por: p.preco,
    parcelas: n,
    parcela: valorParcela(p.preco, n),
    pix: precoAVista(p.preco, p.descontoPix),
    descontoPct: temDe ? Math.floor((100 * (p.precoDe! - p.preco)) / p.precoDe!) : 0,
  };
}

/** Imagens do editor da Etapa 0 (pasta solta) citadas no site, sem repetir. */
export function urlsLegadas(json: string): string[] {
  return [...new Set(json.match(/\/api\/vitrine\/midia\/[0-9a-f-]{36}\.(?:jpg|png|webp)/g) ?? [])];
}

/** Troca URLs dentro do site (JSON) de uma vez, sem mexer em texto que só contenha parte delas. */
export function trocarUrls(json: string, mapa: Map<string, string>): string {
  if (!mapa.size) return json;
  return json.replace(/"(\/api\/vitrine\/midia\/[0-9a-f-]{36}\.(?:jpg|png|webp))"/g, (todo, url: string) => (mapa.has(url) ? JSON.stringify(mapa.get(url)) : todo));
}

/** Uma linha de link do rodapé: "Texto | /endereco" (sem "|", só texto). */
export function lerLinkRodape(linha: string): { texto: string; link: string } {
  const i = linha.lastIndexOf("|");
  if (i < 0) return { texto: linha.trim(), link: "" };
  return { texto: linha.slice(0, i).trim(), link: linha.slice(i + 1).trim() };
}
