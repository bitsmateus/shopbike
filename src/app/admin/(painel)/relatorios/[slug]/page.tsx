import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { numero, pct, reais, reaisCurto } from "@/lib/format";
import { dataBr, executarRelatorio, isoDoDia, PERIODOS, relatorioPorSlug, type Kpi, type Linha, type TipoValor } from "@/modules/relatorios";
import { baseDoBanco } from "@/modules/relatorios/repositorio";
import { Icon } from "@/ui/icons";
import { Card, Chip } from "@/ui/painel/ui";
import { FiltrosRelatorio } from "./filtros";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const POR_PAGINA = 50;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return { title: relatorioPorSlug(slug)?.titulo ?? "Relatório" };
}

function formatar(tipo: TipoValor, v: Linha[string], curto = false): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v;
  switch (tipo) {
    case "reais":
      return curto && Math.abs(v) >= 1_000_000 ? reaisCurto(v) : reais(v);
    case "pct":
      return pct(v, 1);
    case "inteiro":
      return numero(Math.round(v));
    case "decimal":
      return v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    case "dias":
      return `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${v === 1 ? "dia" : "dias"}`;
    default:
      return String(v);
  }
}

function Variacao({ k }: { k: Kpi }) {
  if (k.anterior === undefined) return null;
  const pp = k.tipo === "pct";
  const delta = pp ? k.valor - k.anterior : k.anterior ? ((k.valor - k.anterior) / k.anterior) * 100 : null;
  if (delta === null) return <p className="text-xs font-semibold text-muted">Sem base no período anterior</p>;
  const bom = k.menorMelhor ? delta <= 0 : delta >= 0;
  const igual = Math.abs(delta) < 0.05;
  return (
    <p className={`text-xs font-semibold ${igual ? "text-muted" : bom ? "text-ok" : "text-danger"}`} title={`Período anterior: ${formatar(k.tipo, k.anterior)}`}>
      {igual ? "=" : delta > 0 ? "↑" : "↓"} {pp ? `${Math.abs(delta).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} p.p.` : pct(Math.abs(delta), 1)} vs. anterior
    </p>
  );
}

