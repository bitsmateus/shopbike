import type { Metadata } from "next";
import { connection } from "next/server";
import { exigirUsuario } from "@/modules/auth";
import { obterConfig } from "@/modules/precos/repositorio";
import { limiteDescontoDe, limiteParcelasLoja, listarLinks, resumoLinks } from "@/modules/links/repositorio";
import { reaisCurto } from "@/lib/format";
import { Cabecalho } from "@/ui/painel/ui";
import { Links } from "./links";

export const metadata: Metadata = { title: "Links de pagamento" };

type Props = { searchParams: Promise<{ f?: string }> };

export default async function LinksPage({ searchParams }: Props) {
  await connection();
  const u = await exigirUsuario();
  const filtro = (await searchParams).f === "todos" ? "todos" : "ativos";
  const [lista, resumo, limiteDesconto, limiteParcelas, cfg] = await Promise.all([listarLinks(u, filtro), resumoLinks(u), limiteDescontoDe(u.perfil), limiteParcelasLoja(), obterConfig()]);
  return (
    <>
      <Cabecalho
        titulo="Links de pagamento"
        kpis={[
          { icon: "link", rotulo: "Ativos", valor: `${resumo.ativos}` },
          { icon: "check", rotulo: "Pagos no mês", valor: reaisCurto(resumo.pagosMesCentavos) },
          { icon: "chart", rotulo: "Conversão (30 dias)", valor: resumo.conversao === null ? "—" : `${resumo.conversao}%` },
        ]}
      />
      <Links
        lista={lista}
        filtro={filtro}
        limiteDesconto={limiteDesconto}
        limiteParcelas={limiteParcelas}
        descontoPixLoja={cfg.descontoPix}
        parcelaMinima={cfg.parcelaMinimaCentavos}
        vendedorNome={u.nome}
        base={(process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "")}
      />
    </>
  );
}
