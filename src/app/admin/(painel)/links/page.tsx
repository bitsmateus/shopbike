import type { Metadata } from "next";
import { links } from "@/mock/operacao";
import { reaisCurto } from "@/lib/format";
import { Cabecalho } from "@/ui/painel/ui";
import { Links } from "./links";

export const metadata: Metadata = { title: "Links de pagamento" };

// TODO(passo 25): ler os links de pagamento do banco.
export default function LinksPage() {
  const pagos = links.filter((l) => l.status === "pago");
  // Indicador (não configuração): links pagos ÷ links enviados.
  const conversao = links.length ? `${Math.round((pagos.length / links.length) * 100)}%` : "—";
  return (
    <>
      <Cabecalho
        titulo="Links de pagamento"
        kpis={[
          { icon: "link", rotulo: "Ativos", valor: `${links.filter((l) => l.status === "ativo" || l.status === "em_uso").length}` },
          { icon: "check", rotulo: "Pagos no mês", valor: reaisCurto(pagos.reduce((s, l) => s + l.total, 0)) },
          { icon: "chart", rotulo: "Conversão (30 dias)", valor: conversao },
        ]}
      />
      <Links />
    </>
  );
}
