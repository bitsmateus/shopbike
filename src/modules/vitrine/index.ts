/*
 * Editor visual da loja (vitrine por blocos).
 * Este index só exporta o que roda no navegador e no servidor.
 * Leitura e gravação no banco: `@/modules/vitrine/armazenamento` (só servidor).
 * Server functions do editor: `@/modules/vitrine/acoes`.
 */
export * from "./tipos";
export { PROPS_PADRAO, ESTILO_PADRAO, novoBloco, novoId, sitePadrao } from "./padrao";
export { FONTES, blocosNoAr, duplicarBloco, fontesDosBlocos, inserirBloco, lerLinkRodape, moverBloco, moverPara, paginaInicialVigente, paginaNoAr, paginaPorSlug, precoDoCard, removerBloco, trocarUrls, urlsLegadas } from "./operacoes";
// páginas institucionais (textos grandes): importe de "@/modules/vitrine/institucionais" só no editor
