import type { Metadata } from "next";
import { connection } from "next/server";
import { alvosDeCupom, listarCupons } from "@/modules/pedidos/cupons";
import { numero } from "@/lib/format";
import { Cabecalho } from "@/ui/painel/ui";
import { Cupons } from "./cupons";

export const metadata: Metadata = { title: "Cupons" };

export default async function CuponsPage() {
  await connection();
  const [cupons, alvos] = await Promise.all([listarCupons(), alvosDeCupom()]);
  return (
    <>
      <Cabecalho
        titulo="Cupons"
        kpis={[
          { icon: "tag", rotulo: "Ativos", valor: numero(cupons.filter((c) => c.ativo).length) },
          { icon: "check", rotulo: "Usos (pedidos não cancelados)", valor: numero(cupons.reduce((s, c) => s + c.usos, 0)) },
          { icon: "clock", rotulo: "Pausados", valor: numero(cupons.filter((c) => !c.ativo).length) },
        ]}
      />
      <Cupons cupons={cupons} alvos={alvos} />
    </>
  );
}
