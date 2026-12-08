import type { Metadata } from "next";
import { connection } from "next/server";
import { exigirUsuario } from "@/modules/auth";
import { notaTexto, STATUS_MODERACAO, type StatusModeracao } from "@/modules/avaliacoes";
import { filaModeracao, resumoModeracao } from "@/modules/avaliacoes/repositorio";
import { numero } from "@/lib/format";
import { Cabecalho } from "@/ui/painel/ui";
import { Moderacao } from "./moderacao";

export const metadata: Metadata = { title: "Avaliações e perguntas" };

type Props = { searchParams: Promise<{ s?: string }> };

/** "3 h", "1,5 dia" */
function tempo(horas: number | null) {
  if (horas === null) return "—";
  if (horas < 1) return `${Math.max(1, Math.round(horas * 60))} min`;
  if (horas < 48) return `${Math.round(horas)} h`;
  return `${(horas / 24).toFixed(1).replace(".", ",")} dias`;
}

export default async function AvaliacoesPage({ searchParams }: Props) {
  await connection();
  await exigirUsuario();
  const s = (await searchParams).s;
  const status: StatusModeracao = (STATUS_MODERACAO as readonly string[]).includes(s ?? "") ? (s as StatusModeracao) : "pendente";
  const [fila, r] = await Promise.all([filaModeracao(status), resumoModeracao()]);
  return (
    <>
      <Cabecalho
        titulo="Avaliações e perguntas"
        kpis={[
          { icon: "star", rotulo: "Nota média da loja", valor: r.media === null ? "—" : `${notaTexto(r.media)} (${numero(r.publicadas)})` },
          { icon: "doc", rotulo: "Aguardando moderação", valor: numero(r.pendentes) },
          { icon: "clock", rotulo: "Tempo de resposta (30d)", valor: tempo(r.horasResposta) },
        ]}
      />
      <Moderacao fila={fila} status={status} porProduto={r.porProduto} />
    </>
  );
}
