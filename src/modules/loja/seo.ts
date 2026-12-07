/*
 * A loja só aparece no Google depois da virada da Climba: até lá (local, homologação) fica "noindex".
 * Quem liga é a NX, no ambiente do servidor de produção (LOJA_INDEXAVEL=sim).
 */
export function lojaIndexavel() {
  return process.env.LOJA_INDEXAVEL === "sim";
}
