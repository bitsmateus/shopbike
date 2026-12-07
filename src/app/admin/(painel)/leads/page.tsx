import type { Metadata } from "next";
import { leads } from "@/mock/painel";
import { numero } from "@/lib/format";
import { Cabecalho } from "@/ui/painel/ui";
import { CardPopup, ListaLeads } from "./lista-leads";

export const metadata: Metadata = { title: "Leads" };

// TODO(Passo 25, docs/ROTEIRO.md): contagens por período e conversão em venda vêm do banco.
export default function LeadsPage() {
  const enviados = leads.filter((l) => l.crm === "Enviado").length;
  return (
    <>
      <Cabecalho
        titulo="Leads"
        kpis={[
          { icon: "users", rotulo: "Novos (7 dias)", valor: numero(leads.length) },
          { icon: "send", rotulo: "Enviados ao CRM NX", valor: leads.length ? `${Math.round((enviados / leads.length) * 100)}%` : "—" },
          { icon: "chart", rotulo: "Viraram venda (30d)", valor: "—" },
        ]}
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <ListaLeads />
        <CardPopup />
      </div>
    </>
  );
}
