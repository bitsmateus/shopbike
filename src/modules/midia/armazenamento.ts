/*
 * Onde os arquivos de imagem ficam. Por enquanto, numa pasta do servidor (MIDIA_DIR, padrão
 * <pasta de dados>/midia, dentro do volume que o backup diário já copia).
 * TODO(r2): mesmo contrato (gravar/ler/apagar) num bucket S3-compatível quando a ShopBike tiver o R2.
 * Só no servidor.
 */
import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NOME = /^[a-z0-9]+\.[a-z0-9]+$/;

function pasta() {
  // lida a cada chamada: os testes trocam a pasta pelo ambiente
  const dados = process.env.VITRINE_DADOS_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data");
  return path.resolve(/* turbopackIgnore: true */ process.env.MIDIA_DIR || path.join(/* turbopackIgnore: true */ dados, "midia"));
}

function caminho(id: string, nome?: string) {
  if (!UUID.test(id) || (nome !== undefined && !NOME.test(nome))) throw new Error("Nome de mídia inválido");
  return nome === undefined ? path.join(/* turbopackIgnore: true */ pasta(), id) : path.join(/* turbopackIgnore: true */ pasta(), id, nome);
}

/** Grava todos os arquivos de uma mídia de uma vez: escreve numa pasta temporária e troca o nome no fim. */
export async function gravarArquivos(id: string, arquivos: { nome: string; dados: Buffer }[]) {
  const final = caminho(id);
  const tmp = `${final}.parcial`;
  await fs.rm(tmp, { recursive: true, force: true });
  await fs.mkdir(tmp, { recursive: true });
  for (const a of arquivos) {
    caminho(id, a.nome); // confere o nome
    await fs.writeFile(path.join(/* turbopackIgnore: true */ tmp, a.nome), a.dados);
  }
  await fs.rename(tmp, final);
}

export async function lerArquivo(id: string, nome: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(caminho(id, nome));
  } catch {
    return null;
  }
}

export async function apagarArquivos(id: string) {
  await fs.rm(caminho(id), { recursive: true, force: true });
}

export async function existe(id: string) {
  return fs
    .stat(caminho(id))
    .then((s) => s.isDirectory())
    .catch(() => false);
}
