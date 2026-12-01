/*
 * Texto editável: na loja é só o texto; no editor vira <span data-f="caminho"> para
 * o canvas saber qual campo o clique edita.
 */
export function tx(editor: boolean, campo: string, valor: string, multilinha = false) {
  if (!editor) return valor;
  return (
    <span data-f={campo} data-area={multilinha ? "1" : undefined}>
      {valor}
    </span>
  );
}

/** Só aceita links internos, âncoras e https (o lojista digita o link). */
export function linkSeguro(v: string | undefined) {
  if (!v) return "#";
  return v.startsWith("/") || v.startsWith("#") || v.startsWith("https://") ? v : "#";
}
