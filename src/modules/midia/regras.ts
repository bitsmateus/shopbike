/*
 * Regras das imagens (puras, valem no navegador e no servidor).
 * Cada imagem enviada vira várias larguras em WebP e AVIF; a loja escolhe a menor que serve
 * (srcset). O original fica guardado sem metadados (sem GPS da câmera) para gerar tamanhos novos.
 */

/** Larguras geradas. 160 = miniatura do painel; 1600 = foto ampliada na página do produto. */
export const LARGURAS = [160, 480, 960, 1600] as const;
export const FORMATOS_SAIDA = ["webp", "avif"] as const;
export type FormatoSaida = (typeof FORMATOS_SAIDA)[number];

/** Formatos aceitos no envio (HEIC do iPhone não: a câmera exporta JPG no compartilhamento). */
export const FORMATOS_ENTRADA = ["jpeg", "png", "webp", "avif"] as const;
export type FormatoEntrada = (typeof FORMATOS_ENTRADA)[number];
export const TIPOS_ACEITOS = "image/jpeg,image/png,image/webp,image/avif";

export const MAX_BYTES = 10 * 1024 * 1024;
/** acima disso o arquivo pesa demais na memória do servidor (8000 × 6000 = 48 MP) */
export const MAX_PIXELS = 50_000_000;
/** lado menor abaixo disso fica borrado até na miniatura da lista */
export const MIN_LADO = 300;
/** imagens do editor visual: banner de faixa é baixo (1440 × 232), então o mínimo é bem menor */
export const MIN_LADO_VITRINE = 100;
/** abaixo disso a foto ampliada perde nitidez: aceita, com aviso */
export const LADO_RECOMENDADO = 1000;
export const MAX_FOTOS_PRODUTO = 20;

/** Larguras a gerar para uma imagem: nunca amplia; a maior é a própria largura (até 1600). */
export function largurasPara(largura: number): number[] {
  const maior = Math.min(largura, LARGURAS[LARGURAS.length - 1]);
  const l: number[] = LARGURAS.filter((w) => w < maior);
  l.push(maior);
  return l;
}

export type Conferencia = { ok: true; avisos: string[] } | { ok: false; erro: string };

/** Confere a imagem já lida (formato e tamanho reais, não o que o navegador disse). */
export function conferirImagem(i: { formato: string; largura: number; altura: number; bytes: number }, minLado: number = MIN_LADO): Conferencia {
  if (i.bytes > MAX_BYTES) return { ok: false, erro: `Imagem acima de ${MAX_BYTES / 1024 / 1024} MB.` };
  if (!(FORMATOS_ENTRADA as readonly string[]).includes(i.formato)) return { ok: false, erro: "Use JPG, PNG, WebP ou AVIF." };
  if (i.largura * i.altura > MAX_PIXELS) return { ok: false, erro: "Imagem grande demais (acima de 50 megapixels). Reduza antes de enviar." };
  const menor = Math.min(i.largura, i.altura);
  if (menor < minLado) return { ok: false, erro: `Imagem pequena demais (${i.largura} × ${i.altura}). O mínimo é ${minLado} px no lado menor.` };
  const avisos: string[] = [];
  if (Math.max(i.largura, i.altura) < LADO_RECOMENDADO) avisos.push(`Imagem de ${i.largura} × ${i.altura}: a foto ampliada pode ficar sem nitidez (recomendado ${LADO_RECOMENDADO} px ou mais).`);
  return { ok: true, avisos };
}

/*
 * Endereço público. Hoje o próprio servidor entrega (/api/midia); quando as imagens forem
 * para o R2, muda só esta base (TODO(r2): domínio do bucket atrás do Cloudflare).
 */
export const BASE_MIDIA = "/api/midia";

export function urlMidia(id: string, largura: number, formato: FormatoSaida = "webp") {
  return `${BASE_MIDIA}/${id}/${largura}.${formato}`;
}

export function srcSet(id: string, larguras: number[], formato: FormatoSaida = "webp") {
  return larguras.map((w) => `${urlMidia(id, w, formato)} ${w}w`).join(", ");
}

/** A menor largura gerada que cobre o alvo (ou a maior que houver). */
export function larguraPara(larguras: number[], alvo: number) {
  return larguras.find((w) => w >= alvo) ?? larguras[larguras.length - 1];
}

/** Nome do arquivo servido: "480.webp". */
/**
 * Imagem do editor visual: o site guarda uma URL (a da maior largura em WebP). Desta URL sai o
 * srcset completo (as larguras geradas são sempre as de largurasPara da maior). URL de fora: null.
 */
export function urlImagemVitrine(id: string, larguras: number[]) {
  return urlMidia(id, larguras[larguras.length - 1]);
}

export function srcSetDaUrl(url: string): { srcSet: string; srcSetAvif: string } | null {
  const m = /^\/api\/midia\/([0-9a-f-]{36})\/(\d{2,4})\.webp$/.exec(url);
  if (!m) return null;
  const larguras = largurasPara(Number(m[2]));
  return { srcSet: srcSet(m[1], larguras), srcSetAvif: srcSet(m[1], larguras, "avif") };
}

export function lerNomeVariante(nome: string): { largura: number; formato: FormatoSaida } | null {
  const m = /^(\d{2,4})\.(webp|avif)$/.exec(nome);
  return m ? { largura: Number(m[1]), formato: m[2] as FormatoSaida } : null;
}

/** Texto alternativo inicial: nome do produto, cor e posição. A equipe pode trocar por algo mais descritivo. */
export function altPadrao(nomeProduto: string, cor: string, posicao: number) {
  return [nomeProduto.trim(), cor.trim()].filter(Boolean).join(" – ") + (posicao > 1 ? ` (foto ${posicao})` : "");
}
