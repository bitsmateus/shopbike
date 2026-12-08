import type { Metadata } from "next";
import { connection } from "next/server";
import { exigirUsuario, pode } from "@/modules/auth";
import { listarMotivos, listarTrocas, resumoTrocas, type FiltroTrocas } from "@/modules/trocas/repositorio";
import { pct } from "@/lib/format";
import { Cabecalho } from "@/ui/painel/ui";
import { Trocas } from "./trocas";

export const metadata: Metadata = { title: "Trocas e devoluções" };

type Props = { searchParams: Promise<{ f?: string; t?: string }> };
const FILTROS: FiltroTrocas[] = ["abertas", "todas", "concluidas"];

export default async function TrocasPage({ searchParams }: Props) {
  await connection();
  const u = await exigirUsuario();
  const sp = await searchParams;
  const filtro = FILTROS.includes(sp.f as FiltroTrocas) ? (sp.f as FiltroTrocas) : "abertas";
  const [lista, resumo, motivos] = await Promise.all([listarTrocas(filtro), resumoTrocas(), listarMotivos()]);
  const tempo = resumo.tempoMedioDias;
  return (
    <>
      <Cabecalho
        titulo="Trocas e devoluções"
        kpis={[
          { icon: "sync", rotulo: "Abertas", valor: `${resumo.abertas}` },
          { icon: "clock", rotulo: "Tempo médio (90 dias)", valor: tempo === null ? "—" : `${tempo < 1 ? "menos de 1" : Math.round(tempo)} ${Math.round(tempo) === 1 || tempo < 1 ? "dia" : "dias"}` },
          { icon: "chart", rotulo: "Taxa de troca (30 dias)", valor: resumo.taxa30d === null ? "—" : pct(resumo.taxa30d * 100) },
        ]}
      />
      <Trocas
        lista={lista}
        filtro={filtro}
        resumo={{ motivos: resumo.motivos, produtos: resumo.produtos }}
        motivos={motivos.map((m) => ({ id: m.id, nome: m.nome, ativo: m.ativo }))}
        podeEstornar={pode(u.permissoes, "pagamentos.estornar")}
        abrir={sp.t && /^[0-9a-f-]{36}$/.test(sp.t) ? sp.t : undefined}
      />
    </>
  );
}
