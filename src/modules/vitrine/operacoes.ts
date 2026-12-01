/*
 * Regras puras do editor e da loja: mover/duplicar blocos, qual página vale
 * como inicial agora, quais blocos aparecem e o preço exibido nos cards.
 */
import { produtos, type Produto } from "@/mock/catalogo";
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

/* ---------- produtos dos blocos (Etapa 0: catálogo fictício) ---------- */

export const FONTES: Record<FonteProdutos, string> = {
  promocao: "Em promoção",
  "mais-vendidos": "Mais vendidos do mês",
  mtb: "Mountain bike",
  speed: "Speed",
  eletrica: "Elétricas",
  infantil: "Infantil",
  seminovas: "Seminovas",
  pecas: "Peças",
  acessorios: "Acessórios",
  vestuario: "Vestuário",
};

const BIKES = new Set(["mtb", "speed", "urbana", "eletrica", "infantil", "seminovas"]);

// TODO(etapa1): trocar o mock pelo módulo de catálogo (vitrines automáticas por regra).
export function produtosDaFonte(fonte: FonteProdutos, quantidade: number): Produto[] {
  let lista: Produto[];
  if (fonte === "promocao") lista = produtos.filter((p) => p.precoDe && p.precoDe > p.preco);
  else if (fonte === "mais-vendidos") lista = [...produtos].sort((a, b) => b.vendidos30d - a.vendidos30d);
  else if (fonte === "acessorios") lista = produtos.filter((p) => ["acessorios", "vestuario", "pecas"].includes(p.categoria));
  else lista = produtos.filter((p) => p.categoria === fonte);
  return lista.slice(0, Math.max(1, quantidade));
}

export function ehBike(p: Produto) {
  return BIKES.has(p.categoria);
}

/** Preço do card no padrão da loja: "de/por no cartão", "Nx R$ y" e "R$ z no pix". Centavos. */
export function precoDoCard(p: Produto, parcelasMax: number) {
  const n = parcelasPermitidas(p.preco, Math.min(p.limiteParcelas ?? parcelasMax, parcelasMax));
  return {
    de: p.precoDe && p.precoDe > p.preco ? p.precoDe : undefined,
    por: p.preco,
    parcelas: n,
    parcela: valorParcela(p.preco, n),
    pix: precoAVista(p.preco),
    descontoPct: p.precoDe && p.precoDe > p.preco ? Math.floor((1 - p.preco / p.precoDe) * 100) : 0,
  };
}
