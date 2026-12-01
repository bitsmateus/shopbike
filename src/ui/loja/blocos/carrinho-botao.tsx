"use client";

import { useCarrinho } from "@/ui/loja/carrinho";
import { IconeSB } from "./icones";

/** Botão do carrinho no cabeçalho da loja (abre o mini carrinho). */
export function CarrinhoBotao() {
  const { quantidade, setAberto } = useCarrinho();
  return (
    <button className="s-cart" onClick={() => setAberto(true)} aria-label={`Carrinho, ${quantidade} itens`}>
      <IconeSB nome="carrinho" />
      {quantidade > 0 && <em>{quantidade}</em>}
    </button>
  );
}
