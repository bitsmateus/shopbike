import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { pedidoParaTroca } from "@/modules/trocas/repositorio";
import { AreaCliente, exigirCliente } from "../../area";
import { FormTroca } from "./form";

export const metadata: Metadata = { title: "Trocar ou devolver", robots: { index: false } };

export default async function NovaTrocaPage({ searchParams }: { searchParams: Promise<{ pedido?: string }> }) {
  await connection();
  const { pedido } = await searchParams;
  const numero = Number(pedido);
  const c = await exigirCliente(`/conta/trocas/nova?pedido=${Number.isInteger(numero) ? numero : ""}`);
  const p = Number.isInteger(numero) && numero > 0 ? await pedidoParaTroca(c.id, numero) : null;
  return (
    <AreaCliente c={c} atual="/conta/trocas" titulo="Trocar ou devolver">
      {!p ? (
        <p className="rounded-3xl p-8 text-center text-sm text-muted ring-1 ring-line">
          Pedido não encontrado.{" "}
          <Link href="/conta" className="font-semibold text-ink underline">
            Ver meus pedidos
          </Link>
        </p>
      ) : !p.pode ? (
        <p className="rounded-3xl p-8 text-center text-sm text-muted ring-1 ring-line">Este pedido não aceita troca pela loja on-line (ainda não saiu ou já passou do prazo). Fale com a gente pelo WhatsApp.</p>
      ) : p.itens.every((i) => i.disponivel === 0) ? (
        <p className="rounded-3xl p-8 text-center text-sm text-muted ring-1 ring-line">
          Todas as peças deste pedido já estão em uma troca.{" "}
          <Link href="/conta/trocas" className="font-semibold text-ink underline">
            Acompanhar
          </Link>
        </p>
      ) : (
        <FormTroca numero={p.numero} itens={p.itens} motivos={p.motivos} />
      )}
    </AreaCliente>
  );
}
