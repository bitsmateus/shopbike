import type { Metadata } from "next";
import { connection } from "next/server";
import { AreaPrevia } from "@/ui/painel/fase";
import { Cabecalho } from "@/ui/painel/ui";
import { AgendaOficina, LembretesRevisao, ServicosPrecos } from "./agenda";
import { agenda, lembretes, semanaDe } from "./dados";

export const metadata: Metadata = { title: "Oficina e pós-venda" };

export default async function OficinaPage() {
  // a semana e a hora "agora" dependem do relógio: renderiza a cada acesso
  await connection();
  const semana = semanaDe(new Date());
  const naSemana = agenda.filter((a) => semana.dias.some((d) => d.rotulo === a.dia)).length;
  // TODO(roteiro): contar só os lembretes do mês quando vierem do banco (Passo 24, docs/ROTEIRO.md)
  const enviados = lembretes.length;
  const agendaram = lembretes.filter((l) => l.status === "Agendou").length;

  return (
    <>
      <Cabecalho
        titulo="Oficina e pós-venda"
        kpis={[
          { icon: "wrench", rotulo: "Agendados na semana", valor: `${naSemana}` },
          { icon: "whatsapp", rotulo: "Lembretes enviados (mês)", valor: `${enviados}` },
          { icon: "check", rotulo: "Viraram agendamento", valor: enviados ? `${Math.round((agendaram / enviados) * 100)}%` : "—" },
        ]}
      />
      <AreaPrevia>
        <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
          <AgendaOficina semana={semana} />
          <div className="space-y-4">
            <LembretesRevisao />
            <ServicosPrecos />
          </div>
        </div>
      </AreaPrevia>
    </>
  );
}