export default async function RelatorioPage({ params, searchParams }: Props) {
  await connection(); // "hoje" muda a cada dia
  const { slug } = await params;
  const def = relatorioPorSlug(slug);
  if (!def) notFound();
  const sp = await searchParams;
  const p: Record<string, string> = Object.fromEntries(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : Array.isArray(v) && v[0] ? [[k, v[0]]] : [])));
  const e = executarRelatorio(def, p, await baseDoBanco());
  const pagina = Math.max(1, Number(p.pagina) || 1);
  const paginas = Math.max(1, Math.ceil(e.linhas.length / POR_PAGINA));
  const visiveis = e.linhas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  const filtros = Object.fromEntries(Object.entries(p).filter(([k]) => !["pagina", "formato"].includes(k)));
  const qs = (muda: Record<string, string | undefined>) => {
    const u = new URLSearchParams(filtros);
    for (const [k, v] of Object.entries(muda)) if (v === undefined) u.delete(k);
    else u.set(k, v);
    return `?${u.toString()}`;
  };
  const exportar = (f: string) => `/admin/relatorios/${slug}/exportar${qs({ formato: f, pagina: undefined })}`;

  // gráfico: série no tempo (colunas) ou as 8 maiores da coluna principal (barras)
  const col = e.colunas.find((c) => c.id === def.principal);
  const rotuloCol = e.colunas[def.slug === "top-produtos" ? 1 : 0];
  const grafico = col ? (def.serie ? e.linhas : [...e.linhas].sort((a, b) => Number(b[col.id] ?? 0) - Number(a[col.id] ?? 0)).slice(0, 8)) : [];
  const maxG = Math.max(1, ...grafico.map((l) => Number(l[col?.id ?? ""] ?? 0)));
  const modo = def.slug === "aniversariantes" ? "mes" : def.slug === "estoque-agrupado" ? "agrupar" : def.semPeriodo ? "nenhum" : "periodo";

  return (
    <>
      <Link href="/admin/relatorios" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
        <Icon name="chevronLeft" className="size-4" /> Relatórios
      </Link>
      <div className="mb-3">
        <p className="text-sm text-muted">{def.grupo}</p>
        <h1 className="text-2xl leading-tight font-bold tracking-tight">{def.titulo}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{def.descricao}</p>
      </div>

      <FiltrosRelatorio
        atuais={filtros}
        periodos={PERIODOS}
        semPeriodo={!!def.semPeriodo}
        modo={modo}
        hojeIso={isoDoDia(e.hoje)}
        inicioIso={isoDoDia(e.inicio)}
        linkXlsx={exportar("xlsx")}
        linkCsv={exportar("csv")}
      />

      <p className="mb-3 text-sm text-muted">
        {def.semPeriodo ? "Posição de hoje." : <>
            <strong className="font-semibold text-ink">{e.periodo.rotulo}</strong>
            {e.comparar && <> · comparando com {e.periodo.rotuloAnterior}</>}
            {e.semBaseAnterior && <> · sem comparação: o histórico começa em {dataBr(e.inicio)}</>}
          </>}
        {p.q && <> · filtrado por “{p.q}”</>} · {numero(e.linhas.length)} {e.linhas.length === 1 ? "linha" : "linhas"}
      </p>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {e.kpis.map((k) => (
          <div key={k.rotulo} className="glass rounded-2xl px-3 py-2.5">
            <p className="truncate text-xs font-medium text-muted" title={k.rotulo}>
              {k.rotulo}
            </p>
            <p className="mt-1 text-xl font-bold tabular">{formatar(k.tipo, k.valor, true)}</p>
            <Variacao k={k} />
          </div>
        ))}
      </div>

      {e.linhas.length === 0 ? (
        <Card>
          <p className="py-8 text-center text-sm text-muted">Nenhum dado {p.q ? "com esse filtro" : "nesse período"}. Tente outro período{p.q ? " ou limpe o filtro" : ""}.</p>
        </Card>
      ) : (
        <div className={`grid gap-4 ${def.serie ? "" : "xl:grid-cols-[1fr_1.6fr]"}`}>
          {col && (
            <Card titulo={def.serie ? `${col.rotulo} por ${rotuloCol.rotulo.toLowerCase()}` : `${col.rotulo}: os maiores`}>
              {def.serie ? (
                <div className="flex h-48 items-end gap-[3px] overflow-x-auto pt-2" role="img" aria-label={`Gráfico de ${col.rotulo.toLowerCase()} no período`}>
                  {grafico.map((l, i) => {
                    const v = Number(l[col.id] ?? 0);
                    return (
                      <div key={i} className="group flex h-full min-w-[10px] flex-1 flex-col items-center justify-end" title={`${l[rotuloCol.id]}: ${formatar(col.tipo, v)}`}>
                        <div className="w-full rounded-t-[4px] bg-ink/85 group-hover:bg-red" style={{ height: `${Math.max(1, (v / maxG) * 100)}%` }} />
                      </div>
                    );
                  })}
                </div>
              ) : (
                <ul className="space-y-3">
                  {grafico.map((l, i) => {
                    const v = Number(l[col.id] ?? 0);
                    return (
                      <li key={i}>
                        <div className="flex justify-between gap-3 text-sm">
                          <span className="truncate font-medium">{String(l[rotuloCol.id])}</span>
                          <span className="font-semibold tabular">{formatar(col.tipo, v, true)}</span>
                        </div>
                        <div className="mt-1 h-2 rounded-full bg-black/5">
                          <div className="h-full rounded-full" style={{ width: `${(v / maxG) * 100}%`, background: i === 0 ? "var(--color-red)" : "var(--color-ink)" }} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          )}
          <Card className="overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="tabela min-w-[640px]">
                <thead>
                  <tr>
                    {e.colunas.map((c) => {
                      const ativa = e.ordem.coluna === c.id;
                      const num = c.tipo !== "texto" && c.tipo !== "classe";
                      const prox = ativa ? (e.ordem.desc ? "asc" : "desc") : num ? "desc" : "asc";
                      return (
                        <th key={c.id} className={num ? "text-right" : undefined} aria-sort={ativa ? (e.ordem.desc ? "descending" : "ascending") : undefined}>
                          <Link href={qs({ ordem: c.id, dir: prox, pagina: undefined })} scroll={false} className="inline-flex items-center gap-1 hover:text-ink">
                            {c.rotulo}
                            {ativa && <span aria-hidden>{e.ordem.desc ? "↓" : "↑"}</span>}
                          </Link>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((l, i) => (
                    <tr key={i}>
                      {e.colunas.map((c, j) => {
                        const v = l[c.id];
                        if (c.tipo === "classe") return <td key={c.id}><Chip tom={v === "A" ? "ink" : v === "B" ? "neutro" : "apagado"}>{String(v)}</Chip></td>;
                        if (c.id === "_variacao")
                          return (
                            <td key={c.id} className={`text-right tabular ${v === null ? "text-muted" : Number(v) >= 0 ? "text-ok" : "text-danger"}`}>
                              {v === null ? "novo" : `${Number(v) >= 0 ? "+" : "−"}${pct(Math.abs(Number(v)), 1)}`}
                            </td>
                          );
                        if (def.slug === "pesquisas" && c.id === "resultados" && v === 0) return <td key={c.id} className="text-right"><Chip tom="red">0 · sem resultado</Chip></td>;
                        const num = c.tipo !== "texto";
                        return (
                          <td key={c.id} className={`${num ? "text-right tabular" : ""} ${j === 0 ? "font-medium" : ""} ${c.tipo === "reais" && c.id === def.principal ? "font-semibold" : ""}`}>
                            {formatar(c.tipo, v)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {paginas > 1 && (
              <nav className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm" aria-label="Páginas da tabela">
                <span className="text-muted">
                  {numero((pagina - 1) * POR_PAGINA + 1)} a {numero(Math.min(pagina * POR_PAGINA, e.linhas.length))} de {numero(e.linhas.length)}
                </span>
                <span className="flex gap-2">
                  {pagina > 1 ? <Link className="rounded-full px-3 py-1.5 font-semibold ring-1 ring-line-2 hover:bg-snow" href={qs({ pagina: String(pagina - 1) })} scroll={false}>Anterior</Link> : null}
                  {pagina < paginas ? <Link className="rounded-full px-3 py-1.5 font-semibold ring-1 ring-line-2 hover:bg-snow" href={qs({ pagina: String(pagina + 1) })} scroll={false}>Próxima</Link> : null}
                </span>
              </nav>
            )}
          </Card>
        </div>
      )}
      {e.nota && <p className="mt-3 text-sm text-muted">{e.nota}</p>}
    </>
  );
}
