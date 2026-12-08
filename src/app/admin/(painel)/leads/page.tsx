import type { Metadata } from "next";
import { connection } from "next/server";
import { exigirUsuario, pode } from "@/modules/auth";
import { listarLeads, obterPopup, resumoLeads } from "@/modules/leads/repositorio";
import { numero } from "@/lib/format";
import { Cabecalho } from "@/ui/painel/ui";
import { CardAvisos, CardPopup, ListaLeads } from "./lista-leads";

export const metadata: Metadata = { title: "Leads" };

type Props = { searchParams: Promise<{ q?: string; origem?: string; p?: string }> };

export default async function LeadsPage({ searchParams }: Props) {
  await connection();
  const u = await exigirUsuario();
  const sp = await searchParams;
  const filtro = { q: sp.q?.slice(0, 80) ?? "", origem: sp.origem ?? "", pagina: Math.max(1, Number(sp.p) || 1) };
  const [lista, r, popup] = await Promise.all([listarLeads(filtro), resumoLeads(), obterPopup()]);
  return (
    <>
      <Cabecalho
        titulo="Leads"
        kpis={[
          { icon: "users", rotulo: "Novos (7 dias)", valor: numero(r.novos) },
          { icon: "send", rotulo: "Aguardando o CRM NX", valor: numero(r.pendentes) },
          { icon: "chart", rotulo: "Viraram venda (30d)", valor: r.base30 ? `${Math.round((r.venda30 / r.base30) * 100)}%` : "—" },
        ]}
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <ListaLeads lista={lista} filtro={filtro} total={r.total} />
        <div className="grid content-start gap-4">
          <CardPopup inicial={popup} podeEditar={pode(u.permissoes, "marketing")} leadsPopup7d={r.popup} />
          <CardAvisos avisos={r.avisos} />
        </div>
      </div>
    </>
  );
}
