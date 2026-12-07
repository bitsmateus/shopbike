import type { Metadata } from "next";
import { avaliacoesPendentes } from "@/mock/painel";
import { numero } from "@/lib/format";
import { Cabecalho } from "@/ui/painel/ui";
import { Moderacao } from "./moderacao";

export const metadata: Metadata = { title: "Avaliações e perguntas" };

// TODO(Passo 25, docs/ROTEIRO.md): nota média e tempo de resposta vêm das avaliações no banco.
export default function AvaliacoesPage() {
  return (
    <>
      <Cabecalho
        titulo="Avaliações e perguntas"
        kpis={[
          { icon: "star", rotulo: "Nota média da loja", valor: "—" },
          { icon: "doc", rotulo: "Aguardando moderação", valor: numero(avaliacoesPendentes.length) },
          { icon: "clock", rotulo: "Tempo de resposta", valor: "—" },
        ]}
      />
      <Moderacao />
    </>
  );
}
