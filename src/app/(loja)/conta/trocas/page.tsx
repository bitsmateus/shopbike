import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { reais } from "@/lib/format";
import { minhasTrocas } from "@/modules/trocas/repositorio";
import { numeroTroca, ROTULO_RESOLUCAO, ROTULO_STATUS_TROCA, ROTULO_TIPO, type StatusTroca } from "@/modules/trocas/regras";
import { AreaCliente, exigirCliente } from "../area";

export const metadata: Metadata = { title: "Trocas e devoluções", robots: { index: false } };

const TOM: Record<StatusTroca, string> = {
  solicitada: "bg-warn-50 text-warn",
  aprovada: "bg-info-50 text-info",
  recebida: "bg-info-50 text-info",
  concluida: "bg-ok-50 text-ok",
  recusada: "bg-snow text-muted",
};
const PROXIMO: Record<StatusTroca, string> = {
  solicitada: "A equipe confere e responde em até 2 dias úteis. Não mande a peça antes da aprovação.",
  aprovada: "Mande a peça pelos Correios com o código abaixo (não paga o envio) ou entregue na loja em Tubarão.",
  recebida: "Recebemos a peça. A equipe confere e conclui.",
  concluida: "",
  recusada: "",
};
const data = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export default async function TrocasPage() {
  await connection();
  const c = await exigirCliente("/conta/trocas");
  const trocas = await minhasTrocas(c.id);
  return (
    <AreaCliente c={c} atual="/conta/trocas" titulo="Trocas e devoluções">
      <p className="mb-4 text-sm text-muted">
        Para pedir, vá em{" "}
        <Link href="/conta" className="font-semibold text-ink underline">
          Meus pedidos
        </Link>{" "}
        e use &ldquo;Trocar ou devolver&rdquo; no pedido entregue.
      </p>
      {trocas.length === 0 ? (
        <p className="rounded-3xl p-8 text-center text-sm text-muted ring-1 ring-line">Nenhuma troca por aqui.</p>
      ) : (
        <ul className="space-y-3">
          {trocas.map((t) => (
            <li key={t.id} className="rounded-3xl p-5 ring-1 ring-line">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {ROTULO_TIPO[t.tipo]} {numeroTroca(t.numero)}
                  </p>
                  <p className="truncate text-sm text-muted">
                    Pedido #{t.pedidoNumero} · {data(t.criadoEm)} · {t.itens} · {t.motivo}
                  </p>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${TOM[t.status]}`}>{ROTULO_STATUS_TROCA[t.status]}</span>
              </div>
              {PROXIMO[t.status] && <p className="mt-3 text-sm text-ink-2">{PROXIMO[t.status]}</p>}
              {t.status === "aprovada" && t.reversa && (
                <p className="mt-2 text-sm">
                  Código de postagem: <strong className="font-mono">{t.reversa}</strong>
                </p>
              )}
              {t.status === "recusada" && t.recusa && <p className="mt-3 text-sm text-ink-2">Motivo: {t.recusa}</p>}
              {t.status === "concluida" && t.resolucao && (
                <p className="mt-3 text-sm text-ink-2">
                  {ROTULO_RESOLUCAO[t.resolucao]}
                  {t.creditoCentavos ? ` de ${reais(t.creditoCentavos)}` : ""}
                  {t.cupom && (
                    <>
                      : use o código <strong className="font-mono">{t.cupom}</strong> no carrinho
                    </>
                  )}
                  .
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </AreaCliente>
  );
}
