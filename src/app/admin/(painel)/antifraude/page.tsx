import type { Metadata } from "next";
import { connection } from "next/server";
import { exigirUsuario, pode } from "@/modules/auth";
import { carregarRegras, listarBloqueios, listarFila, resumoAntifraude } from "@/modules/antifraude/repositorio";
import { numero, reaisCurto } from "@/lib/format";
import { Cabecalho } from "@/ui/painel/ui";
import { Antifraude } from "./antifraude";

export const metadata: Metadata = { title: "Antifraude" };

/*
 * Antifraude da loja nova (Passo 20): nota no checkout, regras, lista de bloqueio e vínculos.
 * Fila com decisões, chargebacks e relatório reais no Passo 21.
 */
export default async function AntifraudePage({ searchParams }: { searchParams: Promise<{ pedido?: string }> }) {
  await connection();
  const u = await exigirUsuario();
  const { pedido } = await searchParams;
  const [fila, { regras, config }, bloqueios, resumo] = await Promise.all([listarFila(), carregarRegras(), listarBloqueios(), resumoAntifraude()]);
  return (
    <>
      <Cabecalho
        titulo="Antifraude"
        kpis={[
          { icon: "shield", rotulo: "Em revisão", valor: numero(resumo.emAnalise) },
          { icon: "ban", rotulo: "Barrados (30d)", valor: numero(resumo.bloqueados) },
          { icon: "check", rotulo: "Valor barrado (30d)", valor: reaisCurto(resumo.valorBarrado) },
        ]}
      />
      <Antifraude fila={fila} regras={regras} config={config} bloqueios={bloqueios} podeRegras={pode(u.permissoes, "antifraude.regras")} inicial={pedido && /^\d+$/.test(pedido) ? pedido : undefined} />
    </>
  );
}
