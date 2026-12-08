"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { FiltroLista, LinhaCliente, listarClientes } from "@/modules/clientes/painel";
import { diasSemComprar, SEGMENTOS, type Segmento } from "@/modules/clientes/oportunidades";
import { PRAZO_LGPD_DIAS } from "@/modules/clientes/regras";
import { cn, iniciaisDe, numero, reais } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { mascaraDoc, mascaraFone } from "@/ui/loja/mascaras";
import { useAviso } from "@/ui/painel/controles";
import { Botao, Card, Chip, plural } from "@/ui/painel/ui";
import { FormCliente, GruposClientes, type Grupo } from "./form-cliente";

const ROTULO_CURTO: Record<Segmento, string> = { top: "Top", recorrentes: "Recorrente", sumidos: "Sumido", umaCompra: "1 compra", novos: "Novo", ticketAlto: "Ticket alto", aniversariantes: "Aniversário" };
const TOM_SEG: Partial<Record<Segmento, "ok" | "warn" | "info" | "ink">> = { top: "ink", sumidos: "warn", novos: "info", aniversariantes: "ok" };


type Coluna = NonNullable<FiltroLista["ordem"]>;
type Dados = Awaited<ReturnType<typeof listarClientes>>;
type PedidoLgpd = { id: string; clienteId: string; nome: string; criadoEm: string };

