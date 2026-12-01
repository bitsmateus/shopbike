/*
 * Onde o site do editor fica guardado.
 * Etapa 0 (sem banco): arquivo JSON em VITRINE_DADOS_DIR (padrão ./data), com rascunho,
 * versão publicada e as últimas 20 versões. Imagens enviadas ficam na mesma pasta.
 * TODO(etapa1): tabelas `pagina`/`bloco` no Postgres e imagens no R2 (ESPECIFICACAO §13).
 * Só pode ser importado no servidor.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { sitePadrao } from "./padrao";
import type { Site } from "./tipos";

export type Arquivo = { rascunho: Site; publicado: Site; publicadoEm: string | null; versoes: { em: string; site: Site }[] };

// turbopackIgnore: a pasta é lida em tempo de execução, não entra no build
const PASTA = path.resolve(/* turbopackIgnore: true */ process.env.VITRINE_DADOS_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data"));
const ARQUIVO = path.join(PASTA, "vitrine.json");
export const PASTA_MIDIA = path.join(PASTA, "vitrine-midia");

export async function lerArquivo(): Promise<Arquivo> {
  try {
    const bruto = JSON.parse(await fs.readFile(ARQUIVO, "utf8")) as Arquivo;
    if (bruto?.rascunho?.versao === 1 && bruto?.publicado?.versao === 1) return bruto;
  } catch {
    // primeiro uso: ainda não há arquivo
  }
  const padrao = sitePadrao();
  return { rascunho: padrao, publicado: padrao, publicadoEm: null, versoes: [] };
}

export async function gravarArquivo(a: Arquivo) {
  await fs.mkdir(PASTA, { recursive: true });
  const tmp = ARQUIVO + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(a), "utf8");
  await fs.rename(tmp, ARQUIVO); // troca atômica: a loja nunca lê um arquivo pela metade
}

export async function siteRascunho() {
  return (await lerArquivo()).rascunho;
}

export async function sitePublicado() {
  return (await lerArquivo()).publicado;
}
