import type { Metadata } from "next";
import { connection } from "next/server";
import { exigirUsuario, pode } from "@/modules/auth";
import { quadroExpedicao, resumoQuadro } from "@/modules/expedicao/repositorio";
import { Cabecalho } from "@/ui/painel/ui";
import { QuadroExpedicao } from "./quadro";

export const metadata: Metadata = { title: "Expedição" };

/*
 * Expedição (Passo 22): quadro lendo os pedidos do banco. Pago → separação → nota fiscal → etiqueta
 * → despacho (código de rastreio digitado) → entregue. Sem a API dos Correios por enquanto.
 */
export default async function ExpedicaoPage() {
  await connection();
  const u = await exigirUsuario();
  const cards = await quadroExpedicao();
  const r = await resumoQuadro(cards);
  return (
    <>
      <Cabecalho
        titulo="Expedição"
        kpis={[
          { icon: "box", rotulo: "Para separar", valor: `${r.separar}` },
          { icon: "doc", rotulo: "Aguardando NF", valor: `${r.aguardandoNf}` },
          { icon: "truck", rotulo: "Enviados hoje", valor: `${r.enviadosHoje}` },
        ]}
      />
      <QuadroExpedicao cards={cards} podeLiberar={pode(u.permissoes, "antifraude.fila")} />
    </>
  );
}
