"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { gerarMeusCodigos } from "@/modules/auth/acoes";
import { Icon } from "@/ui/icons";

export function GerarCodigos({ continuar, automatico }: { continuar: string; automatico: boolean }) {
  const [codigos, setCodigos] = useState<string[] | null>(null);
  const [erro, setErro] = useState("");
  const [guardei, setGuardei] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [pendente, iniciar] = useTransition();
  const feito = useRef(false);

  const gerar = () =>
    iniciar(async () => {
      try {
        setCodigos(await gerarMeusCodigos());
        setErro("");
      } catch {
        setErro("Não foi possível gerar agora. Recarregue a página.");
      }
    });

  // no primeiro acesso os códigos já aparecem; depois, só com o clique (gerar invalida os antigos)
  useEffect(() => {
    if (automatico && !feito.current) {
      feito.current = true;
      gerar();
    }
  });

  if (!codigos)
    return (
      <div className="space-y-3">
        {erro && <p className="text-sm font-medium text-danger">{erro}</p>}
        {!automatico && <p className="rounded-xl bg-warn-50 p-3 text-sm text-warn">Gerar códigos novos faz os antigos pararem de funcionar.</p>}
        <button onClick={gerar} disabled={pendente} className="h-12 w-full rounded-full bg-ink font-semibold text-white disabled:opacity-60">
          {pendente ? "Gerando…" : "Gerar meus códigos"}
        </button>
      </div>
    );

  const texto = `ShopBike · códigos de recuperação do painel\n\n${codigos.join("\n")}\n\nCada código funciona uma vez.`;
  return (
    <div className="space-y-4">
      <ol className="grid grid-cols-2 gap-2 rounded-2xl bg-white p-4 font-mono text-base font-bold ring-1 ring-black/10" data-codigos>
        {codigos.map((c) => (
          <li key={c} className="text-center tabular">
            {c}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => {
            navigator.clipboard?.writeText(texto).then(() => setCopiado(true));
          }}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-black/10"
        >
          <Icon name={copiado ? "check" : "copy"} className="size-4" /> {copiado ? "Copiados" : "Copiar"}
        </button>
        <a href={`data:text/plain;charset=utf-8,${encodeURIComponent(texto)}`} download="shopbike-codigos-recuperacao.txt" className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-black/10">
          <Icon name="arrowDown" className="size-4" /> Baixar .txt
        </a>
        <button onClick={() => window.print()} className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-black/10">
          <Icon name="doc" className="size-4" /> Imprimir
        </button>
      </div>
      <label className="flex items-center gap-2.5 text-sm font-medium">
        <input type="checkbox" checked={guardei} onChange={(e) => setGuardei(e.target.checked)} className="size-4 accent-[var(--color-ink)]" />
        Guardei os códigos num lugar seguro
      </label>
      <a href={continuar} aria-disabled={!guardei} className={`flex h-12 items-center justify-center rounded-full font-semibold text-white ${guardei ? "bg-ink" : "pointer-events-none bg-ink/40"}`}>
        Continuar
      </a>
    </div>
  );
}
