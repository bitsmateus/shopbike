"use client";

import { useState } from "react";
import { produtos } from "@/mock/catalogo";
import { cn } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { ProductArt } from "@/ui/product-art";
import { useAviso } from "@/ui/painel/controles";
import { Botao, Card } from "@/ui/painel/ui";

type Sinonimo = { termo: string; equivale: string; produtos: number };

const sinonimosIniciais: Sinonimo[] = [
  { termo: "bike", equivale: "bicicleta", produtos: 612 },
  { termo: "mtb", equivale: "mountain bike, trilha", produtos: 248 },
  { termo: "speed", equivale: "road, estrada, bike de estrada", produtos: 86 },
  { termo: "elétrica", equivale: "e-bike, bicicleta elétrica", produtos: 41 },
  { termo: "câmara", equivale: "camara de ar, câmara de ar", produtos: 38 },
  { termo: "sapatilha", equivale: "tênis de clip", produtos: 0 },
];

const fixadosIniciais = [
  { termo: "black friday", produtos: ["Oggi Big Wheel 7.0", "Caloi Explorer Comp 29", "Caloi E-Vibe Easy Rider"] },
  { termo: "capacete", produtos: ["Capacete Specialized Align II"] },
  { termo: "aro 29", produtos: ["Oggi Big Wheel 7.0", "Specialized Rockhopper Sport 29"] },
];

const semResultado: [string, number][] = [
  ["camara 29", 41],
  ["sapatilha", 33],
  ["bike fit", 12],
  ["gravel", 9],
];

/** Ação de linha que aparece no hover e no foco (teclado). */
const acaoLinha = "inline-flex h-8 items-center rounded-full px-2.5 text-[13px] font-semibold opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:bg-white";

