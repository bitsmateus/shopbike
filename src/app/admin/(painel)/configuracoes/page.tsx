import type { Metadata } from "next";
import { Cabecalho } from "@/ui/painel/ui";
import { connection } from "next/server";
import { listarFrete } from "@/modules/pedidos/frete";
import { Configuracoes } from "./configuracoes";

export const metadata: Metadata = { title: "Configurações" };

export default async function ConfiguracoesPage() {
  await connection();
  const frete = await listarFrete();
  return (
    <>
      <Cabecalho titulo="Configurações" />
      <Configuracoes frete={frete} />
    </>
  );
}
