import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { reais } from "@/lib/format";
import { meusPedidos } from "@/modules/clientes/repositorio";
import { clienteLogado } from "@/modules/clientes/sessao";
import { ROTULO_STATUS, type StatusPedido } from "@/modules/pedidos/regras";
import { pedidosTrocaveis } from "@/modules/trocas/repositorio";
import { AreaCliente } from "./area";
import { EntrarCliente } from "./entrar";

export const metadata: Metadata = { title: "Minha conta", robots: { index: false } };

const TOM: Partial<Record<StatusPedido, string>> = {
  aguardando_pagamento: "bg-warn-50 text-warn",
  em_analise: "bg-warn-50 text-warn",
  entregue: "bg-ok-50 text-ok",
  cancelado: "bg-snow text-muted",
  bloqueado: "bg-snow text-muted",
};
const data = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/** Só volta para dentro da loja (nunca para outro site). */
function destino(v: string | undefined) {
  return v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/admin") ? v : "/conta";
}

export default async function ContaPage({ searchParams }: { searchParams: Promise<{ voltar?: string }> }) {
  await connection();
  const c = await clienteLogado();
  if (!c) {
    const { voltar } = await searchParams;
    return (
      <div className="container-loja grid gap-8 pt-8 lg:grid-cols-[440px_1fr]">
        <EntrarCliente voltar={destino(voltar)} />
        <section className="hidden rounded-[28px] bg-snow p-8 lg:block">
          <h2 className="text-xl font-bold">Na sua conta você</h2>
          <ul className="mt-4 space-y-2 text-sm text-ink-2">
            <li>acompanha seus pedidos e a entrega;</li>
            <li>pede troca ou devolução;</li>
            <li>guarda endereços para comprar mais rápido;</li>
            <li>salva os produtos favoritos;</li>
            <li>baixa ou pede a exclusão dos seus dados quando quiser.</li>
          </ul>
        </section>
      </div>
    );
  }
  const { pedidos, outros } = await meusPedidos(c.id);
  const trocaveis = await pedidosTrocaveis(
    c.id,
    pedidos.map((p) => p.numero),
  );
  return (
    <AreaCliente c={c} atual="/conta" titulo="Meus pedidos">
      {pedidos.length === 0 ? (
        <p className="rounded-3xl p-8 text-center text-sm text-muted ring-1 ring-line">
          Nenhum pedido por aqui ainda.{" "}
          <Link href="/" className="font-semibold text-ink underline">
            Ver a loja
          </Link>
        </p>
      ) : (
        <ul className="space-y-3">
          {pedidos.map((p) => (
            <li key={p.numero} className="flex flex-wrap items-center gap-4 rounded-3xl p-5 ring-1 ring-line">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">Pedido #{p.numero}</p>
                <p className="truncate text-sm text-muted">
                  {data(p.criadoEm)} · {reais(p.totalCentavos)} · {p.itens} {p.itens === 1 ? "item" : "itens"}
                  {p.primeiroItem ? ` · ${p.primeiroItem}` : ""}
                </p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${TOM[p.status] ?? "bg-info-50 text-info"}`}>{ROTULO_STATUS[p.status]}</span>
              {trocaveis.has(p.numero) && (
                <Link href={`/conta/trocas/nova?pedido=${p.numero}`} className="rounded-full px-4 py-2 text-sm font-semibold text-muted hover:text-ink">
                  Trocar ou devolver
                </Link>
              )}
              <Link href={`/pedido/${p.token}`} className="rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-line-2 hover:ring-ink">
                Acompanhar
              </Link>
            </li>
          ))}
        </ul>
      )}
      {outros > 0 && (
        <p className="mt-4 rounded-2xl bg-snow p-4 text-sm text-muted">
          {outros === 1 ? "Há 1 pedido" : `Há ${outros} pedidos`} com o seu CPF/CNPJ feitos com outro e-mail. Por segurança, ele{outros === 1 ? "" : "s"} só aparece{outros === 1 ? "" : "m"} aqui depois que você confirmar aquele e-mail: saia e entre com o código mandado para ele.
        </p>
      )}
    </AreaCliente>
  );
}
