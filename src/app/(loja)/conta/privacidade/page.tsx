import type { Metadata } from "next";
import { connection } from "next/server";
import { exclusaoPendente } from "@/modules/clientes/repositorio";
import { AreaCliente, exigirCliente } from "../area";
import { PedirExclusao } from "./excluir";

export const metadata: Metadata = { title: "Privacidade", robots: { index: false } };

export default async function PrivacidadePage() {
  await connection();
  const c = await exigirCliente("/conta/privacidade");
  const pendente = await exclusaoPendente(c.id);
  return (
    <AreaCliente c={c} atual="/conta/privacidade" titulo="Privacidade e seus dados">
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="rounded-3xl p-5 ring-1 ring-line">
          <h2 className="font-bold">Baixar meus dados</h2>
          <p className="mt-1 text-sm text-muted">Um arquivo com o seu cadastro, endereços, consentimentos, pedidos e favoritos.</p>
          <a href="/conta/meus-dados" download className="mt-4 inline-flex h-11 items-center rounded-full bg-ink px-5 font-semibold text-white hover:opacity-90">
            Baixar arquivo
          </a>
        </div>
        <div className="rounded-3xl p-5 ring-1 ring-line">
          <h2 className="font-bold">Excluir minha conta</h2>
          <p className="mt-1 text-sm text-muted">
            A equipe apaga o seu cadastro, endereços e favoritos e avisa por e-mail. Os dados dos pedidos e das notas fiscais ficam guardados pelo prazo que a lei exige, sem uso para ofertas.
          </p>
          <PedirExclusao pendenteDesde={pendente?.toISOString() ?? null} />
        </div>
      </div>
    </AreaCliente>
  );
}
