/*
 * Relatórios do painel (ESPECIFICACAO §5.19): cálculos puros sobre uma Base. A base do Postgres
 * vem de ./repositorio (baseDoBanco), importado direto por quem roda no servidor (Passo 26).
 */
export { RELATORIOS, GRUPOS_RELATORIO, executarRelatorio, relatorioPorSlug } from "./definicoes";
export type { Coluna, Definicao, Execucao, Kpi, Linha, Parametros, TipoValor } from "./definicoes";
export { PERIODOS, type CodigoPeriodo } from "./periodo";
export { gerarCsv, gerarXlsx, nomeArquivo } from "./exportar";
export { baseVazia, dataBr, isoDoDia, type Base } from "./dados";
