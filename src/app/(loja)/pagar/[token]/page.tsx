import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { linkPorToken } from "@/modules/links/repositorio";
import { PagarLink } from "./pagar-link";

export const metadata: Metadata = { title: "Pagamento do seu pedido", robots: { index: false, follow: false } };

/** Link de pagamento do vendedor (Passo 25): o cliente confere, preenche os dados e o pedido nasce daqui. */
export default async function PagarPage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  const link = await linkPorToken(token);
  if (!link) notFound();
  return <PagarLink link={link} />;
}
