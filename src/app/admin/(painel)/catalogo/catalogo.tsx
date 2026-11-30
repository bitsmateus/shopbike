"use client";

import { cadastroFraco, notaDoProduto } from "@/modules/catalogo/qualidade";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { categorias, estoqueTotal, produtos, type Produto } from "@/mock/catalogo";
import { cn, numero, reais } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { ProductArt } from "@/ui/product-art";
import { useAviso } from "@/ui/painel/controles";
import { BarraLote, Botao, Card, plural } from "@/ui/painel/ui";

/** Base real de produtos (a lista do protótipo é uma amostra). */
const TOTAL_BASE = 7_395;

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

export function Catalogo() {
  const [aba, setAba] = useState<"todos" | "revisao">("todos");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("todas");
  const [sel, setSel] = useState<string[]>([]);
  const router = useRouter();
  const { avisar, aviso } = useAviso();

  const lista = useMemo(() => {
    let r = produtos.filter((p) => (cat === "todas" || p.categoria === cat) && (!q || `${p.nome} ${p.marca} ${p.variacoes.map((v) => v.sku).join(" ")}`.toLowerCase().includes(q.toLowerCase())));
    if (aba === "revisao") r = r.filter((p) => cadastroFraco(p)).sort((a, b) => b.vendidos30d - a.vendidos30d);
    return r;
  }, [q, cat, aba]);

  // Recomendações (não bloqueiam a venda): âmbar, texto curto
  const problemas = (p: Produto) => [p.qualidade.fotos < 5 && `${p.qualidade.fotos}/5 fotos`, !p.qualidade.video && "sem vídeo", !p.qualidade.descricao && "sem descrição"].filter(Boolean) as string[];
  const todosMarcados = lista.length > 0 && lista.every((p) => sel.includes(p.id));
  const emLote = (acao: string) => {
    avisar(`${acao}: ${plural(sel.length, "produto", "produtos")}`);
    setSel([]);
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="scrollbar-none -mx-1 flex gap-1 overflow-x-auto px-1 py-1" role="tablist" aria-label="Lista">
          {(
            [
              ["todos", `Produtos (${produtos.length})`],
              ["revisao", `Revisão do cadastro (${produtos.filter((p) => cadastroFraco(p)).length})`],
            ] as const
          ).map(([k, r]) => (
            <button
              key={k}
              role="tab"
              aria-selected={aba === k}
              onClick={() => setAba(k)}
              className={cn("rounded-full px-3.5 py-1.5 text-sm font-semibold transition", aba === k ? "bg-white text-ink shadow-[var(--shadow-soft)] ring-1 ring-black/5" : "text-muted hover:text-ink")}
            >
              {r}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <Link href="/admin/importacao" className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-black/10 hover:bg-snow">
          <Icon name="arrowUp" className="size-4" /> Importar planilha
        </Link>
        <Link href="/admin/importacao" className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-black/10 hover:bg-snow">
          <Icon name="imagem" className="size-4" /> Fotos em lote (ZIP)
        </Link>
        <Link href="/admin/catalogo/novo" className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-ink-2">
          <Icon name="plus" className="size-4" /> Novo produto
        </Link>
      </div>

      {aba === "revisao" && (
        <p className="mb-4 flex items-start gap-2 rounded-[var(--radius-tile)] bg-warn-50 px-3.5 py-2.5 text-sm text-ink">
          <Icon name="info" className="mt-0.5 size-4 shrink-0 text-warn" />
          <span>
            <strong className="font-semibold">Cadastros fracos, dos mais vendidos para os menos.</strong> Produto com menos de 5 fotos, sem vídeo ou sem descrição vende menos e aparece pior no Google.
          </span>
        </p>
      )}

      <Card className="overflow-hidden p-0">
        <div className="flex flex-wrap gap-2 border-b border-line p-3">
          <label className="campo flex h-11 min-w-[240px] flex-1 items-center gap-2 rounded-xl px-3">
            <Icon name="search" className="size-4 text-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, marca ou SKU" className="flex-1 bg-transparent text-sm font-medium" aria-label="Buscar produtos" />
          </label>
          <select value={cat} onChange={(e) => setCat(e.target.value)} className="campo h-11 rounded-xl px-3 text-sm" aria-label="Categoria">
            <option value="todas">Todas as categorias</option>
            {categorias.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.nome}
              </option>
            ))}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="tabela min-w-[1000px]">
            <thead>
              <tr>
                <th className="w-12 p-0">
                  <label className="flex h-11 w-12 cursor-pointer items-center justify-center">
                    <input type="checkbox" aria-label="Selecionar todos" checked={todosMarcados} onChange={(e) => setSel(e.target.checked ? lista.map((p) => p.id) : [])} className="size-[18px] cursor-pointer" />
                  </label>
                </th>
                <th>Produto</th>
                <th>Categoria</th>
                <th className="text-right">Variações</th>
                <th className="text-right">Estoque</th>
                <th className="text-right">Preço</th>
                <th className="pl-6">{aba === "revisao" ? "Problemas" : "Qualidade"}</th>
                <th className="text-right">Vendas 30d</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((p) => {
                const marcado = sel.includes(p.id);
                return (
                  <tr
                    key={p.id}
                    onClick={() => router.push(`/admin/catalogo/${p.id}`)}
                    className={cn("cursor-pointer", marcado && "bg-fundo-painel shadow-[inset_2px_0_0_var(--color-ink)]")}
                  >
                    <td className="p-0" onClick={(e) => e.stopPropagation()}>
                      <label className="flex h-14 w-12 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          aria-label={`Selecionar ${p.nome}`}
                          checked={marcado}
                          onChange={(e) => setSel((s) => (e.target.checked ? [...s, p.id] : s.filter((x) => x !== p.id)))}
                          className="size-[18px] cursor-pointer"
                        />
                      </label>
                    </td>
                    <td>
                      {/* link real: abre em nova aba e recebe foco pelo teclado */}
                      <Link href={`/admin/catalogo/${p.id}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-snow">
                          <ProductArt kind={p.art} color={p.cores[0].hex} className="size-9" />
                        </span>
                        <span>
                          <span className="block font-semibold">{p.nome}</span>
                          <span className="text-xs text-muted">
                            {p.marca} · {p.variacoes[0].sku.split("-")[0]}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td>{categorias.find((c) => c.slug === p.categoria)?.nome}</td>
                    <td className="text-right tabular">{p.variacoes.length}</td>
                    <td className={cn("text-right font-semibold tabular", estoqueTotal(p) <= 2 && "text-warn")}>{estoqueTotal(p)}</td>
                    <td className="text-right font-semibold tabular">{reais(p.preco)}</td>
                    <td className="pl-6">
                      {aba === "revisao" ? (
                        <span className="flex flex-wrap gap-1">
                          {problemas(p).map((x) => (
                            <span key={x} className="rounded-full bg-warn-50 px-2 py-0.5 text-xs font-semibold text-warn">
                              {x}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <QualidadeBarra nota={notaDoProduto(p)} />
                      )}
                    </td>
                    <td className="text-right tabular">{p.vendidos30d}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {lista.length === 0 && <p className="p-10 text-center text-sm text-muted">Nenhum produto com essa busca ou categoria.</p>}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-sm">
          <span className="text-muted tabular">
            {lista.length ? `1–${lista.length}` : "0"} de {aba === "todos" && cat === "todas" && !q ? numero(TOTAL_BASE) : lista.length}
          </span>
          <span className="flex gap-1.5">
            <Botao tom="ghost" tamanho="card" disabled>
              <Icon name="chevronLeft" className="size-4" /> Anterior
            </Botao>
            <Botao tom="ghost" tamanho="card" onClick={() => avisar("Próxima página: a lista completa vem do servidor na Etapa 1")}>
              Próxima <Icon name="chevronRight" className="size-4" />
            </Botao>
          </span>
        </div>
      </Card>

      {sel.length > 0 && (
        <BarraLote
          texto={plural(sel.length, "produto selecionado", "produtos selecionados")}
          acoes={[
            { rotulo: "Mudar categoria", onClick: () => emLote("Categoria alterada") },
            { rotulo: "Pausar na loja", onClick: () => emLote("Pausados na loja") },
            { rotulo: "Exportar", icone: "download", onClick: () => emLote("Exportados (XLSX)") },
          ]}
          limpar={() => setSel([])}
        />
      )}
      {aviso}
    </>
  );
}
