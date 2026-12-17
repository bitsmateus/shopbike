"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cn, numero, reais } from "@/lib/format";
import * as acoes from "@/modules/catalogo/acoes";
import { ROTULO_STATUS, type Status } from "@/modules/catalogo/regras";
import { urlMidia } from "@/modules/midia";
import { Icon } from "@/ui/icons";
import { useAviso } from "@/ui/painel/controles";
import { BarraLote, Botao, Card, Chip, plural } from "@/ui/painel/ui";
import { EdicaoLote, type TipoLote } from "./edicao-lote";
import { NomesLote } from "./nomes-lote";

export type ItemLista = {
  id: string;
  nome: string;
  codigo: string;
  status: string;
  precoCentavos: number;
  precoDeCentavos: number | null;
  emPromocao: boolean;
  sobConsulta: boolean;
  marca: string | null;
  categoria: string | null;
  variacoes: number;
  estoque: number;
  cor: string | null;
  /** mídia da primeira foto (capa) */
  capa: string | null;
  nota: number;
  problemas: string[];
  atualizadoEm: string;
};

/**
 * Qualidade do cadastro: barra curta + número, sem badge colorido.
 * Badge colorido de nota 0–100 fica só para o risco do antifraude (lógica oposta: lá, alto é ruim).
 */
export function QualidadeBarra({ nota }: { nota: number }) {
  return (
    <span className="inline-flex items-center gap-2" title={`Qualidade do cadastro: ${nota} de 100`}>
      <span className="h-1 w-12 overflow-hidden rounded-full bg-fundo-painel" aria-hidden>
        <span className="block h-full rounded-full bg-ink" style={{ width: `${nota}%` }} />
      </span>
      <span className="text-sm font-semibold tabular">{nota}</span>
    </span>
  );
}

const tomStatus = { ativo: "ok", rascunho: "warn", inativo: "apagado" } as const;

type Props = {
  itens: ItemLista[];
  total: number;
  pagina: number;
  porPagina: number;
  filtros: { q: string; cat: string; aba: "todos" | "revisao" | "prontos"; status: string };
  categorias: { id: string; nome: string }[];
  marcas: { id: string; nome: string }[];
  totalCatalogo: number;
  fracos: number;
  prontos: number;
  podeCarregarExemplo: boolean;
};

