import type { Metadata } from "next";
import { connection } from "next/server";
import { exigirUsuario } from "@/modules/auth";
import { lerArquivo } from "@/modules/vitrine/armazenamento";
import { EditorVisual } from "./editor";

export const metadata: Metadata = { title: "Editor visual · Painel ShopBike", robots: { index: false } };

/* Editor visual da loja em tela cheia (fora do shell do painel). ?pagina=inicial|black-friday|... */
export default async function EditorPage({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  await connection();
  await exigirUsuario(); // TODO(etapa1): permissão "vitrine" (Passo 5)
  const a = await lerArquivo();
  const { pagina } = await searchParams;
  return <EditorVisual inicial={a.rascunho} publicado={a.publicado} paginaInicial={pagina && a.rascunho.paginas[pagina] ? pagina : "inicial"} />;
}
