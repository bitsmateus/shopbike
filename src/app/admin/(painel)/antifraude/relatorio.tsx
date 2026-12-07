/*
 * Relatório do antifraude (Passo 21): aprovação, revisões, tempo de revisão, o que foi barrado e o
 * que escapou (chargeback/fraude), e as regras por trás de cada um. Calculado no servidor.
 */
import Link from "next/link";
import { reais } from "@/lib/format";
import { ROTULO_ACAO_FEITA } from "@/modules/antifraude/decisao";
import type { RelatorioAntifraude } from "@/modules/antifraude/repositorio";
import { Card } from "@/ui/painel/ui";

const dataHora = (d: Date | string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function tempo(min: number | null) {
  if (min === null) return "—";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} h ${min % 60 ? `${min % 60} min` : ""}`.trim() : `${Math.round(h / 24)} dias`;
}

function Num({ k, v, dica }: { k: string; v: string; dica?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="text-lg font-bold tabular">{v}</dd>
      {dica && <dd className="text-xs text-muted">{dica}</dd>}
    </div>
  );
}

function TabelaRegras({ regras, vazio }: { regras: RelatorioAntifraude["regrasBarrados"]; vazio: string }) {
  if (!regras.length) return <p className="text-sm text-muted">{vazio}</p>;
  const max = Math.max(1, ...regras.map((r) => r.pedidos));
  return (
    <ul className="space-y-2.5">
      {regras.map((r) => (
        <li key={r.codigo} className="text-sm">
          <div className="flex justify-between gap-3">
            <span>{r.descricao}</span>
            <span className="font-semibold tabular">{r.pedidos}</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-ink" style={{ width: `${(r.pedidos / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Relatorio({ r }: { r: RelatorioAntifraude }) {
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card titulo={`Indicadores (${r.dias} dias)`} className="xl:col-span-2">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Num k="Pedidos analisados" v={String(r.analisados)} />
          <Num k="Taxa de aprovação" v={r.taxaAprovacao === null ? "—" : `${r.taxaAprovacao}%`} dica="viraram venda" />
          <Num k="Revisões manuais" v={String(r.revisoes)} dica={r.documentosPedidos ? `${r.documentosPedidos} com documento pedido` : undefined} />
          <Num k="Tempo médio de revisão" v={tempo(r.esperaMediaMin)} />
          <Num k="Aprovados na revisão" v={String(r.aprovadosNaRevisao)} />
          <Num k="Fraudes evitadas" v={String(r.barrados + r.recusados)} dica={`${r.barrados} barrados · ${r.recusados} recusados`} />
          <Num k="Valor evitado" v={reais(r.valorEvitado)} />
          <Num k="Chargebacks" v={String(r.chargebacks)} dica={r.chargebacks ? reais(r.valorChargebacks) : r.fraudesConfirmadas ? `${r.fraudesConfirmadas} fraudes confirmadas` : undefined} />
        </dl>
        {r.estornosPendentes > 0 && (
          <p className="mt-4 rounded-2xl bg-warn-50 p-3 text-sm font-semibold text-warn">
            {r.estornosPendentes === 1 ? "1 pedido recusado depois de pago espera estorno." : `${r.estornosPendentes} pedidos recusados depois de pagos esperam estorno.`}{" "}
            <Link href="/admin/pedidos?status=cancelado" className="underline">
              Ver em Pedidos
            </Link>
          </p>
        )}
      </Card>
      <Card titulo="Regras que mais pegaram (barrados e recusados)">
        <TabelaRegras regras={r.regrasBarrados} vazio="Nenhum pedido barrado ou recusado no período." />
      </Card>
      <Card titulo="O que escapou (chargeback e fraude)">
        <TabelaRegras regras={r.regrasEscaparam} vazio="Nenhum chargeback ou fraude no período." />
        {r.regrasEscaparam.length > 0 && <p className="mt-3 text-xs text-muted">Regras que pontuaram nos pedidos que passaram e deram problema: candidatas a peso maior.</p>}
      </Card>
      <Card titulo="Últimas decisões" className="overflow-hidden xl:col-span-2">
        {r.recentes.length === 0 ? (
          <p className="text-sm text-muted">Nenhuma decisão registrada ainda.</p>
        ) : (
          <div className="-mx-4 overflow-x-auto">
            <table className="tabela min-w-[700px]">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Pedido</th>
                  <th>Decisão</th>
                  <th className="text-right">Nota</th>
                  <th className="text-right">Esperou</th>
                  <th>Quem</th>
                </tr>
              </thead>
              <tbody>
                {r.recentes.map((d) => (
                  <tr key={d.id}>
                    <td className="tabular">{dataHora(d.criadoEm)}</td>
                    <td>
                      <Link href={`/admin/pedidos?q=${d.numero}&pedido=${d.numero}`} className="font-semibold hover:underline">
                        #{d.numero}
                      </Link>
                    </td>
                    <td>
                      {ROTULO_ACAO_FEITA[d.acao]}
                      {d.motivo && <span className="block text-xs text-muted">{d.motivo}</span>}
                    </td>
                    <td className="text-right tabular">{d.nota ?? "—"}</td>
                    <td className="text-right tabular">{tempo(d.esperaMin)}</td>
                    <td>{d.quem}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
