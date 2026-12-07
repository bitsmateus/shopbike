import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import { listarFixados, listarSinonimos, resumoBusca } from "@/modules/busca/repositorio";
import { numero, pct } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { Cabecalho } from "@/ui/painel/ui";
import { PainelBusca } from "./busca";

export const metadata: Metadata = { title: "Busca da loja" };

export default async function BuscaPage() {
  await connection();
  const [resumo, sinonimos, fixados] = await Promise.all([resumoBusca(), listarSinonimos(), listarFixados()]);
  const vazias = resumo.buscas30d ? (100 * resumo.semResultado30d) / resumo.buscas30d : 0;
  return (
    <>
      <Cabecalho
        titulo="Busca da loja"
        kpis={[
          { icon: "search", rotulo: "Buscas (30d)", valor: numero(resumo.buscas30d) },
          { icon: "alert", rotulo: "Sem resultado (30d)", valor: resumo.buscas30d ? pct(vazias) : "—" },
          { icon: "box", rotulo: "No índice", valor: resumo.indice.ok ? `${numero(resumo.indice.documentos ?? 0)} produtos` : "fora do ar" },
        ]}
        acoes={
          <Link href="/busca?q=bike" target="_blank" className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-black/10 hover:bg-snow">
            <Icon name="eye" className="size-4" /> Testar na loja
          </Link>
        }
      />
      <PainelBusca resumo={resumo} sinonimos={sinonimos} fixados={fixados} />
    </>
  );
}
