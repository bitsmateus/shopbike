/*
 * CSV que abre certo no Excel em português: separador ";", BOM UTF-8 e quebra CRLF.
 * Texto que começa com = + - @ vira fórmula no Excel (injeção): entra com apóstrofo.
 */
export function celulaCsv(x: string | number | null | undefined, sep = ";", protegerFormula = true) {
  const s = x === null || x === undefined ? "" : String(x);
  const seguro = protegerFormula && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /["\r\n]/.test(seguro) || seguro.includes(sep) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
}

export function montarCsv(linhas: (string | number | null | undefined)[][], sep = ";") {
  return "﻿" + linhas.map((l) => l.map((c) => celulaCsv(c, sep)).join(sep)).join("\r\n");
}

export function respostaCsv(csv: string, arquivo: string) {
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${arquivo}"`,
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
}

/** Valor em reais com vírgula (planilha brasileira). */
export const reaisCsv = (c: number | null | undefined) => (c === null || c === undefined ? "" : (c / 100).toFixed(2).replace(".", ","));
