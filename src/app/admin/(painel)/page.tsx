import Link from "next/link";
import { connection } from "next/server";
import { exigirUsuario, pode } from "@/modules/auth";
import { listarFila, resumoAntifraude } from "@/modules/antifraude/repositorio";
import { listarPedidos } from "@/modules/pedidos/repositorio";
import { ROTULO_STATUS, type StatusPedido } from "@/modules/pedidos";
import type { StatusPedido as RotuloStatus } from "@/mock/operacao";
import { bancoConfigurado } from "@/db";
import { painelBruning } from "@/modules/erp-bruning/repositorio";
import { baseVazia } from "@/modules/relatorios";
import { resumoDashboard } from "@/modules/relatorios/dashboard";
import { baseDoBanco } from "@/modules/relatorios/repositorio";
import { reaisCurto } from "@/lib/format";
import { BarrasHorizontais } from "@/ui/painel/graficos";
import { CardVendas } from "@/ui/painel/card-vendas";
import { Cabecalho, Card, LinkCard, NotaRisco, StatusChip, Vazio, nomeCanal } from "@/ui/painel/ui";

/** Para onde cada indicador leva ao ser clicado. */
const destinoKpi: Record<string, string> = {
  Vendas: "/admin/relatorios/vendas-por-periodo",
  "Pedidos pagos": "/admin/pedidos",
  "Ticket médio": "/admin/relatorios/relatorio-de-pedidos",
  "Clientes novos": "/admin/relatorios/relatorio-de-clientes",
};

/** Quantos casos da fila do antifraude aparecem direto no card; acima disso, "Ver todos". */
const FILA_VISIVEL = 5;

/** O que fazer com o pedido em cada status (só os que pedem ação aparecem na visão geral). */
const PROXIMA_ACAO: Partial<Record<StatusPedido, string>> = {
  em_analise: "Revisar no antifraude",
  pago: "Separar pedido",
};

/** Mês corrente no horário de Brasília (UTC-3). */
function mesAtual() {
  const agora = new Date(Date.now() - 3 * 3600_000);
  return { mes: { nome: MESES[agora.getUTCMonth()], numero: agora.getUTCMonth() + 1, ano: agora.getUTCFullYear() }, hoje: agora.getUTCDate() };
}

