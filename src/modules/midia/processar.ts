/* Gera as versões de uma imagem com sharp. Só no servidor. */
import "server-only";
import sharp, { type Metadata } from "sharp";
import { conferirImagem, FORMATOS_SAIDA, largurasPara, MAX_PIXELS, type FormatoEntrada } from "./regras";

export type ImagemProcessada = {
  largura: number;
  altura: number;
  formato: FormatoEntrada;
  larguras: number[];
  avisos: string[];
  arquivos: { nome: string; dados: Buffer }[];
};

const QUALIDADE = { webp: 80, avif: 55 } as const;
const EXT: Record<FormatoEntrada, string> = { jpeg: "jpg", png: "png", webp: "webp", avif: "avif" };

/** Formato real do arquivo (o AVIF aparece como "heif" com compressão av1). */
function formatoReal(m: Metadata): string {
  if (m.format === "heif") return m.compression === "av1" ? "avif" : "heif";
  return m.format ?? "";
}

export async function processarImagem(dados: Buffer, o: { minLado?: number } = {}): Promise<{ ok: true; imagem: ImagemProcessada } | { ok: false; erro: string }> {
  let meta: Metadata;
  try {
    meta = await sharp(dados, { limitInputPixels: MAX_PIXELS * 2 }).metadata();
  } catch {
    return { ok: false, erro: "O arquivo não é uma imagem válida." };
  }
  // foto de celular deitada pelo EXIF: largura e altura reais são as invertidas
  const deitada = (meta.orientation ?? 1) >= 5;
  const largura = (deitada ? meta.height : meta.width) ?? 0;
  const altura = (deitada ? meta.width : meta.height) ?? 0;
  const formato = formatoReal(meta);
  const conferida = conferirImagem({ formato, largura, altura, bytes: dados.length }, o.minLado);
  if (!conferida.ok) return conferida;

  const fmt = formato as FormatoEntrada;
  const larguras = largurasPara(largura);
  // rotate() endireita pela orientação do EXIF; sem withMetadata() a saída sai sem EXIF/GPS
  const base = () => sharp(dados, { limitInputPixels: MAX_PIXELS * 2 }).rotate();
  try {
    const tarefas: Promise<{ nome: string; dados: Buffer }>[] = [];
    for (const w of larguras)
      for (const f of FORMATOS_SAIDA)
        tarefas.push(
          base()
            .resize({ width: w, withoutEnlargement: true })
            [f]({ quality: QUALIDADE[f] })
            .toBuffer()
            .then((b) => ({ nome: `${w}.${f}`, dados: b })),
        );
    tarefas.push(
      base()
        .toFormat(fmt === "jpeg" ? "jpeg" : fmt === "avif" ? "avif" : fmt, fmt === "png" ? {} : { quality: 90 })
        .toBuffer()
        .then((b) => ({ nome: `original.${EXT[fmt]}`, dados: b })),
    );
    const arquivos = await Promise.all(tarefas);
    return { ok: true, imagem: { largura, altura, formato: fmt, larguras, avisos: conferida.avisos, arquivos } };
  } catch {
    return { ok: false, erro: "Não foi possível ler esta imagem (arquivo corrompido?)." };
  }
}
