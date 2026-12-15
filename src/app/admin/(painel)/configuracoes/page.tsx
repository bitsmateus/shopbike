import type { Metadata } from "next";
import { Cabecalho } from "@/ui/painel/ui";
import { connection } from "next/server";
import { obterDadosLoja, retratoConfiguracoes } from "@/modules/loja/dados-repositorio";
import { listarFrete } from "@/modules/pedidos/frete";
import { Configuracoes } from "./configuracoes";

export const metadata: Metadata = { title: "Configurações" };

export default async function ConfiguracoesPage() {
  await connection();
  const [frete, dados, retrato] = await Promise.all([listarFrete(), obterDadosLoja(), retratoConfiguracoes()]);
  return (
    <>
      <Cabecalho titulo="Configurações" />
      <Configuracoes frete={frete} dados={dados} retrato={retrato} />
    </>
  );
}
