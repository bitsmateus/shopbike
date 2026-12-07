import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { documentoPorToken } from "@/modules/antifraude/repositorio";
import { FOTOS_DOCUMENTO, type FotoDocumento } from "@/modules/antifraude/decisao";
import { Icon } from "@/ui/icons";
import { EnvioDocumento } from "./envio";

export const metadata: Metadata = { title: "Confirmar identidade", robots: { index: false, follow: false } };

type Props = { params: Promise<{ token: string }> };

/** Tela do link de documento (Passo 21): foto do documento e selfie, uma de cada vez. */
export default async function DocumentoPage({ params }: Props) {
  await connection();
  const { token } = await params;
  const d = await documentoPorToken(token);
  if (!d) notFound();
  const recebidos = d.recebidos.filter((f): f is FotoDocumento => (FOTOS_DOCUMENTO as readonly string[]).includes(f));
  const tudo = FOTOS_DOCUMENTO.every((f) => recebidos.includes(f));
  return (
    <div className="container-loja max-w-xl pt-10 pb-16">
      <div className="text-center">
        <div className="mx-auto grid size-16 place-items-center rounded-full bg-snow">
          <Icon name="shield" className="size-8" />
        </div>
        <h1 className="mt-5 text-3xl font-bold tracking-tight">Confirme que é você</h1>
        <p className="mt-2 text-muted">
          Pedido <strong className="text-ink">#{d.numero}</strong>
          {d.primeiroNome && ` · ${d.primeiroNome}`}
        </p>
      </div>
      {!d.ativo.ok ? (
        <p className="mt-8 rounded-[28px] bg-snow p-6 text-center text-sm text-muted" role="status">
          {d.status === "aprovado" ? "Documento conferido. Obrigado!" : d.ativo.motivo}
        </p>
      ) : (
        <>
          <p className="mt-8 text-sm text-ink-2">
            Para liberar o pedido com segurança, precisamos de duas fotos: o <strong>documento com foto</strong> (RG ou CNH, aberto, com os dados legíveis) e uma <strong>selfie segurando o mesmo documento</strong> perto do rosto.
          </p>
          <EnvioDocumento token={token} recebidos={recebidos} />
          {tudo && (
            <p className="mt-6 rounded-[28px] bg-ok-50 p-5 text-center text-sm font-semibold text-ok" role="status">
              Recebemos as duas fotos. Vamos conferir e avisamos assim que o pedido seguir.
            </p>
          )}
          <p className="mt-6 text-xs text-muted">
            As fotos ficam guardadas com acesso restrito à equipe de segurança da ShopBike e são apagadas depois da conferência. Usamos só para confirmar esta compra.
          </p>
        </>
      )}
    </div>
  );
}
