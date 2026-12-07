/*
 * Fotos do documento e da selfie (Passo 21). Ficam fora da pasta de mídia (que é pública), em
 * DOCUMENTOS_DIR (padrão <pasta de dados>/documentos, dentro do volume do backup), cifradas com
 * AES-256-GCM (chave derivada de TOTP_CHAVE). Só o painel abre, com permissão e registro de acesso.
 * Ao gravar, a foto é refeita em JPEG sem metadados (sai a localização do celular) e com no máximo
 * 2000 px no lado maior. Só no servidor.
 */
import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { cifrarBytes, decifrarBytes } from "@/modules/auth/cripto";
import { FOTOS_DOCUMENTO, MAX_BYTES_FOTO, type FotoDocumento } from "./decisao";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LADO_MAX = 2000;

function pasta() {
  // lida a cada chamada: os testes trocam a pasta pelo ambiente
  const dados = process.env.VITRINE_DADOS_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data");
  return path.resolve(/* turbopackIgnore: true */ process.env.DOCUMENTOS_DIR || path.join(/* turbopackIgnore: true */ dados, "documentos"));
}

function caminho(id: string, foto?: FotoDocumento) {
  if (!UUID.test(id) || (foto !== undefined && !FOTOS_DOCUMENTO.includes(foto))) throw new Error("Documento inválido");
  return foto ? path.join(/* turbopackIgnore: true */ pasta(), id, `${foto}.bin`) : path.join(/* turbopackIgnore: true */ pasta(), id);
}

/** Confere e refaz a foto. Erro em texto para o cliente. */
export async function prepararFoto(dados: Buffer): Promise<{ ok: true; jpeg: Buffer } | { ok: false; erro: string }> {
  if (dados.length === 0) return { ok: false, erro: "Escolha uma foto." };
  if (dados.length > MAX_BYTES_FOTO) return { ok: false, erro: "A foto passa de 10 MB. Tire outra ou mande uma menor." };
  try {
    const img = sharp(dados, { limitInputPixels: 60_000_000 });
    const m = await img.metadata();
    if (!m.format || !["jpeg", "png", "webp", "heif"].includes(m.format)) return { ok: false, erro: "Mande uma foto em JPG, PNG ou WEBP." };
    const jpeg = await img.rotate().resize({ width: LADO_MAX, height: LADO_MAX, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85, mozjpeg: true }).toBuffer();
    return { ok: true, jpeg };
  } catch {
    return { ok: false, erro: "Não conseguimos abrir esta foto. Tire outra e tente de novo." };
  }
}

export async function gravarFoto(id: string, foto: FotoDocumento, jpeg: Buffer) {
  const destino = caminho(id, foto);
  await fs.mkdir(path.dirname(destino), { recursive: true, mode: 0o700 });
  const tmp = `${destino}.parcial`;
  await fs.writeFile(tmp, cifrarBytes(jpeg), { mode: 0o600 });
  await fs.rename(tmp, destino);
}

export async function lerFoto(id: string, foto: FotoDocumento): Promise<Buffer | null> {
  try {
    return decifrarBytes(await fs.readFile(caminho(id, foto)));
  } catch {
    return null;
  }
}

export async function apagarFotos(id: string) {
  await fs.rm(caminho(id), { recursive: true, force: true });
}