export function PainelBusca() {
  const [sinonimos, setSinonimos] = useState(sinonimosIniciais);
  const [fixados, setFixados] = useState(fixadosIniciais);
  const [editando, setEditando] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState("");
  const { avisar, aviso } = useAviso();

  const sinonimoDe = (t: string) => sinonimos.find((s) => s.termo === t);
  const moverFixado = (termo: string, i: number, passo: -1 | 1) =>
    setFixados((fs) =>
      fs.map((f) => {
        if (f.termo !== termo || i + passo < 0 || i + passo >= f.produtos.length) return f;
        const p = [...f.produtos];
        [p[i], p[i + passo]] = [p[i + passo], p[i]];
        return { ...f, produtos: p };
      }),
    );

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card
        titulo="Sinônimos"
        ferramentas={
          <Botao tom="ghost" tamanho="card" onClick={() => { setSinonimos((s) => [{ termo: "novo termo", equivale: "", produtos: 0 }, ...s]); setEditando("novo termo"); setRascunho(""); }}>
            <Icon name="plus" className="size-4" /> Sinônimo
          </Botao>
        }
      >
        <ul className="space-y-2 text-sm">
          {sinonimos.map((s) => (
            <li key={s.termo} className="group tile flex min-h-12 items-center gap-2 px-3 py-2">
              <strong>{s.termo}</strong>
              <Icon name="igual" className="size-3.5 shrink-0 text-faint" aria-hidden={false} aria-label="equivale a" role="img" />
              {editando === s.termo ? (
                <input
                  autoFocus
                  value={rascunho}
                  onChange={(e) => setRascunho(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { setSinonimos((ls) => ls.map((x) => (x.termo === s.termo ? { ...x, equivale: rascunho } : x))); setEditando(null); avisar("Sinônimo salvo"); }
                    if (e.key === "Escape") setEditando(null);
                  }}
                  placeholder="palavras separadas por vírgula"
                  className="campo h-9 min-w-0 flex-1 rounded-lg px-2 text-sm"
                  aria-label={`Sinônimos de ${s.termo}`}
                />
              ) : (
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-muted">{s.equivale}</span>
                  {s.produtos === 0 && <span className="block text-xs font-semibold text-warn">sem produtos: o sinônimo não resolve a busca</span>}
                </span>
              )}
              {editando !== s.termo && (
                <>
                  <button onClick={() => { setEditando(s.termo); setRascunho(s.equivale); }} className={acaoLinha}>
                    Editar
                  </button>
                  <button onClick={() => { setSinonimos((ls) => ls.filter((x) => x.termo !== s.termo)); avisar(`Sinônimo "${s.termo}" removido`); }} className={cn(acaoLinha, "text-danger")}>
                    Remover
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Card titulo="Produtos fixados por termo" ferramentas={<Botao tom="ghost" tamanho="card" onClick={() => avisar("Escolha o termo e os produtos (chega na Etapa 1)")}><Icon name="plus" className="size-4" /> Termo</Botao>}>
        <ul className="space-y-3">
          {fixados.map((f) => (
            <li key={f.termo} className="tile p-3">
              <p className="text-sm font-semibold">“{f.termo}”</p>
              <ol className="mt-2 space-y-1">
                {f.produtos.map((n, i) => {
                  const p = produtos.find((x) => x.nome === n)!;
                  return (
                    <li key={n} className="group flex items-center gap-2 text-sm">
                      <span className="w-4 text-xs text-muted tabular">{i + 1}</span>
                      <ProductArt kind={p.art} color={p.cores[0].hex} className="size-8" />
                      <span className="min-w-0 flex-1 truncate">{n}</span>
                      <button disabled={i === 0} onClick={() => moverFixado(f.termo, i, -1)} className={cn(acaoLinha, "w-8 justify-center px-0 disabled:hidden")} aria-label={`Subir ${n} em “${f.termo}”`}>
                        <Icon name="arrowUp" className="size-3.5" />
                      </button>
                      <button disabled={i === f.produtos.length - 1} onClick={() => moverFixado(f.termo, i, 1)} className={cn(acaoLinha, "w-8 justify-center px-0 disabled:hidden")} aria-label={`Descer ${n} em “${f.termo}”`}>
                        <Icon name="arrowDown" className="size-3.5" />
                      </button>
                      <button onClick={() => setFixados((fs) => fs.map((x) => (x.termo === f.termo ? { ...x, produtos: x.produtos.filter((y) => y !== n) } : x)))} className={cn(acaoLinha, "text-danger")}>
                        Tirar
                      </button>
                    </li>
                  );
                })}
              </ol>
            </li>
          ))}
        </ul>
      </Card>

      <div className="space-y-4">
        <Card titulo="Termos sem resultado (7 dias)">
          <ul className="divide-y divide-line text-sm">
            {semResultado.map(([t, n]) => {
              const s = sinonimoDe(t);
              return (
                <li key={t} className="py-2">
                  <div className="flex items-center gap-2">
                    <span className="flex-1 font-medium">“{t}”</span>
                    <span className="text-muted tabular">{n}×</span>
                  </div>
                  {s && s.produtos === 0 && <p className="text-xs font-semibold text-warn">tem sinônimo · 0 produtos: falta produto no catálogo</p>}
                  {/* ações explícitas no lugar de "resolver" */}
                  <div className="mt-1 flex flex-wrap gap-1">
                    <button
                      onClick={() => { setSinonimos((ls) => (ls.some((x) => x.termo === t) ? ls : [{ termo: t, equivale: "", produtos: 0 }, ...ls])); setEditando(t); setRascunho(s?.equivale ?? ""); }}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-sm font-semibold ring-1 ring-line hover:bg-snow"
                    >
                      Criar sinônimo
                    </button>
                    <button onClick={() => avisar(`Escolha os produtos para “${t}” (chega na Etapa 1)`)} className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-sm font-semibold ring-1 ring-line hover:bg-snow">
                      Fixar produto
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card titulo="Relevância">
          <ol className="space-y-2 text-sm">
            {["Nome do produto", "Marca", "Categoria e tipo", "Ficha técnica (aro, tamanho)", "Mais vendidos primeiro", "Em estoque antes de esgotado"].map((r, i) => (
              <li key={r} className="flex items-center gap-2">
                <span className="grid size-6 place-items-center rounded-full bg-snow text-xs font-bold ring-1 ring-line">{i + 1}</span>
                {r}
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-muted">Ordem definida pela NX. A busca aceita 1 erro de digitação por palavra.</p>
        </Card>
      </div>
      {aviso}
    </div>
  );
}
