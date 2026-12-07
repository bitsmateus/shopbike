"use client";

import Link from "next/link";
import { useState } from "react";
import { reais } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { useCarrinho, type VisaoCarrinho } from "./carrinho";
import { Miniatura } from "./miniatura";

/** Quanto falta para o frete grátis (pelas regras cadastradas no painel). Sem regra, não aparece. */
export function BarraFreteGratis({ fg }: { fg: VisaoCarrinho["freteGratis"] }) {
  if (!fg) return null;
  const atingido = "atingido" in fg;
  const pct = atingido ? 100 : Math.max(4, Math.min(100, ((fg.alvoCentavos - fg.faltaCentavos) / fg.alvoCentavos) * 100));
  return (
    <div className="rounded-2xl bg-snow p-3 text-sm">
      {atingido ? (
        <p className="font-semibold text-ok">Você ganhou frete grátis.</p>
      ) : (
        <p>
          Faltam <strong>{reais(fg.faltaCentavos)}</strong> para <strong>frete grátis</strong>.
        </p>
      )}
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full bg-red transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Linha de item usada no mini-carrinho e na página do carrinho. */
export function LinhaItem({ i, grande }: { i: VisaoCarrinho["itens"][number]; grande?: boolean }) {
  const { mudarQtd, remover, ocupado, setAberto } = useCarrinho();
  const [erro, setErro] = useState<string | null>(null);
  const mudar = async (q: number) => {
    const r = q <= 0 ? await remover(i.variacaoId) : await mudarQtd(i.variacaoId, q);
    setErro(r.ok ? (r.aviso ?? null) : (r.erro ?? null));
  };
  return (
    <div className="flex gap-3 md:gap-4">
      <Link href={`/p/${i.slug}`} onClick={() => setAberto(false)} className={`grid shrink-0 place-items-center rounded-2xl bg-snow ${grande ? "size-24 md:size-28" : "size-20"}`}>
        <Miniatura src={i.imagem} alt={i.nome} className="p-1" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <Link href={`/p/${i.slug}`} onClick={() => setAberto(false)} className="leading-snug font-medium hover:underline">
          {i.nome}
        </Link>
        <span className="text-xs text-muted">{i.variacaoTexto}</span>
        {(i.aviso || erro) && (
          <span role="status" className="mt-1 text-xs font-semibold text-danger">
            {i.aviso ?? erro}
          </span>
        )}
        <div className="mt-auto flex items-center justify-between pt-2">
          <Qtd valor={i.qtd} max={Math.max(1, Math.min(i.disponivel, 20))} onChange={mudar} desligado={ocupado} rotulo={i.nome} />
          <span className="text-right">
            {i.precoDeCentavos && i.precoDeCentavos > i.precoCentavos && <span className="block text-xs text-faint line-through tabular">{reais(i.precoDeCentavos * i.qtd)}</span>}
            <span className="font-semibold tabular">{reais(i.totalCentavos)}</span>
          </span>
        </div>
        <button onClick={() => mudar(0)} disabled={ocupado} className="mt-1 self-start text-xs text-faint underline-offset-2 hover:text-red hover:underline">
          Remover
        </button>
      </div>
    </div>
  );
}

export function AvisoRemovidos({ n }: { n: number }) {
  if (!n) return null;
  return (
    <p role="status" className="rounded-2xl bg-warn-50 p-3 text-sm text-warn">
      {n === 1 ? "Um item saiu da loja e foi tirado do carrinho." : `${n} itens saíram da loja e foram tirados do carrinho.`}
    </p>
  );
}

export function MiniCarrinho() {
  const { visao, aberto, setAberto } = useCarrinho();
  if (!aberto) return null;
  const itens = visao?.itens ?? [];
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal aria-label="Carrinho">
      <button className="absolute inset-0 bg-ink/30" aria-label="Fechar carrinho" onClick={() => setAberto(false)} />
      <aside className="drawer-in absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-lg font-bold">Seu carrinho</h2>
          <button className="grid size-10 place-items-center rounded-full hover:bg-snow" aria-label="Fechar" onClick={() => setAberto(false)}>
            <Icon name="close" />
          </button>
        </div>
        {itens.length === 0 ? (
          <div className="grid flex-1 place-items-center p-8 text-center">
            <div>
              <div className="mx-auto grid size-16 place-items-center rounded-full bg-snow">
                <Icon name="cart" className="size-7 text-faint" />
              </div>
              <p className="mt-4 font-semibold">Seu carrinho está vazio</p>
              <p className="mt-1 text-sm text-muted">Que tal começar pelas bikes em promoção?</p>
              <Link href="/c/bicicletas" onClick={() => setAberto(false)} className="mt-5 inline-flex rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-white">
                Ver bikes
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              <AvisoRemovidos n={visao?.removidos ?? 0} />
              <BarraFreteGratis fg={visao?.freteGratis ?? null} />
              {itens.map((i) => (
                <LinhaItem key={i.variacaoId} i={i} />
              ))}
            </div>
            <div className="space-y-3 border-t border-line p-5">
              <div className="flex justify-between text-lg">
                <span>Subtotal</span>
                <strong className="tabular">{reais(visao?.subtotalCentavos ?? 0)}</strong>
              </div>
              <Link href="/checkout" onClick={() => setAberto(false)} className="flex h-12 items-center justify-center rounded-full bg-red font-semibold text-white transition hover:bg-red-600">
                Finalizar compra
              </Link>
              <Link href="/carrinho" onClick={() => setAberto(false)} className="flex h-11 items-center justify-center rounded-full font-semibold ring-1 ring-line-2 hover:bg-snow">
                Ver carrinho
              </Link>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

export function Qtd({ valor, onChange, max = 99, desligado, rotulo }: { valor: number; onChange: (n: number) => void; max?: number; desligado?: boolean; rotulo?: string }) {
  return (
    <div className="inline-flex h-9 items-center rounded-full ring-1 ring-line-2">
      <button className="grid size-9 place-items-center rounded-full hover:bg-snow disabled:opacity-40" aria-label={rotulo ? `Diminuir ${rotulo}` : "Diminuir"} disabled={desligado || valor <= 1} onClick={() => onChange(valor - 1)}>
        <Icon name="minus" className="size-4" />
      </button>
      <span className="w-6 text-center text-sm font-semibold tabular" aria-live="polite">
        {valor}
      </span>
      <button className="grid size-9 place-items-center rounded-full hover:bg-snow disabled:opacity-40" aria-label={rotulo ? `Aumentar ${rotulo}` : "Aumentar"} disabled={desligado || valor >= max} onClick={() => onChange(valor + 1)}>
        <Icon name="plus" className="size-4" />
      </button>
    </div>
  );
}
