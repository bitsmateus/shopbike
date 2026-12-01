"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Icon } from "@/ui/icons";

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

type Props = {
  atuais: Record<string, string>;
  periodos: Record<string, string>;
  semPeriodo: boolean;
  modo: "periodo" | "mes" | "agrupar" | "nenhum";
  hojeIso: string;
  inicioIso: string;
  linkXlsx: string;
  linkCsv: string;
};

/** Filtros do relatório: mudam a URL (dá para salvar e compartilhar o link). */
export function FiltrosRelatorio({ atuais, periodos, semPeriodo, modo, hojeIso, inicioIso, linkXlsx, linkCsv }: Props) {
  const router = useRouter();
  const caminho = usePathname();
  const [carregando, iniciar] = useTransition();
  const [periodo, setPeriodo] = useState(atuais.periodo ?? "mes");
  const [de, setDe] = useState(atuais.de ?? "");
  const [ate, setAte] = useState(atuais.ate ?? hojeIso);
  const [busca, setBusca] = useState(atuais.q ?? "");

  const ir = (muda: Record<string, string | undefined>) => {
    const p = new URLSearchParams(atuais);
    for (const [k, v] of Object.entries(muda)) {
      if (v === undefined || v === "") p.delete(k);
      else p.set(k, v);
    }
    p.delete("pagina");
    iniciar(() => router.replace(`${caminho}?${p.toString()}`, { scroll: false }));
  };

  return (
    <div className="mb-5 flex flex-wrap items-center gap-2" aria-busy={carregando}>
      {!semPeriodo && modo === "periodo" && (
        <>
          <label className="glass flex h-11 items-center gap-2 rounded-full px-4 text-sm">
            <Icon name="clock" className="size-4 text-muted" />
            <span className="sr-only">Período</span>
            <select
              className="bg-transparent font-semibold outline-none"
              value={periodo}
              onChange={(e) => {
                setPeriodo(e.target.value);
                if (e.target.value !== "personalizado") ir({ periodo: e.target.value, de: undefined, ate: undefined });
              }}
            >
              {Object.entries(periodos).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {periodo === "personalizado" && (
            <form
              className="glass flex h-11 items-center gap-2 rounded-full px-4 text-sm"
              onSubmit={(e) => {
                e.preventDefault();
                ir({ periodo: "personalizado", de, ate });
              }}
            >
              <label className="flex items-center gap-1.5">
                De
                <input type="date" required min={inicioIso} max={hojeIso} value={de} onChange={(e) => setDe(e.target.value)} className="bg-transparent font-semibold outline-none" />
              </label>
              <label className="flex items-center gap-1.5">
                até
                <input type="date" required min={inicioIso} max={hojeIso} value={ate} onChange={(e) => setAte(e.target.value)} className="bg-transparent font-semibold outline-none" />
              </label>
              <button className="rounded-full bg-ink px-3 py-1 text-xs font-semibold text-white">Aplicar</button>
            </form>
          )}
          <label className="glass flex h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-sm">
            <input type="checkbox" checked={atuais.comparar !== "0"} onChange={(e) => ir({ comparar: e.target.checked ? undefined : "0" })} className="size-4 accent-[var(--color-ink)]" />
            Comparar com período anterior
          </label>
        </>
      )}
      {modo === "mes" && (
        <label className="glass flex h-11 items-center gap-2 rounded-full px-4 text-sm">
          Mês
          <select className="bg-transparent font-semibold outline-none" value={atuais.mes ?? ""} onChange={(e) => ir({ mes: e.target.value })}>
            <option value="">Mês atual</option>
            {MESES.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
        </label>
      )}
      {modo === "agrupar" && (
        <label className="glass flex h-11 items-center gap-2 rounded-full px-4 text-sm">
          Agrupar por
          <select className="bg-transparent font-semibold outline-none" value={atuais.agrupar ?? "marca"} onChange={(e) => ir({ agrupar: e.target.value === "marca" ? undefined : e.target.value })}>
            <option value="marca">Marca</option>
            <option value="categoria">Categoria</option>
          </select>
        </label>
      )}
      <form
        className="glass flex h-11 min-w-0 flex-1 basis-56 items-center gap-2 rounded-full px-4 text-sm sm:max-w-xs"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          ir({ q: busca.trim() || undefined });
        }}
      >
        <Icon name="search" className="size-4 text-muted" />
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Filtrar linhas" aria-label="Filtrar linhas da tabela" className="min-w-0 flex-1 bg-transparent outline-none" />
        {atuais.q && (
          <button
            type="button"
            className="text-xs font-semibold text-muted hover:text-ink"
            onClick={() => {
              setBusca("");
              ir({ q: undefined });
            }}
          >
            Limpar
          </button>
        )}
      </form>
      <div className="ml-auto flex gap-2">
        <a href={linkCsv} download className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-black/10 hover:bg-snow">
          <Icon name="arrowDown" className="size-4" /> CSV
        </a>
        <a href={linkXlsx} download className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-white hover:bg-ink-2">
          <Icon name="arrowDown" className="size-4" /> Exportar XLSX
        </a>
      </div>
    </div>
  );
}