export function Catalogo({ itens, total, pagina, porPagina, filtros, categorias, marcas, totalCatalogo, fracos, prontos, podeCarregarExemplo }: Props) {
  const [sel, setSel] = useState<string[]>([]);
  /** seleção de todos os produtos do filtro, não só os da página */
  const [doFiltro, setDoFiltro] = useState(false);
  const [editando, setEditando] = useState<TipoLote | null>(null);
  const [nomes, setNomes] = useState(false);
  const [busca, setBusca] = useState(filtros.q);
  const [pendente, iniciar] = useTransition();
  const router = useRouter();
  const caminho = usePathname();
  const { avisar, aviso } = useAviso();

  /** Filtros ficam no endereço: dá para voltar, recarregar e mandar o link. */
  const ir = (mudar: Partial<typeof filtros & { pagina: number }>) => {
    const p = { ...filtros, pagina: 1, ...mudar };
    const qs = new URLSearchParams();
    if (p.q) qs.set("q", p.q);
    if (p.cat) qs.set("cat", p.cat);
    if (p.status) qs.set("status", p.status);
    if (p.aba !== "todos") qs.set("aba", p.aba);
    if (p.pagina > 1) qs.set("pagina", String(p.pagina));
    limpar();
    router.push(`${caminho}${qs.size ? `?${qs}` : ""}`);
  };

  const todosMarcados = itens.length > 0 && itens.every((p) => sel.includes(p.id));
  const limpar = () => {
    setSel([]);
    setDoFiltro(false);
  };
  const alvo: acoes.AlvoLote = doFiltro ? { filtro: { q: filtros.q, cat: filtros.cat, status: filtros.status as "" | "ativo" | "rascunho" | "inativo", aba: filtros.aba } } : { ids: sel };
  const quantos = doFiltro ? `${numero(total)} ${total === 1 ? "produto do filtro" : "produtos do filtro"}` : plural(sel.length, "produto selecionado", "produtos selecionados");
  const emLote = (status: "ativo" | "inativo") =>
    iniciar(async () => {
      const r = await acoes.mudarStatusEmLote(alvo, status);
      if (!r.ok) return avisar(r.erro);
      avisar(
        [
          r.alterados && `${plural(r.alterados, "produto", "produtos")} ${status === "ativo" ? "ativado" : "pausado"}${r.alterados > 1 ? "s" : ""}`,
          r.totalRecusados && `${numero(r.totalRecusados)} sem preço, categoria, variação ativa ou descrição: não ativados`,
        ]
          .filter(Boolean)
          .join(" · ") || "Nada mudou",
      );
      limpar();
      router.refresh();
    });

  const de = total ? (pagina - 1) * porPagina + 1 : 0;
  const ate = Math.min(pagina * porPagina, total);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="scrollbar-none -mx-1 flex gap-1 overflow-x-auto px-1 py-1" role="tablist" aria-label="Lista">
          {(
            [
              ["todos", `Produtos (${numero(totalCatalogo)})`],
              ["prontos", `Prontos para ativar (${numero(prontos)})`],
              ["revisao", `Revisão do cadastro (${numero(fracos)})`],
            ] as const
          ).map(([k, r]) => (
            <button
              key={k}
              role="tab"
              aria-selected={filtros.aba === k}
              onClick={() => ir({ aba: k })}
              className={cn("rounded-full px-3.5 py-1.5 text-sm font-semibold transition", filtros.aba === k ? "bg-white text-ink shadow-[var(--shadow-soft)] ring-1 ring-black/5" : "text-muted hover:text-ink")}
            >
              {r}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <Link href="/admin/importacao" className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-black/10 hover:bg-snow">
          <Icon name="arrowUp" className="size-4" /> Importar planilha
        </Link>
        <Link href="/admin/catalogo/novo" className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-ink-2">
          <Icon name="plus" className="size-4" /> Novo produto
        </Link>
      </div>

      {filtros.aba === "prontos" && (
        <p className="mb-4 flex items-start gap-2 rounded-[var(--radius-tile)] bg-info-50 px-3.5 py-2.5 text-sm text-ink">
          <Icon name="info" className="mt-0.5 size-4 shrink-0 text-info" />
          <span>
            <strong className="font-semibold">Rascunhos que já podem ir para a loja:</strong> têm preço (ou sob consulta), categoria, variação ativa, descrição e estoque. Confira e ative em lote. Os
            que faltam alguma coisa ficam fora desta lista.
          </span>
        </p>
      )}

      {filtros.aba === "revisao" && (
        <p className="mb-4 flex items-start gap-2 rounded-[var(--radius-tile)] bg-warn-50 px-3.5 py-2.5 text-sm text-ink">
          <Icon name="info" className="mt-0.5 size-4 shrink-0 text-warn" />
          <span>
            <strong className="font-semibold">Cadastros fracos.</strong> Produto com menos de 5 fotos, sem vídeo ou com descrição curta vende menos e aparece pior no Google. As fotos chegam no próximo passo.
          </span>
        </p>
      )}

      {totalCatalogo === 0 ? (
        <Card className="py-12 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-white ring-1 ring-black/5">
            <Icon name="box" className="size-6 text-muted" />
          </span>
          <p className="mt-4 text-lg font-bold">O catálogo está vazio</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">Cadastre o primeiro produto. Os produtos da loja chegam pela importação da Climba e pela integração com a Bruning.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link href="/admin/catalogo/novo" className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-white">
              <Icon name="plus" className="size-4" /> Novo produto
            </Link>
            {podeCarregarExemplo && (
              <Botao
                tom="ghost"
                disabled={pendente}
                onClick={() =>
                  iniciar(async () => {
                    const r = await acoes.carregarExemplo();
                    avisar(r.ok ? `${r.produtos} produtos de exemplo carregados` : r.erro);
                    router.refresh();
                  })
                }
              >
                {pendente ? "Carregando…" : "Carregar os 18 produtos de exemplo"}
              </Botao>
            )}
          </div>
          {podeCarregarExemplo && <p className="mt-3 text-xs text-muted">Só para testar o painel. Não aparece no servidor de produção.</p>}
        </Card>
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap gap-2 border-b border-line p-3">
            <form
              className="campo flex h-11 min-w-[240px] flex-1 items-center gap-2 rounded-xl px-3"
              onSubmit={(e) => {
                e.preventDefault();
                ir({ q: busca.trim() });
              }}
              role="search"
            >
              <Icon name="search" className="size-4 text-faint" />
              <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome, código, marca, SKU ou EAN (Enter para buscar)" className="flex-1 bg-transparent text-sm font-medium" aria-label="Buscar produtos" />
              {filtros.q && (
                <button
                  type="button"
                  onClick={() => {
                    setBusca("");
                    ir({ q: "" });
                  }}
                  className="text-xs font-semibold text-muted hover:text-ink"
                >
                  Limpar
                </button>
              )}
            </form>
            <select value={filtros.cat} onChange={(e) => ir({ cat: e.target.value })} className="campo h-11 max-w-[280px] rounded-xl px-3 text-sm" aria-label="Categoria">
              <option value="">Todas as categorias</option>
              {categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
            <select value={filtros.status} onChange={(e) => ir({ status: e.target.value })} className="campo h-11 rounded-xl px-3 text-sm" aria-label="Situação">
              <option value="">Todas as situações</option>
              {(Object.keys(ROTULO_STATUS) as Status[]).map((s) => (
                <option key={s} value={s}>
                  {ROTULO_STATUS[s]}
                </option>
              ))}
            </select>
          </div>
          {todosMarcados && total > itens.length && (
            <p className="border-b border-line bg-snow px-4 py-2 text-center text-sm">
              {doFiltro ? (
                <>
                  Todos os <strong>{numero(total)}</strong> produtos do filtro estão selecionados.{" "}
                  <button type="button" className="font-semibold underline underline-offset-2" onClick={limpar}>
                    Limpar seleção
                  </button>
                </>
              ) : (
                <>
                  Os {numero(itens.length)} desta página estão selecionados.{" "}
                  <button type="button" className="font-semibold underline underline-offset-2" onClick={() => setDoFiltro(true)}>
                    Selecionar os {numero(total)} do filtro
                  </button>
                </>
              )}
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="tabela min-w-[1000px]">
              <thead>
                <tr>
                  <th className="w-12 p-0">
                    <label className="flex h-11 w-12 cursor-pointer items-center justify-center">
                      <input
                        type="checkbox"
                        aria-label="Selecionar todos desta página"
                        checked={todosMarcados}
                        onChange={(e) => {
                          setDoFiltro(false);
                          setSel(e.target.checked ? itens.map((p) => p.id) : []);
                        }}
                        className="size-[18px] cursor-pointer"
                      />
                    </label>
                  </th>
                  <th>Produto</th>
                  <th>Categoria</th>
                  <th>Situação</th>
                  <th className="text-right">Variações</th>
                  <th className="text-right">Estoque</th>
                  <th className="text-right">Preço</th>
                  <th className="pl-6">{filtros.aba === "revisao" ? "O que falta" : "Qualidade"}</th>
                </tr>
              </thead>
              <tbody>
                {itens.map((p) => {
                  const marcado = sel.includes(p.id);
                  return (
                    <tr key={p.id} onClick={() => router.push(`/admin/catalogo/${p.id}`)} className={cn("cursor-pointer", marcado && "bg-fundo-painel shadow-[inset_2px_0_0_var(--color-ink)]")} data-produto={p.codigo}>
                      <td className="p-0" onClick={(e) => e.stopPropagation()}>
                        <label className="flex h-14 w-12 cursor-pointer items-center justify-center">
                          <input
                            type="checkbox"
                            aria-label={`Selecionar ${p.nome}`}
                            checked={marcado}
                            onChange={(e) => {
                              setDoFiltro(false);
                              setSel((s) => (e.target.checked ? [...s, p.id] : s.filter((x) => x !== p.id)));
                            }}
                            className="size-[18px] cursor-pointer"
                          />
                        </label>
                      </td>
                      <td>
                        <Link href={`/admin/catalogo/${p.id}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-3">
                          <span className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-snow" aria-hidden>
                            {p.capa ? (
                              // eslint-disable-next-line @next/next/no-img-element -- miniatura já gerada no envio (160 px)
                              <img src={urlMidia(p.capa, 160)} alt="" className="size-full object-contain" loading="lazy" />
                            ) : (
                              <Icon name="imagem" className="size-5 text-faint" />
                            )}
                            {p.cor && <span className="absolute right-1 bottom-1 size-2.5 rounded-full ring-2 ring-white" style={{ background: p.cor }} />}
                          </span>
                          <span>
                            <span className="block font-semibold">{p.nome}</span>
                            <span className="text-xs text-muted">
                              {p.marca ?? "sem marca"} · {p.codigo}
                            </span>
                          </span>
                        </Link>
                      </td>
                      <td>{p.categoria ?? <span className="text-muted">sem categoria</span>}</td>
                      <td>
                        <Chip tom={tomStatus[p.status as Status] ?? "neutro"}>{ROTULO_STATUS[p.status as Status] ?? p.status}</Chip>
                      </td>
                      <td className="text-right tabular">{p.variacoes}</td>
                      <td className={cn("text-right font-semibold tabular", p.estoque <= 2 && "text-warn")}>{p.estoque}</td>
                      <td className="text-right tabular">
                        {p.sobConsulta ? (
                          <span className="text-xs font-semibold text-muted">Sob consulta</span>
                        ) : (
                          <>
                            <span className={cn("font-semibold", p.emPromocao && "text-red")}>{reais(p.precoCentavos)}</span>
                            {p.precoDeCentavos && <span className="block text-xs text-muted line-through">{reais(p.precoDeCentavos)}</span>}
                            {p.emPromocao && <span className="block text-[11px] font-semibold text-red">em promoção</span>}
                          </>
                        )}
                      </td>
                      <td className="pl-6">
                        {filtros.aba === "revisao" ? (
                          <span className="flex flex-wrap gap-1">
                            {p.problemas.map((x) => (
                              <span key={x} className="rounded-full bg-warn-50 px-2 py-0.5 text-xs font-semibold text-warn">
                                {x}
                              </span>
                            ))}
                          </span>
                        ) : (
                          <QualidadeBarra nota={p.nota} />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {itens.length === 0 && <p className="p-10 text-center text-sm text-muted">Nenhum produto com essa busca ou filtro.</p>}
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-sm">
            <span className="text-muted tabular">
              {numero(de)}–{numero(ate)} de {numero(total)}
            </span>
            <span className="flex gap-1.5">
              <Botao tom="ghost" tamanho="card" disabled={pagina <= 1} onClick={() => ir({ pagina: pagina - 1 })}>
                <Icon name="chevronLeft" className="size-4" /> Anterior
              </Botao>
              <Botao tom="ghost" tamanho="card" disabled={ate >= total} onClick={() => ir({ pagina: pagina + 1 })}>
                Próxima <Icon name="chevronRight" className="size-4" />
              </Botao>
            </span>
          </div>
        </Card>
      )}

      {sel.length > 0 && (
        <BarraLote
          texto={pendente ? "Aplicando…" : quantos}
          acoes={[
            { rotulo: "Ativar na loja", onClick: () => !pendente && emLote("ativo") },
            { rotulo: "Pausar", onClick: () => !pendente && emLote("inativo") },
            { rotulo: "Categoria", onClick: () => setEditando("categoria") },
            { rotulo: "Marca", onClick: () => setEditando("marca") },
            { rotulo: "Peso", onClick: () => setEditando("peso") },
            { rotulo: "Nomes", onClick: () => setNomes(true) },
          ]}
          limpar={limpar}
        />
      )}
      {editando && sel.length > 0 && (
        <EdicaoLote
          tipo={editando}
          alvo={alvo}
          quantos={quantos}
          categorias={categorias}
          marcas={marcas}
          fechar={() => setEditando(null)}
          aoTerminar={(a) => {
            avisar(a);
            setEditando(null);
            limpar();
            router.refresh();
          }}
        />
      )}
      {nomes && sel.length > 0 && (
        <NomesLote
          alvo={alvo}
          quantos={quantos}
          fechar={() => setNomes(false)}
          aoTerminar={(a) => {
            avisar(a);
            setNomes(false);
            limpar();
            router.refresh();
          }}
        />
      )}
      {aviso}
    </>
  );
}
