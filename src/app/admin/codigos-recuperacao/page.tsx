import type { Metadata } from "next";
import { exigirUsuario } from "@/modules/auth";
import { destinoSeguro } from "@/modules/auth/http";
import { TelaAcesso } from "@/ui/painel/tela-acesso";
import { GerarCodigos } from "./gerar";

export const metadata: Metadata = { title: "Códigos de recuperação · Painel ShopBike", robots: { index: false } };

type Props = { searchParams: Promise<{ primeira?: string; proximo?: string }> };

/** Códigos para entrar sem o celular. Gerados na hora e mostrados uma única vez. */
export default async function CodigosPage({ searchParams }: Props) {
  await exigirUsuario({ permitirTrocaPendente: true });
  const { primeira, proximo } = await searchParams;
  return (
    <TelaAcesso
      titulo="Códigos de recuperação"
      largura="max-w-lg"
      aviso={primeira ? "Autenticador ativado." : null}
      sub="Se você perder o celular, cada um destes códigos substitui o código do app uma vez. Guarde num lugar seguro, fora do computador (impresso ou no gerenciador de senhas)."
    >
      <GerarCodigos continuar={primeira ? destinoSeguro(proximo) : "/admin/conta"} automatico={Boolean(primeira)} />
    </TelaAcesso>
  );
}
