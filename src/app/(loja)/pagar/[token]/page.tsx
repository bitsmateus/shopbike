import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { links } from "@/mock/operacao";
import { PagarLink } from "./pagar-link";

export const metadata: Metadata = { title: "Pagamento do seu pedido", robots: { index: false, follow: false } };

// TODO(passo 25): buscar o link de pagamento no banco pelo token.
export default async function PagarPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = links.find((l) => l.token === token);
  if (!link) notFound();
  return <PagarLink link={link} />;
}
