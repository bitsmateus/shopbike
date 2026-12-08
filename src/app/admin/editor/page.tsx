import type { Metadata } from "next";
import { connection } from "next/server";
import { exigirPermissao } from "@/modules/auth";
import { vitrinesDaLoja } from "@/modules/loja/repositorio";
import { FONTES } from "@/modules/vitrine";
import type { FonteProdutos } from "@/modules/vitrine/tipos";
import { lerVitrine } from "@/modules/vitrine/armazenamento";
import { EditorVisual } from "./editor";

export const metadata: Metadata = { title: "Editor visual · Painel ShopBike", robots: { index: false } };

/* Editor visual da loja em tela cheia (fora do shell do painel). ?pagina=inicial|black-friday|... */
export default async function EditorPage({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  await connection();
  await exigirPermissao("marketing");
  const a = await lerVitrine();
  const { pagina } = await searchParams;
  // produtos reais de todas as fontes: trocar a fonte no editor mostra na hora
  const vitrines = await vitrinesDaLoja(Object.keys(FONTES) as FonteProdutos[]);
  return <EditorVisual vitrines={vitrines} inicial={a.rascunho} publicado={a.publicado} revisao={a.revisao} paginaInicial={pagina && a.rascunho.paginas[pagina] ? pagina : "inicial"} />;
}
