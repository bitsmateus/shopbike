import type { Metadata } from "next";
import { trocas } from "@/mock/painel";
import { Cabecalho } from "@/ui/painel/ui";
import { Trocas } from "./trocas";

export const metadata: Metadata = { title: "Trocas e devoluções" };

// TODO(Passo 23, docs/ROTEIRO.md): trocas, tempo médio e taxa de troca vêm do banco.
export default function TrocasPage() {
  const abertas = trocas.filter((t) => !["Concluído", "Recusado"].includes(t.status));
  return (
    <>
      <Cabecalho
        titulo="Trocas e devoluções"
        kpis={[
          { icon: "sync", rotulo: "Abertas", valor: `${abertas.length}` },
          { icon: "clock", rotulo: "Tempo médio", valor: "—" },
          { icon: "chart", rotulo: "Taxa de troca (30d)", valor: "—" },
        ]}
      />
      <Trocas />
    </>
  );
}
