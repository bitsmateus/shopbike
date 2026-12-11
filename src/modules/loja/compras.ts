/*
 * Compras na loja (decisão de 11/12/2026): a loja sobe no servidor como vitrine, sem nenhum botão de
 * compra, até a ShopBike liberar. Com LOJA_COMPRAS vazia:
 * - a página do produto não mostra "Adicionar ao carrinho" nem "Comprar pelo WhatsApp";
 * - o cabeçalho não mostra o carrinho;
 * - carrinho, checkout, link de pagamento e página do pedido voltam para a home (proxy.ts);
 * - as ações do servidor recusam (quem chamar direto também não compra).
 * Quem liga é a NX, no ambiente do servidor (LOJA_COMPRAS=sim), junto com a Rede e o Pix configurados.
 */
type Env = Record<string, string | undefined>;

export const comprasLigadas = (env: Env = process.env) => env.LOJA_COMPRAS === "sim";

export const MENSAGEM_COMPRAS_FECHADAS = "As compras pelo site ainda não estão abertas. Fale com a gente no WhatsApp.";

/** Telas da compra: fechadas enquanto as compras estão desligadas. */
const ROTAS_DE_COMPRA = ["/carrinho", "/checkout", "/pagar", "/pedido"];

export function rotaDeCompra(pathname: string) {
  return ROTAS_DE_COMPRA.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}
