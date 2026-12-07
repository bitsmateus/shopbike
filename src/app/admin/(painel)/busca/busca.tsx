"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import * as acoes from "@/modules/busca/acoes";
import { RELEVANCIA } from "@/modules/busca";
import { cn } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { useAviso } from "@/ui/painel/controles";
import { Botao, Card } from "@/ui/painel/ui";

type Sinonimo = { id: string; termo: string; equivalentes: string[]; produtos: number | null };
type Fixado = { id: string; termo: string; produtos: { id: string; nome: string; codigo: string; ativo: boolean }[] };
type Resumo = {
  semResultado: { termo: string; vezes: number }[];
  maisBuscados: { termo: string; vezes: number; resultados: number }[];
  indice: { ok: boolean; documentos: number | null; erro?: string; configurado: boolean };
};
type Achado = { id: string; nome: string; codigo: string; marca: string | null };

/** Ação de linha que aparece no hover e no foco (teclado). */
const acaoLinha = "inline-flex h-8 items-center rounded-full px-2.5 text-[13px] font-semibold opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:bg-white";
const chip = "inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-sm font-semibold ring-1 ring-line hover:bg-snow";

export function PainelBusca({ resumo, sinonimos, fixados }: { resumo: Resumo; sinonimos: Sinonimo[]; fixados: Fixado[] }) {
  const router = useRouter();
  const { avisar, aviso } = useAviso();
  const [pendente, comecar] = useTransition();
  const [sin, setSin] = useState<{ id?: string; termo: string; texto: string } | null>(null);
  const [fix, setFix] = useState<{ id?: string; termo: string; produtos: Fixado["produtos"] } | null>(null);
  const [erro, setErro] = useState("");

  const rodar = (fn: () => Promise<{ ok: boolean; erro?: string; aviso?: string } | { ok: true; produtos: number }>, ok: string, depois?: () => void) =>
    comecar(async () => {
      const r = await fn();
      if (!r.ok) return setErro("erro" in r && r.erro ? r.erro : "Não deu certo.");
      setErro("");
      depois?.();
      avisar("aviso" in r && r.aviso ? r.aviso : ok);
      router.refresh();
    });

  const editarSinonimo = (termo: string, s?: Sinonimo) => {
    setErro("");
    setSin({ id: s?.id, termo, texto: s?.equivalentes.join(", ") ?? "" });
  };
  const editarFixado = (termo: string, f?: Fixado) => {
    setErro("");
    setFix({ id: f?.id, termo, produtos: f?.produtos ?? [] });
  };

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card
        titulo="Sinônimos"
        ferramentas={
          <Botao tom="ghost" tamanho="card" onClick={() => editarSinonimo("")}>
            <Icon name="plus" className="size-4" /> Sinônimo
          </Botao>
        }
      >
        <p className="mb-3 text-xs text-muted">Valem nos dois sentidos: quem busca qualquer uma das palavras acha as outras.</p>
        {sin && (
          <form
            className="tile mb-3 space-y-2 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              rodar(() => acoes.salvarSinonimo({ id: sin.id, termo: sin.termo, equivalentes: sin.texto }), "Sinônimo salvo", () => setSin(null));
            }}
          >
            <label className="block text-xs font-semibold">
              Termo
              <input value={sin.termo} onChange={(e) => setSin({ ...sin, termo: e.target.value })} className="campo mt-1 h-9 w-full rounded-lg px-2 text-sm" placeholder="ex.: bike" autoFocus={!sin.termo} required />
            </label>
            <label className="block text-xs font-semibold">
              Equivale a
              <input value={sin.texto} onChange={(e) => setSin({ ...sin, texto: e.target.value })} className="campo mt-1 h-9 w-full rounded-lg px-2 text-sm" placeholder="palavras separadas por vírgula" autoFocus={!!sin.termo} required />
            </label>
            <div className="flex justify-end gap-2">
              <Botao type="button" tom="ghost" tamanho="card" onClick={() => setSin(null)}>
                Cancelar
              </Botao>
              <Botao tamanho="card" disabled={pendente}>
                Salvar
              </Botao>
            </div>
          </form>
        )}
        {sinonimos.length === 0 ? (
          <p className="text-sm text-muted">Nenhum sinônimo ainda.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {sinonimos.map((s) => (
              <li key={s.id} data-sinonimo={s.termo} className="group tile flex min-h-12 items-center gap-2 px-3 py-2">
                <strong>{s.termo}</strong>
                <Icon name="igual" className="size-3.5 shrink-0 text-faint" aria-hidden={false} aria-label="equivale a" role="img" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-muted">{s.equivalentes.join(", ")}</span>
                  {s.produtos === 0 && <span className="block text-xs font-semibold text-warn">sem produtos: o sinônimo não resolve a busca</span>}
                </span>
                <button onClick={() => editarSinonimo(s.termo, s)} className={acaoLinha}>
                  Editar
                </button>
                <button
                  onClick={() => confirm(`Remover o sinônimo "${s.termo}"?`) && rodar(() => acoes.excluirSinonimo(s.id), `Sinônimo "${s.termo}" removido`)}
                  className={cn(acaoLinha, "text-danger")}
                >
                  Remover
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        titulo="Produtos fixados por termo"
        ferramentas={
          <Botao tom="ghost" tamanho="card" onClick={() => editarFixado("")}>
            <Icon name="plus" className="size-4" /> Termo
          </Botao>
        }
      >
        <p className="mb-3 text-xs text-muted">Aparecem primeiro, nesta ordem, quando o cliente busca exatamente o termo.</p>
        {fix && (
          <EditorFixado
            valor={fix}
            mudar={setFix}
            pendente={pendente}
            cancelar={() => setFix(null)}
            salvar={() => rodar(() => acoes.salvarFixado({ id: fix.id, termo: fix.termo, produtoIds: fix.produtos.map((p) => p.id) }), "Produtos fixados", () => setFix(null))}
          />
        )}
        {fixados.length === 0 ? (
          <p className="text-sm text-muted">Nenhum termo com produtos fixados.</p>
        ) : (
          <ul className="space-y-3">
            {fixados.map((f) => (
              <li key={f.id} data-fixado={f.termo} className="group tile p-3">
                <div className="flex items-center gap-2">
                  <p className="flex-1 text-sm font-semibold">“{f.termo}”</p>
                  <button onClick={() => editarFixado(f.termo, f)} className={acaoLinha}>
                    Editar
                  </button>
                  <button onClick={() => confirm(`Tirar os fixados de "${f.termo}"?`) && rodar(() => acoes.excluirFixado(f.id), `"${f.termo}" sem fixados`)} className={cn(acaoLinha, "text-danger")}>
                    Remover
                  </button>
                </div>
                <ol className="mt-2 space-y-1">
                  {f.produtos.map((p, i) => (
                    <li key={p.id} className="flex items-center gap-2 text-sm">
                      <span className="w-4 text-xs text-muted tabular">{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate">{p.nome}</span>
                      {!p.ativo && <span className="text-xs font-semibold text-warn">inativo (não aparece)</span>}
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="space-y-4">
        <Card titulo="Termos sem resultado (7 dias)">
          {resumo.semResultado.length === 0 ? (
            <p className="text-sm text-muted">Nenhuma busca sem resultado nos últimos 7 dias.</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {resumo.semResultado.map((t) => {
                const s = sinonimos.find((x) => x.termo === t.termo);
                const f = fixados.find((x) => x.termo === t.termo);
                return (
                  <li key={t.termo} data-sem-resultado={t.termo} className="py-2">
                    <div className="flex items-center gap-2">
                      <span className="flex-1 font-medium">“{t.termo}”</span>
                      <span className="text-muted tabular">{t.vezes}×</span>
                    </div>
                    {s && s.produtos === 0 && <p className="text-xs font-semibold text-warn">tem sinônimo · 0 produtos: falta produto no catálogo</p>}
                    <div className="mt-1 flex flex-wrap gap-1">
                      <button onClick={() => editarSinonimo(t.termo, s)} className={chip}>
                        {s ? "Editar sinônimo" : "Criar sinônimo"}
                      </button>
                      <button onClick={() => editarFixado(t.termo, f)} className={chip}>
                        Fixar produto
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {resumo.maisBuscados.length > 0 && (
          <Card titulo="Mais buscados (7 dias)">
            <ul className="space-y-1 text-sm">
              {resumo.maisBuscados.map((t) => (
                <li key={t.termo} className="flex items-center gap-2">
                  <span className="flex-1 truncate">“{t.termo}”</span>
                  <span className="text-xs text-muted tabular">{t.resultados} result.</span>
                  <span className="w-10 text-right text-muted tabular">{t.vezes}×</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card titulo="Relevância">
          <ol className="space-y-2 text-sm">
            {RELEVANCIA.map((r, i) => (
              <li key={r} className="flex items-center gap-2">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-snow text-xs font-bold ring-1 ring-line">{i + 1}</span>
                {r}
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-muted">Ordem definida pela NX. Aceita 1 erro de digitação em palavras de 4 letras ou mais e 2 a partir de 8; código, SKU e EAN só exatos.</p>
        </Card>
        <Card titulo="Índice da busca">
          <p className="text-sm">
            {!resumo.indice.configurado ? (
              <span className="text-warn">Meilisearch não configurado: a loja usa a busca reserva no banco (sem tolerância a erro de digitação).</span>
            ) : resumo.indice.ok ? (
              <>
                <span className="font-semibold text-ok">No ar</span> · {resumo.indice.documentos} produtos ativos no índice.
              </>
            ) : (
              <span className="text-danger">Fora do ar ({resumo.indice.erro}). A loja usa a busca reserva no banco até voltar.</span>
            )}
          </p>
          <p className="mt-2 text-xs text-muted">Cada produto salvo vai para o índice na hora. Reconstrua se a busca parecer desatualizada (ex.: depois de o Meilisearch ficar fora do ar).</p>
          <Botao tom="ghost" tamanho="card" className="mt-3" disabled={pendente || !resumo.indice.configurado} onClick={() => rodar(() => acoes.reconstruirIndice(), "Índice reconstruído")}>
            <Icon name="sync" className="size-4" /> Reconstruir índice
          </Botao>
        </Card>
      </div>
      {erro && (
        <p role="alert" className="fixed bottom-8 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-danger px-5 py-3 text-sm font-semibold text-white shadow-[var(--shadow-pop)]">
          {erro}
        </p>
      )}
      {aviso}
    </div>
  );
}

function EditorFixado({
  valor,
  mudar,
  salvar,
  cancelar,
  pendente,
}: {
  valor: { id?: string; termo: string; produtos: Fixado["produtos"] };
  mudar: (v: { id?: string; termo: string; produtos: Fixado["produtos"] }) => void;
  salvar: () => void;
  cancelar: () => void;
  pendente: boolean;
}) {
  const [q, setQ] = useState("");
  const [achados, setAchados] = useState<Achado[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) return;
    let vivo = true;
    const t = setTimeout(async () => {
      const r = await acoes.procurarProdutos(q);
      if (vivo) setAchados(r);
    }, 250);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [q]);
  const mover = (i: number, passo: -1 | 1) => {
    const p = [...valor.produtos];
    [p[i], p[i + passo]] = [p[i + passo], p[i]];
    mudar({ ...valor, produtos: p });
  };
  return (
    <form
      className="tile mb-3 space-y-2 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        salvar();
      }}
    >
      <label className="block text-xs font-semibold">
        Termo
        <input value={valor.termo} onChange={(e) => mudar({ ...valor, termo: e.target.value })} className="campo mt-1 h-9 w-full rounded-lg px-2 text-sm" placeholder="ex.: black friday" required autoFocus={!valor.termo} />
      </label>
      <ol className="space-y-1">
        {valor.produtos.map((p, i) => (
          <li key={p.id} className="flex items-center gap-1 text-sm">
            <span className="w-4 text-xs text-muted tabular">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate">{p.nome}</span>
            <button type="button" disabled={i === 0} onClick={() => mover(i, -1)} className="grid size-8 place-items-center rounded-full hover:bg-white disabled:invisible" aria-label={`Subir ${p.nome}`}>
              <Icon name="arrowUp" className="size-3.5" />
            </button>
            <button type="button" disabled={i === valor.produtos.length - 1} onClick={() => mover(i, 1)} className="grid size-8 place-items-center rounded-full hover:bg-white disabled:invisible" aria-label={`Descer ${p.nome}`}>
              <Icon name="arrowDown" className="size-3.5" />
            </button>
            <button type="button" onClick={() => mudar({ ...valor, produtos: valor.produtos.filter((x) => x.id !== p.id) })} className="h-8 rounded-full px-2 text-[13px] font-semibold text-danger hover:bg-white">
              Tirar
            </button>
          </li>
        ))}
      </ol>
      <label className="block text-xs font-semibold">
        Adicionar produto
        <input value={q} onChange={(e) => setQ(e.target.value)} className="campo mt-1 h-9 w-full rounded-lg px-2 text-sm" placeholder="nome, código ou SKU" autoFocus={!!valor.termo} />
      </label>
      {q.trim().length >= 2 && (
        <ul className="max-h-48 overflow-y-auto rounded-lg bg-white text-sm ring-1 ring-line">
          {achados.filter((a) => !valor.produtos.some((p) => p.id === a.id)).length === 0 ? (
            <li className="px-3 py-2 text-muted">Nenhum produto.</li>
          ) : (
            achados
              .filter((a) => !valor.produtos.some((p) => p.id === a.id))
              .map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => {
                      mudar({ ...valor, produtos: [...valor.produtos, { id: a.id, nome: a.nome, codigo: a.codigo, ativo: true }] });
                      setQ("");
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-snow"
                  >
                    <span className="min-w-0 flex-1 truncate">{a.nome}</span>
                    <span className="text-xs text-muted">{a.codigo}</span>
                  </button>
                </li>
              ))
          )}
        </ul>
      )}
      <div className="flex justify-end gap-2">
        <Botao type="button" tom="ghost" tamanho="card" onClick={cancelar}>
          Cancelar
        </Botao>
        <Botao tamanho="card" disabled={pendente}>
          Salvar
        </Botao>
      </div>
    </form>
  );
}
