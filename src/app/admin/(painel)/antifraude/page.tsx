import type { Metadata } from "next";
import { connection } from "next/server";
import { exigirUsuario, pode } from "@/modules/auth";
import { carregarRegras, listarBloqueios, listarChargebacks, listarFila, relatorioAntifraude, resumoAntifraude } from "@/modules/antifraude/repositorio";
import { numero, reaisCurto } from "@/lib/format";
import { Cabecalho } from "@/ui/painel/ui";
import { Antifraude } from "./antifraude";

export const metadata: Metadata = { title: "Antifraude" };

/*
 * Antifraude da loja nova: nota no checkout, regras, lista de bloqueio e vínculos (Passo 20);
 * decisões na fila, documento com selfie, chargebacks e relatório (Passo 21).
 */
export default async function AntifraudePage({ searchParams }: { searchParams: Promise<{ pedido?: string }> }) {
  await connection();
  const u = await exigirUsuario();
  const { pedido } = await searchParams;
  const [fila, { regras, config }, bloqueios, resumo, chargebacks, relatorio] = await Promise.all([listarFila(), carregarRegras(), listarBloqueios(), resumoAntifraude(), listarChargebacks(), relatorioAntifraude()]);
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
      <Antifraude fila={fila} regras={regras} config={config} bloqueios={bloqueios} chargebacks={chargebacks} relatorio={relatorio} podeRegras={pode(u.permissoes, "antifraude.regras")} inicial={pedido && /^\d+$/.test(pedido) ? pedido : undefined} />
    </>
  );
}
