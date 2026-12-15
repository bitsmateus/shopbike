import { connection } from "next/server";
import { obterDadosLoja } from "@/modules/loja/dados-repositorio";

/* Aviso do topo do checkout (Configurações › Loja). O checkout em si é a página (cliente). */
export default async function CheckoutLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const { avisoCheckout } = await obterDadosLoja().catch(() => ({ avisoCheckout: "" }));
  return (
    <>
      {avisoCheckout && (
        <div className="container-loja pt-6">
          <p role="note" className="rounded-2xl bg-snow px-4 py-3 text-sm font-medium text-ink-2">
            {avisoCheckout}
          </p>
        </div>
      )}
      {children}
    </>
  );
}