const dataHora = (d: string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/*
 * Visão geral: tudo do banco (Passo 26). Vendas, canais, vendedores e mais vendidos vêm da mesma
 * base dos relatórios; antifraude e pedidos que pedem ação, dos módulos deles; Bruning, do log real.
 * Visitas e conversão entram quando houver medição (GA4, Passo 26 parte 4).
 */
export default async function VisaoGeral() {
  await connection();
  const u = await exigirUsuario();
  const veAntifraude = pode(u.permissoes, "antifraude.fila");
  const banco = bancoConfigurado();
  const [af, filaToda, pedidos, base, bruning] = await Promise.all([
    resumoAntifraude(),
    veAntifraude ? listarFila() : Promise.resolve([]),
    listarPedidos({ limite: 200 }),
    banco ? baseDoBanco() : Promise.resolve(baseVazia()),
    banco ? painelBruning() : Promise.resolve(null),
  ]);
  const dashboard = resumoDashboard(base);
  const fila = filaToda.filter((f) => f.status !== "bloqueado");
  const revisao = Math.max(0, af.analisados - af.aprovadosAuto - af.bloqueados);
  const faixasAf = [
    { rotulo: "Aprovados", valor: af.aprovadosAuto, cor: "bg-ok" },
    { rotulo: "Revisão", valor: revisao, cor: "bg-warn-400" },
    { rotulo: "Bloqueados", valor: af.bloqueados, cor: "bg-danger" },
  ];
  const acao = pedidos.filter((p) => PROXIMA_ACAO[p.status]);
  const aExpedir = pedidos.filter((p) => p.status === "pago").length;

  const { mes } = mesAtual();

  return (
    <>
      <Cabecalho
        titulo="Visão geral"
        kpis={[
          { icon: "arrowUp", rotulo: `Projeção de ${mes.nome}`, valor: reaisCurto(dashboard.projecaoMes), href: "/admin/relatorios/vendas-por-periodo" },
          { icon: "truck", rotulo: "A expedir", valor: `${aExpedir} ${aExpedir === 1 ? "pedido" : "pedidos"}`, href: "/admin/pedidos?status=pago" },
        ]}
      />

      <div className="grid gap-4 xl:grid-cols-12">
        <CardVendas kpis={dashboard.kpis.map((k) => ({ ...k, href: destinoKpi[k.rotulo] }))} serie={dashboard.serie} mes={mes} />

        <Card titulo="Antifraude · 30 dias" tom="red" className="flex flex-col xl:col-span-4" ferramentas={veAntifraude ? <LinkCard href="/admin/antifraude">Abrir fila</LinkCard> : undefined}>
          {af.analisados === 0 ? (
            <p className="rounded-xl bg-snow px-3 py-4 text-center text-[13px] text-muted">Nenhum pedido analisado nos últimos 30 dias.</p>
          ) : (
            <>
              <div className="flex items-baseline justify-between gap-2">
                <p>
                  <span className="text-2xl font-bold tabular">{Math.round((af.aprovadosAuto / af.analisados) * 100)}%</span>
                  <span className="ml-1.5 text-[13px] font-medium text-muted">aprovados sem revisão</span>
                </p>
                <span className="text-xs text-muted tabular">{af.analisados} analisados</span>
              </div>
              <div className="mt-2 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
                {faixasAf.map((f) => (
                  <span key={f.rotulo} className={f.cor} style={{ width: `${(f.valor / af.analisados) * 100}%` }} />
                ))}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-muted">
                {faixasAf.map((f) => (
                  <span key={f.rotulo} className="inline-flex items-center gap-1">
                    <span className={`size-2 rounded-full ${f.cor}`} />
                    {f.rotulo} <strong className="text-ink tabular">{f.valor}</strong>
                  </span>
                ))}
              </div>
            </>
          )}

          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 rounded-xl bg-snow px-3 py-2.5">
            {[
              ["Barrados", String(af.bloqueados)],
              ["Valor barrado", reaisCurto(af.valorBarrado)],
            ].map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-2">
                <dt className="text-xs font-medium text-muted">{k}</dt>
                <dd className="text-sm font-bold whitespace-nowrap tabular">{v}</dd>
              </div>
            ))}
          </dl>

          {veAntifraude && (
            <>
              <p className="mt-4 mb-2 flex items-center justify-between text-[13px] font-semibold">
                Aguardando revisão
                <span className="text-xs font-medium text-muted tabular">
                  {fila.length} {fila.length === 1 ? "pedido" : "pedidos"}
                </span>
              </p>
              {fila.length === 0 ? (
                <p className="rounded-xl bg-snow px-3 py-4 text-center text-[13px] text-muted">Nenhum pedido esperando revisão.</p>
              ) : (
                <ul className="space-y-1.5" aria-label="Pedidos aguardando revisão">
                  {fila.slice(0, FILA_VISIVEL).map((p) => (
                    <li key={p.id}>
                      <Link href={`/admin/antifraude?pedido=${p.numero}`} className="tile flex min-h-12 items-center gap-2.5 px-2.5 py-1.5">
                        {p.nota !== null && p.faixa && <NotaRisco nota={p.nota} faixa={p.faixa as "aprova" | "revisao" | "bloqueia"} />}
                        <span className="min-w-0 flex-1 leading-tight">
                          <span className="block truncate text-[13px] font-semibold">{p.nome}</span>
                          <span className="block truncate text-xs text-muted">
                            #{p.numero} · {ROTULO_STATUS[p.status as StatusPedido]}
                          </span>
                        </span>
                        <span className="text-[13px] font-semibold tabular">{reaisCurto(p.totalCentavos)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {fila.length > FILA_VISIVEL && (
                <div className="mt-2">
                  <LinkCard href="/admin/antifraude">Ver todos os {fila.length}</LinkCard>
                </div>
              )}
            </>
          )}
        </Card>

        <Card titulo="Pedidos que pedem ação" className="xl:col-span-5" ferramentas={<LinkCard href="/admin/pedidos">Ver todos</LinkCard>}>
          {acao.length === 0 ? (
            <Vazio titulo="Nada pendente" texto="Quando entrar um pedido pago ou em análise, ele aparece aqui." />
          ) : (
            <ul className="space-y-2">
              {acao.slice(0, 6).map((p) => (
                <li key={p.id}>
                  <Link href={`/admin/pedidos?pedido=${p.numero}`} className="tile flex items-center gap-3 px-3 py-2.5">
                    <span className="w-14 text-[13px] font-medium text-muted tabular">#{p.numero}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{PROXIMA_ACAO[p.status]}</span>
                      <span className="block truncate text-xs text-muted">
                        {p.nome} · {nomeCanal[p.canal === "link" ? "Link" : p.canal === "ia" ? "IA" : "Site"]}
                      </span>
                    </span>
                    <StatusChip status={ROTULO_STATUS[p.status] as RotuloStatus} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card titulo="Vendas por canal" className="xl:col-span-4" ferramentas={<LinkCard href="/admin/relatorios/analise-de-canal">Relatório</LinkCard>}>
          <BarrasHorizontais itens={dashboard.canais.map((c) => ({ rotulo: c.canal, valor: c.valor, sub: `${c.pedidos} pedidos` }))} />
          <div className="mt-5 border-t border-line pt-3">
            <LinkCard href="/admin/vendedores">Vendedores</LinkCard>
            {dashboard.equipe.length === 0 ? (
              <p className="mt-2 text-sm text-muted">Nenhuma venda de vendedor ainda.</p>
            ) : (
              <ol className="mt-1 space-y-2">
                {dashboard.equipe.map((e, i) => (
                  <li key={e.nome} className="flex items-center gap-3 text-sm">
                    <span className="grid size-7 place-items-center rounded-full bg-snow text-xs font-bold ring-1 ring-line">{i + 1}</span>
                    <span className="flex-1 font-medium">{e.nome}</span>
                    <span className="text-muted">{e.pedidos} pedidos</span>
                    <span className="w-20 text-right font-semibold tabular">{reaisCurto(e.vendas)}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </Card>

        <div className="grid min-w-0 gap-4 xl:col-span-3">
          <Card titulo="Mais vendidos" ferramentas={<LinkCard href="/admin/relatorios/top-produtos">Ver todos</LinkCard>}>
            <p className="-mt-2 mb-2 text-xs text-muted">Unidades vendidas nos últimos 30 dias</p>
            {dashboard.maisVendidos.length === 0 ? (
              <p className="rounded-xl bg-snow px-3 py-4 text-center text-[13px] text-muted">Nenhuma venda nos últimos 30 dias.</p>
            ) : (
              <ol className="space-y-1.5">
                {dashboard.maisVendidos.map((p, i) => (
                  <li key={p.nome + i} className="flex items-center gap-2 text-sm">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-snow text-xs font-bold ring-1 ring-line">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-medium">{p.nome}</span>
                    <span className="font-semibold tabular">{p.qtd}</span>
                  </li>
                ))}
              </ol>
            )}
          </Card>
          <Card titulo="Integração Bruning">
            {bruning?.config.configurado && bruning.ultima ? (
              <>
                <div className="flex items-center gap-2 text-sm">
                  <span className={`inline-flex size-2.5 rounded-full ${bruning.parada || bruning.ultima.resultado === "erro" ? "bg-danger" : "bg-ok"}`} />
                  <span className="font-semibold">{bruning.ultimaOk ? `Última sincronização ${dataHora(bruning.ultimaOk)}` : "Ainda sem leitura certa"}</span>
                </div>
                <p className="mt-2 line-clamp-3 text-sm text-muted">{bruning.ultima.mensagem}</p>
              </>
            ) : (
              <div className="flex items-center gap-2 text-sm">
                <span className="inline-flex size-2.5 rounded-full bg-line" />
                <span className="font-semibold">{bruning?.config.configurado ? "Aguardando a primeira leitura" : "Ainda não conectada"}</span>
              </div>
            )}
            <div className="mt-2">
              <LinkCard href="/admin/integracoes">Ver integrações</LinkCard>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
