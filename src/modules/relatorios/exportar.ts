/* Exportação dos relatórios em CSV (Excel em português) e XLSX, com os mesmos números da tela. */
import { strToU8, zipSync } from "fflate";
import type { Coluna, Execucao, Linha } from "./definicoes";

const numeroBr = (n: number, casas: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas, useGrouping: false });

function valorCsv(c: Coluna, v: Linha[string]) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return /[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  if (c.tipo === "reais") return numeroBr(v / 100, 2);
  if (c.tipo === "pct" || c.tipo === "decimal" || c.tipo === "dias") return numeroBr(v, 1);
  return String(v);
}

const cabecalhoArquivo = (e: Execucao) => [e.def.titulo, e.def.semPeriodo ? `Posição de hoje` : `Período: ${e.periodo.rotulo}`];

/** CSV com ";" e vírgula decimal (abre direto no Excel em português). Valores em reais. */
export function gerarCsv(e: Execucao): Uint8Array {
  const linhas = [
    ...cabecalhoArquivo(e).map((t) => `"${t}"`),
    "",
    e.colunas.map((c) => (c.tipo === "reais" ? `${c.rotulo} (R$)` : c.tipo === "pct" ? `${c.rotulo} (%)` : c.rotulo)).join(";"),
    ...e.linhas.map((l) => e.colunas.map((c) => valorCsv(c, l[c.id])).join(";")),
  ];
  return strToU8("﻿" + linhas.join("\r\n") + "\r\n");
}

/* ---------- XLSX mínimo (uma planilha, estilos para R$, % e inteiros) ---------- */

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colLetra = (n: number) => {
  let s = "";
  for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
// estilos: 0 padrão, 1 negrito, 2 R$, 3 %, 4 inteiro, 5 decimal, 6 título
const ESTILO = { texto: 0, classe: 0, reais: 2, pct: 3, inteiro: 4, decimal: 5, dias: 5 } as const;

function celula(ref: string, c: Coluna | null, v: Linha[string], estilo?: number) {
  if (v === null || v === undefined || v === "") return `<c r="${ref}"${estilo ? ` s="${estilo}"` : ""}/>`;
  if (typeof v === "string" || !c || c.tipo === "texto" || c.tipo === "classe") return `<c r="${ref}" t="inlineStr"${estilo ? ` s="${estilo}"` : ""}><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`;
  const n = c.tipo === "reais" ? v / 100 : v;
  return `<c r="${ref}" s="${estilo ?? ESTILO[c.tipo]}"><v>${Number.isFinite(n) ? n : 0}</v></c>`;
}

export function gerarXlsx(e: Execucao): Uint8Array {
  const rows: string[] = [];
  const [titulo, periodo] = cabecalhoArquivo(e);
  rows.push(`<row r="1">${celula("A1", null, titulo, 6)}</row>`);
  rows.push(`<row r="2">${celula("A2", null, periodo, 0)}</row>`);
  rows.push(`<row r="4">${e.colunas.map((c, i) => celula(`${colLetra(i)}4`, null, c.rotulo, 1)).join("")}</row>`);
  e.linhas.forEach((l, k) => {
    const r = k + 5;
    rows.push(`<row r="${r}">${e.colunas.map((c, i) => celula(`${colLetra(i)}${r}`, c, l[c.id])).join("")}</row>`);
  });
  const larguras = e.colunas.map((c, i) => {
    const max = Math.max(c.rotulo.length, ...e.linhas.slice(0, 200).map((l) => String(l[c.id] ?? "").length));
    return `<col min="${i + 1}" max="${i + 1}" width="${Math.min(48, Math.max(10, max + 2))}" customWidth="1"/>`;
  });
  const ultima = `${colLetra(Math.max(0, e.colunas.length - 1))}${Math.max(4, e.linhas.length + 4)}`;
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${ultima}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${larguras.join("")}</cols><sheetData>${rows.join("")}</sheetData><autoFilter ref="A4:${ultima}"/></worksheet>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="&quot;R$&quot; #,##0.00"/><numFmt numFmtId="165" formatCode="0.0&quot;%&quot;"/><numFmt numFmtId="166" formatCode="0.0"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const nomeAba = xml(e.def.titulo.replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  return zipSync({
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${nomeAba}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${nomeAba.replace(/'/g, "''")}'!$A$4:$${colLetra(Math.max(0, e.colunas.length - 1))}$${Math.max(4, e.linhas.length + 4)}</definedName></definedNames></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    "xl/worksheets/sheet1.xml": strToU8(sheet),
    "xl/styles.xml": strToU8(styles),
  });
}

export function nomeArquivo(e: Execucao, ext: "csv" | "xlsx") {
  const per = e.def.semPeriodo ? "hoje" : `${new Date(e.periodo.de * 86_400_000).toISOString().slice(0, 10)}_a_${new Date(e.periodo.ate * 86_400_000).toISOString().slice(0, 10)}`;
  return `shopbike-${e.def.slug}-${per}.${ext}`;
}
