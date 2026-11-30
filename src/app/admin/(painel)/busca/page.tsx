import Link from "next/link";
import type { Metadata } from "next";
import { Icon } from "@/ui/icons";
import { Cabecalho } from "@/ui/painel/ui";
import { PainelBusca } from "./busca";

export const metadata: Metadata = { title: "Busca da loja" };

export default function BuscaPage() {
  return (
    <>
      <Cabecalho
        titulo="Busca da loja"
        kpis={[
          { icon: "search", rotulo: "Buscas (30d)", valor: "18.420" },
          { icon: "alert", rotulo: "Sem resultado", valor: "6,4%" },
          { icon: "cart", rotulo: "Busca → venda", valor: "8,1%" },
        ]}
        acoes={
          <Link href="/admin/relatorios/pesquisas" className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-black/10 hover:bg-snow">
            <Icon name="chart" className="size-4" /> Log de pesquisas
          </Link>
        }
      />
      <PainelBusca />
    </>
  );
}
