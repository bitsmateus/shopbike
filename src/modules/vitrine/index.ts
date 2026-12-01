/*
 * Editor visual da loja (vitrine por blocos).
 * Este index só exporta o que roda no navegador e no servidor.
 * Leitura do arquivo: `@/modules/vitrine/armazenamento` (só servidor).
 * Server functions do editor: `@/modules/vitrine/acoes`.
 */
export * from "./tipos";
export { PROPS_PADRAO, ESTILO_PADRAO, novoBloco, novoId, sitePadrao } from "./padrao";
export { FONTES, blocosNoAr, duplicarBloco, ehBike, inserirBloco, moverBloco, moverPara, paginaInicialVigente, paginaNoAr, paginaPorSlug, precoDoCard, produtosDaFonte, removerBloco } from "./operacoes";
