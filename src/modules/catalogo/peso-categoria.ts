/*
 * Peso e caixa padrão por categoria (frete): regras puras.
 * A Bruning não manda peso (0 em todos os itens, 08/12/2026). Sem peso, o frete conta 1 kg por item
 * (PESO_PADRAO_GRAMAS), o que erra muito para bicicleta e para peça pequena. A categoria guarda um peso e
 * uma caixa típicos; o produto sem peso recebe os da categoria (ou de uma mãe) e fica marcado como estimado.
 *
 * TODO(confirmar): os pesos sugeridos abaixo são estimativas de mercado (produto embalado) para a ShopBike
 * conferir. Ver docs/DECISOES.md, 16/12/2026.
 */
import { gerarSlug } from "./regras";

export type PesoPadrao = { pesoGramas: number; alturaCm: number | null; larguraCm: number | null; comprimentoCm: number | null };

/** Limites do formulário (iguais aos do produto: até 200 kg e 300 cm). */
export const PESO_MAX_GRAMAS = 200_000;
export const MEDIDA_MAX_CM = 300;

/**
 * Sugestões por palavra (começo de palavra no endereço da categoria), da mais específica para a mais geral.
 * [palavras (todas no endereço), peso g, altura, largura, comprimento em cm]
 */
const SUGESTOES: [string[], number, number, number, number][] = [
  [["e-bike"], 25_000, 80, 25, 150],
  [["ebike"], 25_000, 80, 25, 150],
  [["scooter"], 15_000, 60, 25, 120],
  [["patinete"], 12_000, 60, 25, 110],
  [["moto"], 40_000, 90, 40, 160],
  [["triciclo"], 15_000, 70, 40, 110],
  [["infanto"], 12_000, 60, 20, 110],
  [["infantil"], 10_000, 60, 20, 100],
  [["mountain-bike"], 16_000, 80, 25, 140],
  [["speed"], 12_000, 80, 25, 140],
  [["gravel"], 13_000, 80, 25, 140],
  [["passeio"], 17_000, 80, 25, 145],
  [["dirt"], 15_000, 80, 25, 140],
  [["bicicleta"], 16_000, 80, 25, 140],
  [["quadro"], 3_000, 60, 20, 80],
  [["suspensao"], 2_500, 20, 20, 70],
  [["garfo"], 2_000, 20, 20, 70],
  [["roda"], 2_000, 75, 15, 75],
  [["aro"], 800, 70, 5, 70],
  [["pneu"], 800, 10, 35, 35],
  [["camara"], 200, 5, 10, 15],
  [["capacete"], 500, 20, 25, 30],
  [["sapatilha"], 1_000, 15, 25, 35],
  [["jaqueta"], 400, 5, 25, 30],
  [["corta-vento"], 300, 5, 20, 25],
  [["oculos"], 200, 8, 10, 20],
  [["luva"], 150, 5, 15, 20],
  [["meia"], 100, 3, 12, 20],
  [["camisa"], 250, 5, 20, 30],
  [["jersey"], 250, 5, 20, 30],
  [["bermuda"], 300, 5, 20, 30],
  [["bretelle"], 350, 5, 20, 30],
  [["calca"], 400, 5, 25, 30],
  [["selim"], 400, 12, 18, 30],
  [["canote"], 400, 6, 6, 40],
  [["guidao"], 400, 10, 10, 75],
  [["mesa"], 250, 8, 8, 15],
  [["pedivela"], 900, 10, 20, 40],
  [["pedal"], 450, 10, 15, 15],
  [["cassete"], 450, 8, 15, 15],
  [["corrente"], 350, 5, 10, 15],
  [["cambio"], 350, 8, 12, 18],
  [["coroa"], 250, 3, 20, 20],
  [["cubo"], 500, 10, 10, 15],
  [["disco"], 200, 2, 18, 18],
  [["freio"], 400, 8, 15, 25],
  [["movimento"], 300, 6, 8, 12],
  [["bomba"], 400, 8, 8, 40],
  [["cadeirinha"], 2_500, 40, 35, 45],
  [["transbike"], 5_000, 30, 40, 90],
  [["bagageiro"], 1_200, 10, 20, 50],
  [["cadeado"], 600, 8, 12, 25],
  [["farol"], 200, 6, 8, 12],
  [["ferramenta"], 400, 6, 12, 25],
  [["suplemento"], 200, 6, 10, 15],
  [["caramanhola"], 150, 8, 8, 25],
  [["manopla"], 150, 5, 10, 15],
  [["rolamento"], 60, 3, 5, 5],
  [["raio"], 30, 2, 5, 30],
  [["pastilha"], 60, 2, 6, 8],
  [["paralama"], 400, 8, 15, 60],
  [["descanso"], 300, 5, 8, 30],
  [["cesta"], 800, 25, 30, 35],
  [["suporte", "parede"], 800, 10, 15, 40],
  [["suporte"], 150, 5, 8, 12],
  [["ciclocomputador"], 150, 6, 10, 12],
  [["kit", "reparo"], 150, 4, 10, 15],
  [["carregador"], 250, 6, 10, 15],
  [["macaquinho"], 250, 5, 20, 30],
  [["colete"], 200, 5, 20, 25],
  [["regata"], 150, 3, 20, 25],
  [["manguito"], 100, 3, 12, 20],
  [["bone"], 150, 12, 20, 25],
  [["bandana"], 80, 2, 12, 15],
  [["cera"], 200, 5, 8, 15],
  [["buzina"], 100, 5, 8, 10],
  [["campainha"], 100, 5, 8, 10],
  [["sinalizador"], 100, 5, 8, 10],
  [["espelho"], 100, 5, 10, 15],
  [["co2"], 100, 3, 5, 15],
  [["adesivo"], 50, 1, 15, 20],
];

