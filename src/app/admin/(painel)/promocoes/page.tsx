import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import { exigirUsuario, pode } from "@/modules/auth";
import { listarPromocoes, vendasDasPromocoes } from "@/modules/precos/repositorio";
import { cn, reais, reaisCurto } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { Cabecalho, Card, Chip, Vazio } from "@/ui/painel/ui";

export const metadata: Metadata = { title: "Promoções" };

const ROTULO: Record<string, string> = { ativa: "Ativa", agendada: "Agendada", encerrada: "Encerrada", cancelada: "Cancelada" };
const dia = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "2-digit" });

/*
 * Promoções no banco (Passo 10): criadas e encerradas em Catálogo › Preços (permissão "catalogo").
 * Aqui, para o marketing, a visão das campanhas e quanto venderam durante o período.
 */
export default async function PromocoesPage() {
  await connection();
  const u = await exigirUsuario();
  const todas = await listarPromocoes();
  // as encerradas há muito tempo não interessam aqui; a lista completa fica em Preços
  const promocoes = todas.filter((p) => p.status !== "cancelada").slice(0, 40);
  const vendas = await vendasDasPromocoes(promocoes.map((p) => p.id));
  const editar = pode(u.permissoes, "catalogo");
  const ativas = promocoes.filter((p) => p.status === "ativa");
  return (
    <>
      <Cabecalho
        titulo="Promoções"
        kpis={[
          { icon: "tag", rotulo: "Ativas", valor: `${ativas.length}` },
          { icon: "clock", rotulo: "Agendadas", valor: `${promocoes.filter((p) => p.status === "agendada").length}` },
          { icon: "chart", rotulo: "Vendas nas ativas", valor: reaisCurto(ativas.reduce((s, p) => s + (vendas.get(p.id) ?? 0), 0)) },
        ]}
        acoes={
          editar ? (
            <Link href="/admin/precos?aba=massa" className="inline-flex h-11 items-center gap-1.5 rounded-full bg-ink px-5 text-sm font-semibold text-white">
              <Icon name="plus" className="size-4" /> Nova promoção
            </Link>
          ) : undefined
        }
      />
      {promocoes.length === 0 && (
        <Card>
          <Vazio icone="tag" titulo="Nenhuma promoção criada" texto={editar ? "Crie a primeira em “Nova promoção”: produtos, desconto e período." : "As promoções são criadas por quem cuida do catálogo, em Preços."} />
        </Card>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {promocoes.map((p) => (
          <Card key={p.id} tom={p.status === "ativa" ? "red" : undefined} className={cn(p.status === "encerrada" && "opacity-70")}>
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h2 className="truncate text-base font-bold">{p.nome}</h2>
                  <Chip tom={p.status === "ativa" ? "red" : p.status === "agendada" ? "info" : "apagado"}>{ROTULO[p.status] ?? p.status}</Chip>
                </div>
                <p className="text-sm text-muted">
                  {dia(p.inicio)} a {dia(p.canceladaEm && p.canceladaEm < p.fim ? p.canceladaEm : p.fim)}
                  {p.filtro && ` · ${p.filtro}`}
                </p>
              </div>
              {editar && (
                <Link href="/admin/precos?aba=promocoes" className="grid size-9 place-items-center rounded-full bg-snow ring-1 ring-black/5" aria-label={`Ver ${p.nome} em Preços`}>
                  <Icon name="gear" className="size-4" />
                </Link>
              )}
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
              {[
                ["Produtos", String(p.produtos)],
                ["Desconto", p.tipo === "percentual" ? `${p.valor}%` : reais(p.valor)],
                ["Vendas no período", vendas.get(p.id) ? reaisCurto(vendas.get(p.id)!) : "—"],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="font-bold tabular">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
        ))}
      </div>
      <Card titulo="Como funciona" className="mt-4">
        <ol className="grid gap-3 text-sm sm:grid-cols-4">
          {["Escolha produtos por marca, categoria, tag ou um a um", "Defina desconto e período (preço de/por)", "A vitrine “Em promoção” e o “de/por” entram sozinhos", "Ao fim do período, o preço volta sozinho"].map((t, i) => (
            <li key={t} className="tile flex gap-2 p-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-xs font-bold text-white">{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
      </Card>
    </>
  );
}
