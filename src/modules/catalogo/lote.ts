/*
 * Edição em lote no catálogo: categoria, marca e peso de vários produtos de uma vez.
 * Regras puras: o que cada mudança faz e como ela aparece no histórico do produto.
 */
import type { PesoPadrao } from "./peso-categoria";

/** Máximo de produtos numa ação em lote (seleção "todos do filtro"). */
export const LIMITE_LOTE = 5_000;

export type MudancaLote =
  /** trocar: a categoria passa a ser a única (principal); adicionar: entra junto (principal só se o produto não tinha) */
  | { tipo: "categoria"; categoriaId: string; modo: "trocar" | "adicionar" }
  | { tipo: "marca"; marcaId: string | null }
  /** peso real (tira a marca de estimado); medida vazia não muda a do produto */
  | { tipo: "peso"; peso: PesoPadrao };

/** Linha do histórico de cada produto. */
export function descreverMudanca(m: MudancaLote, nome: string | null): string {
  if (m.tipo === "categoria") return m.modo === "trocar" ? `categoria → ${nome ?? "?"}` : `categoria adicionada: ${nome ?? "?"}`;
  if (m.tipo === "marca") return `marca → ${nome ?? "sem marca"}`;
  const { pesoGramas, alturaCm, larguraCm, comprimentoCm } = m.peso;
  const medidas = [alturaCm && `altura ${alturaCm} cm`, larguraCm && `largura ${larguraCm} cm`, comprimentoCm && `comprimento ${comprimentoCm} cm`].filter(Boolean);
  return `peso → ${pesoGramas} g${medidas.length ? `, ${medidas.join(", ")}` : ""}`;
}

/** Aviso da tela depois da ação. */
export function resumoDoLote(m: MudancaLote, alterados: number, nome: string | null): string {
  const n = `${alterados.toLocaleString("pt-BR")} produto${alterados === 1 ? "" : "s"}`;
  if (!alterados) return "Nada mudou";
  if (m.tipo === "categoria") return m.modo === "trocar" ? `${n} agora em ${nome}` : `${nome} adicionada a ${n}`;
  if (m.tipo === "marca") return `${n} com a marca ${nome ?? "(sem marca)"}`;
  return `${n} com peso ${m.peso.pesoGramas.toLocaleString("pt-BR")} g`;
}
