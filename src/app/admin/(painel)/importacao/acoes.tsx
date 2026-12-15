"use client";

import { Icon } from "@/ui/icons";
import { useAviso } from "@/ui/painel/controles";
import { Botao } from "@/ui/painel/ui";

/** Copia o link público do feed (o Google e a Meta leem esse endereço sozinhos). */
export function CopiarFeed({ url }: { url: string }) {
  const { avisar, aviso } = useAviso();
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(url);
      avisar("Link do feed copiado: cole no Merchant Center ou no Gerenciador de Comércio");
    } catch {
      avisar(url);
    }
  };
  return (
    <>
      <Botao tamanho="card" onClick={copiar}>
        <Icon name="copy" className="size-4" /> Copiar link
      </Botao>
      {aviso}
    </>
  );
}