/** Peso e caixa sugeridos para uma categoria pelo endereço e pelo nome (null = sem sugestão). */
export function pesoSugerido(slugOuNome: string): PesoPadrao | null {
  // casa no começo de uma palavra do endereço ("aro" acha "aros", não "farol")
  const s = `-${gerarSlug(slugOuNome)}`;
  for (const [palavras, peso, a, l, c] of SUGESTOES) if (palavras.every((p) => s.includes(`-${p}`))) return { pesoGramas: peso, alturaCm: a, larguraCm: l, comprimentoCm: c };
  return null;
}

/** Padrão que vale para a categoria: o dela ou o da mãe mais próxima que tiver. */
export function padraoEfetivo(id: string, cats: { id: string; paiId: string | null; padrao: PesoPadrao | null }[]): PesoPadrao | null {
  const porId = new Map(cats.map((c) => [c.id, c]));
  let atual = porId.get(id);
  for (let i = 0; atual && i < 10; i++) {
    if (atual.padrao) return atual.padrao;
    atual = atual.paiId ? porId.get(atual.paiId) : undefined;
  }
  return null;
}

/** Valida o que veio do formulário (vazio = sem padrão). */
export function lerPesoPadrao(v: { peso: string; altura: string; largura: string; comprimento: string }): { ok: true; padrao: PesoPadrao | null } | { ok: false; erro: string } {
  const n = (t: string) => (t.trim() === "" ? null : Number(t.replace(",", ".")));
  const peso = n(v.peso);
  const [a, l, c] = [n(v.altura), n(v.largura), n(v.comprimento)];
  if (peso === null) return a === null && l === null && c === null ? { ok: true, padrao: null } : { ok: false, erro: "Informe o peso para usar as medidas." };
  if (!Number.isInteger(peso) || peso < 1 || peso > PESO_MAX_GRAMAS) return { ok: false, erro: "Peso em gramas, de 1 a 200.000." };
  for (const m of [a, l, c]) if (m !== null && (!Number.isInteger(m) || m < 1 || m > MEDIDA_MAX_CM)) return { ok: false, erro: "Medidas em centímetros inteiros, de 1 a 300." };
  return { ok: true, padrao: { pesoGramas: peso, alturaCm: a, larguraCm: l, comprimentoCm: c } };
}
