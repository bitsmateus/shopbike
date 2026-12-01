/*
 * Relatórios do painel (ESPECIFICACAO §5.19). Etapa 0: calculados sobre a base
 * gerada em dados.ts; na Etapa 1 a mesma interface passa a ler o Postgres.
 */
export { RELATORIOS, GRUPOS_RELATORIO, executarRelatorio, relatorioPorSlug } from "./definicoes";
export type { Coluna, Definicao, Execucao, Kpi, Linha, Parametros, TipoValor } from "./definicoes";
export { PERIODOS, type CodigoPeriodo } from "./periodo";
export { gerarCsv, gerarXlsx, nomeArquivo } from "./exportar";
export { dataBr, isoDoDia } from "./dados";
