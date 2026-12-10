/*
 * Situação do backup, lida do ultimo.json que o serviço de backup escreve (scripts/backup/backup.sh).
 * O app só lê a pasta (montada como somente leitura).
 */
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

export type UltimoBackup = {
  quando: string;
  backup: string;
  banco: string;
  tamanhoBanco: number;
  dados: string;
  tamanhoDados: number;
  conferido: boolean;
  tabelas: number;
  linhas: number;
  migracoes: number;
  segundos: number;
  erro: string | null;
  /** cópia fora do servidor (R2); ausente em backups antigos */
  fora?: { ligado: boolean; enviado: boolean; diasGuardados: number; erro: string | null };
};

/** Mais de 26 horas sem backup conferido = atrasado (o backup é diário). */
export const HORAS_ATRASO = 26;

export function situacaoDoBackup(ultimo: UltimoBackup | null, agora = Date.now()) {
  if (!ultimo) return { estado: "sem_backup" as const, horas: null };
  const horas = Math.floor((agora - new Date(ultimo.quando).getTime()) / 3_600_000);
  if (!ultimo.conferido) return { estado: "nao_conferido" as const, horas };
  if (horas >= HORAS_ATRASO) return { estado: "atrasado" as const, horas };
  return { estado: "ok" as const, horas };
}

/**
 * Cópia fora do servidor do último backup: "desligada" (sem BACKUP_R2_*), "ok" ou "falhou".
 * Na produção, desligada também é problema: o backup só no próprio servidor não protege contra perder a máquina.
 */
export function situacaoDaCopia(ultimo: UltimoBackup | null): "desligada" | "ok" | "falhou" | null {
  if (!ultimo) return null;
  if (!ultimo.fora?.ligado) return "desligada";
  return ultimo.fora.enviado ? "ok" : "falhou";
}

const pasta = () => process.env.BACKUP_PASTA || "";
export const backupConfigurado = () => Boolean(pasta());

export async function lerUltimoBackup(): Promise<UltimoBackup | null> {
  if (!pasta()) return null;
  try {
    return JSON.parse(await readFile(path.join(/* turbopackIgnore: true */ pasta(), "ultimo.json"), "utf8")) as UltimoBackup;
  } catch {
    return null;
  }
}

/** Backups guardados (mais novo primeiro): data, tamanho do banco e dos arquivos. */
export async function listarBackups() {
  if (!pasta()) return [];
  try {
    const nomes = await readdir(/* turbopackIgnore: true */ pasta());
    const datas = nomes.filter((n) => /^banco-\d{8}-\d{6}\.dump$/.test(n)).map((n) => n.slice(6, 21));
    const tam = async (n: string) => (nomes.includes(n) ? (await stat(path.join(/* turbopackIgnore: true */ pasta(), n))).size : 0);
    const lista = await Promise.all(datas.map(async (d) => ({ backup: d, tamanhoBanco: await tam(`banco-${d}.dump`), tamanhoDados: await tam(`dados-${d}.tar.gz`) })));
    return lista.sort((a, b) => b.backup.localeCompare(a.backup));
  } catch {
    return [];
  }
}