const data = (d: Date | null) => (d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");

/** URL da lista com os filtros atuais trocados por `mudar` (qualquer filtro novo volta para a página 1). */
function urlDe(f: FiltroLista, mudar: Partial<FiltroLista>) {
  const n = { ...f, pagina: 1, ...mudar };
  const p = new URLSearchParams();
  if (n.q) p.set("q", n.q);
  if (n.grupo) p.set("grupo", n.grupo);
  if (n.segmento) p.set("seg", n.segmento);
  if (n.marketing) p.set("mkt", "1");
  if (n.ordem) p.set("ordem", n.ordem);
  if (n.ordem && n.dir === "asc") p.set("dir", "asc");
  if (n.pagina && n.pagina > 1) p.set("p", String(n.pagina));
  const s = p.toString();
  return s ? `/admin/clientes?${s}` : "/admin/clientes";
}

export function ListaClientes({ dados, filtro, grupos, lgpd, podeExportar }: { dados: Dados; filtro: FiltroLista; grupos: Grupo[]; lgpd: PedidoLgpd[]; podeExportar: boolean }) {
  const router = useRouter();
  const [carregando, iniciar] = useTransition();
  const [q, setQ] = useState(filtro.q ?? "");
  const [novo, setNovo] = useState(false);
  const [verGrupos, setVerGrupos] = useState(false);
  const { avisar, aviso } = useAviso();
  const ir = (mudar: Partial<FiltroLista>) => iniciar(() => router.push(urlDe(filtro, mudar), { scroll: false }));

  const { linhas, total, totalBase, pagina, paginas, porPagina, porSegmento } = dados;
  const seg = filtro.segmento ?? null;
  const segAtual = SEGMENTOS.find((x) => x.id === seg);
  const filtrado = !!seg || !!filtro.marketing || !!filtro.grupo || !!filtro.q;
  const exportar = urlDe(filtro, {}).replace("/admin/clientes", "/admin/clientes/exportar");
  const hoje = new Date();

  // clique alterna: maior primeiro → menor primeiro
  const ordenar = (col: Coluna) => ir({ ordem: col, dir: filtro.ordem === col && filtro.dir !== "asc" ? "asc" : "desc" });
  const ariaSort = (col: Coluna) => (filtro.ordem === col ? (filtro.dir === "asc" ? "ascending" : "descending") : "none");
  const cab = (col: Coluna, children: string) => (
    <th aria-sort={ariaSort(col)} className={cn(col !== "ultimaCompra" && "text-right")}>
      <button onClick={() => ordenar(col)} className={cn("inline-flex items-center gap-1 uppercase hover:text-ink", filtro.ordem === col && "text-ink")}>
        {children}
        <Icon name={filtro.ordem === col && filtro.dir === "asc" ? "arrowUp" : "arrowDown"} className={cn("size-3.5", filtro.ordem !== col && "opacity-40")} />
      </button>
    </th>
  );
  const botaoExportar = (rotulo: string) =>
    podeExportar ? (
      <a href={exportar} className="inline-flex h-9 items-center gap-2 rounded-full bg-white px-3.5 text-sm font-semibold ring-1 ring-black/10 hover:bg-snow" download>
        <Icon name="download" className="size-4" /> {rotulo}
      </a>
    ) : null;

  return (
    <div className={cn("transition-opacity", carregando && "opacity-60")} aria-busy={carregando}>
      {/* LGPD: pedidos de exclusão em aberto (prazo de 15 dias) */}
      {lgpd.length > 0 && (
        <Card className="mb-4" titulo="Pedidos de exclusão de dados (LGPD)">
          <ul className="space-y-2">
            {lgpd.map((s) => {
              const passou = Math.floor((hoje.getTime() - new Date(s.criadoEm).getTime()) / 86_400_000);
              const resta = PRAZO_LGPD_DIAS - passou;
              return (
                <li key={s.id}>
                  <Link href={`/admin/clientes/${s.clienteId}`} className="tile flex items-center gap-3 p-3">
                    <Icon name="shield" className="size-4 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate font-semibold">{s.nome}</span>
                    <span className="text-sm text-muted">pedido em {data(new Date(s.criadoEm))}</span>
                    <Chip tom={resta <= 3 ? "red" : "warn"}>{resta >= 0 ? `${plural(resta, "dia", "dias")} para responder` : `atrasado ${plural(-resta, "dia", "dias")}`}</Chip>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {/* Oportunidades: segmentos calculados pelo histórico de compra; clique filtra a tabela */}
      <Card className="mb-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="text-base font-bold">Oportunidades</h2>
          <span className="text-sm text-muted">Quem chamar e com qual objetivo</span>
          <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={!!filtro.marketing} onChange={(e) => ir({ marketing: e.target.checked })} className="size-4 accent-[var(--color-ink)]" />
            Só quem aceita marketing
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7" role="group" aria-label="Oportunidades">
          {SEGMENTOS.map((s) => {
            const ativo = seg === s.id;
            return (
              <button
                key={s.id}
                aria-pressed={ativo}
                onClick={() => ir({ segmento: ativo ? null : s.id })}
                title={s.criterio}
                className={cn("rounded-[var(--radius-tile)] p-3 text-left ring-1 transition", ativo ? "bg-ink text-white ring-ink" : "bg-snow ring-line hover:bg-white hover:ring-line-2")}
              >
                <span className="block text-2xl leading-none font-bold tabular">{numero(porSegmento[s.id] ?? 0)}</span>
                <span className="mt-1.5 block text-sm font-semibold">{s.titulo}</span>
                <span className={cn("mt-0.5 block text-xs leading-snug", ativo ? "text-white/70" : "text-muted")}>{s.criterio}</span>
              </button>
            );
          })}
        </div>
        {segAtual && (
          <div className="rise mt-3 flex flex-wrap items-center gap-3 rounded-[var(--radius-tile)] bg-info-50 p-3 text-sm">
            <Icon name="info" className="size-4 shrink-0 text-info" />
            <p className="min-w-[240px] flex-1">
              <strong>{segAtual.titulo}:</strong> {segAtual.acao}
              <span className="mt-0.5 block text-xs text-muted">
                {plural(total, "cliente", "clientes")} · {reais(dados.valorFiltrado)} comprados · {dados.comMarketing} {dados.comMarketing === 1 ? "aceita" : "aceitam"} receber mensagem
              </span>
            </p>
            {botaoExportar("Exportar lista")}
            <Botao tamanho="card" disabled={dados.comMarketing === 0} onClick={() => avisar("Campanhas pelo WhatsApp chegam com a integração da NX (Passo 24). Por enquanto, exporte a lista.")}>
              <Icon name="whatsapp" className="size-4" /> Campanha no WhatsApp
            </Botao>
            <button onClick={() => ir({ segmento: null })} className="text-xs font-semibold text-muted hover:text-ink">
              Limpar
            </button>
          </div>
        )}
      </Card>

      <Card className="overflow-hidden p-0">
        {/* Busca e filtros juntos, como em Pedidos */}
        <div className="border-b border-line p-3 md:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <form
              className="campo flex h-11 min-w-[260px] flex-1 items-center gap-2 rounded-full px-4"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                ir({ q: q.trim() });
              }}
            >
              <Icon name="search" className="size-4 text-faint" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, CPF/CNPJ, e-mail, WhatsApp ou cidade (Enter)" className="flex-1 bg-transparent text-sm font-medium" aria-label="Buscar clientes" />
              {filtro.q && (
                <button
                  type="button"
                  onClick={() => {
                    setQ("");
                    ir({ q: "" });
                  }}
                  className="text-xs font-semibold text-muted hover:text-ink"
                >
                  Limpar
                </button>
              )}
            </form>
            {botaoExportar("Exportar")}
            <Botao tom="ghost" onClick={() => setVerGrupos(true)}>
              Grupos
            </Botao>
            <Botao tom="ink" onClick={() => setNovo(true)}>
              <Icon name="plus" className="size-4" /> Novo cliente
            </Botao>
          </div>
          <div className="scrollbar-none -mx-1 mt-2 flex gap-1.5 overflow-x-auto px-1 py-1" role="group" aria-label="Filtrar por grupo">
            {[{ id: "", nome: "Todos", n: totalBase }, ...dados.grupos].map((g) => {
              const ativo = (filtro.grupo ?? "") === g.id;
              return (
                <button
                  key={g.id || "todos"}
                  aria-pressed={ativo}
                  onClick={() => ir({ grupo: g.id })}
                  className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition", ativo ? "bg-ink text-white ring-ink" : "bg-white ring-line hover:bg-snow")}
                >
                  {g.nome}
                  <span className={cn("text-xs tabular", ativo ? "text-white/70" : "text-faint")}>{numero(g.n)}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="tabela min-w-[1180px]">
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Contato</th>
                <th>Cidade</th>
                <th>Grupo</th>
                <th>Oportunidade</th>
                {cab("pedidos", "Pedidos")}
                {cab("totalGasto", "Total gasto")}
                {cab("ticket", "Ticket médio")}
                {cab("ultimaCompra", "Última compra")}
                <th>Aceita marketing</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((c: LinhaCliente) => {
                const dias = diasSemComprar(c, hoje);
                return (
                  // linha inteira abre o cliente; o nome continua sendo link (teclado e abrir em nova aba)
                  <tr key={c.id} className="cursor-pointer" onClick={() => router.push(`/admin/clientes/${c.id}`)}>
                    <td>
                      <Link href={`/admin/clientes/${c.id}`} className="flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-cloud text-xs font-bold text-ink" aria-hidden>
                          {iniciaisDe(c.nome)}
                        </span>
                        <span>
                          <span className="block font-semibold whitespace-nowrap">{c.nome}</span>
                          <span className="text-xs text-muted">
                            {c.tipo.toUpperCase()} · {mascaraDoc(c.documento)}
                            {c.conta && " · tem conta"}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td>
                      <span className="block">{mascaraFone(c.whatsapp)}</span>
                      <span className="text-xs text-muted">{c.email}</span>
                    </td>
                    <td>{c.cidade || "—"}</td>
                    <td>
                      <Chip>{c.grupo}</Chip>
                    </td>
                    <td>
                      <span className="flex max-w-[180px] flex-wrap gap-1">
                        {c.segmentos
                          .filter((s) => s !== "recorrentes" || !c.segmentos.includes("sumidos"))
                          .map((s) => (
                            <Chip key={s} tom={TOM_SEG[s]}>
                              {ROTULO_CURTO[s]}
                            </Chip>
                          ))}
                      </span>
                    </td>
                    <td className="text-right tabular">{c.pedidos}</td>
                    <td className="text-right font-semibold tabular">{reais(c.totalGasto)}</td>
                    <td className="text-right tabular">{reais(c.ticket)}</td>
                    <td className="tabular">
                      {data(c.ultimaCompra)}
                      {dias !== null && <span className="block text-xs text-muted">há {plural(dias, "dia", "dias")}</span>}
                    </td>
                    <td className={c.marketing ? "text-ink" : "text-faint"}>{c.marketing ? "Sim" : "Não"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {linhas.length === 0 && <p className="p-10 text-center text-sm text-muted">{filtrado ? "Nenhum cliente com esses filtros." : "Nenhum cliente cadastrado ainda. Quem comprar no site entra aqui sozinho."}</p>}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-sm">
          <span className="text-muted tabular">
            {total ? `${numero((pagina - 1) * porPagina + 1)}–${numero((pagina - 1) * porPagina + linhas.length)}` : "0"} de {numero(total)}
          </span>
          <span className="flex gap-1.5">
            <Botao tom="ghost" tamanho="card" disabled={pagina <= 1} onClick={() => ir({ pagina: pagina - 1 })} aria-label="Página anterior">
              <Icon name="chevronLeft" className="size-4" /> Anterior
            </Botao>
            <Botao tom="ghost" tamanho="card" disabled={pagina >= paginas} onClick={() => ir({ pagina: pagina + 1 })} aria-label="Próxima página">
              Próxima <Icon name="chevronRight" className="size-4" />
            </Botao>
          </span>
        </div>
      </Card>
      {novo && <FormCliente grupos={grupos} fechar={() => setNovo(false)} />}
      {verGrupos && <GruposClientes grupos={grupos} contagem={Object.fromEntries(dados.grupos.map((g) => [g.id, g.n]))} fechar={() => setVerGrupos(false)} />}
      {aviso}
    </div>
  );
}
