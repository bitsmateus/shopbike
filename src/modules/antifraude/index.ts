/* Antifraude: só as regras puras e os tipos (podem ir para o navegador). Banco em ./repositorio. */
export * from "./nota";
export * from "./vinculos";
export { detectarSinais, DIAS_CLIENTE_RECORRENTE, type FatosRisco } from "./detectar";
export { emailComCaraDeGerado, emailDescartavel, emailLembraONome, regrasDoEmail } from "./email";
