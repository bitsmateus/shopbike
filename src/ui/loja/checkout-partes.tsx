"use client";

/* Partes do carrinho e do checkout: cupom e resumo de valores. Os números vêm prontos do servidor. */
import { useState } from "react";
import { cn, reais } from "@/lib/format";
import * as acoes from "@/modules/pedidos/acoes-loja";
import type { Escolha } from "@/modules/pedidos/repositorio";
import { useCarrinho, type VisaoCarrinho } from "./carrinho";

export function CupomCampo({ visao, escolha }: { visao: VisaoCarrinho; escolha?: Escolha }) {
  const { receber } = useCarrinho();
  const [codigo, setCodigo] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const c = visao.cupom;

  const rodar = async (fn: () => Promise<acoes.RespostaCarrinho>) => {
    setOcupado(true);
    try {
      const r = await fn();
      receber(r.visao);
      setMsg(r.ok ? null : (r.erro ?? null));
      if (r.ok) setCodigo("");
    } catch {
      setMsg("Não conseguimos falar com a loja. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  };

  const aplicar = () => {
    if (codigo.trim()) void rodar(() => acoes.aplicarCupom(codigo, escolha));
  };

  if (c && !c.automatico)
    return (
      <div className={cn("rounded-2xl p-3 text-sm ring-1", c.ok ? "bg-ok-50 ring-transparent" : "bg-warn-50 ring-transparent")}>
        <div className="flex items-center justify-between gap-2">
          <span>
            Cupom <strong className="font-mono">{c.codigo}</strong>
            {c.ok && (c.freteGratis ? " · frete grátis" : ` · − ${reais(c.descontoCentavos)}`)}
          </span>
          <button type="button" disabled={ocupado} onClick={() => rodar(() => acoes.tirarCupom(escolha))} className="text-xs font-semibold underline underline-offset-2">
            Remover
          </button>
        </div>
        {c.mensagem && (
          <p role="status" className={cn("mt-1 text-xs", c.ok ? "text-muted" : "font-semibold text-warn")}>
            {c.mensagem}
          </p>
        )}
      </div>
    );

  return (
    <>
    {c?.automatico && (
      <p role="status" className="mb-2 rounded-2xl bg-ok-50 p-3 text-sm">
        Cupom <strong className="font-mono">{c.codigo}</strong> aplicado automaticamente{c.freteGratis ? " · frete grátis" : ` · − ${reais(c.descontoCentavos)}`}
        {c.mensagem && <span className="mt-1 block text-xs text-muted">{c.mensagem}</span>}
      </p>
    )}
    {/* sem <form>: no checkout o campo fica dentro do formulário da compra (form dentro de form recarregava a página) */}
    <div>
      <div className="flex gap-2">
        <input
          value={codigo}
          onChange={(e) => setCodigo(e.target.value.toUpperCase())}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            aplicar();
          }}
          placeholder={c?.automatico ? "Tem outro cupom?" : "Cupom de desconto"}
          aria-label="Cupom de desconto"
          maxLength={30}
          className="h-11 min-w-0 flex-1 rounded-full bg-white px-4 text-sm ring-1 ring-line-2 outline-none focus:ring-2 focus:ring-ink"
        />
        <button type="button" disabled={ocupado} onClick={aplicar} className="h-11 rounded-full bg-ink px-4 text-sm font-semibold text-white disabled:opacity-60">
          Aplicar
        </button>
      </div>
      {msg && (
        <p role="alert" className="mt-1.5 pl-4 text-xs font-semibold text-danger">
          {msg}
        </p>
      )}
    </div>
    </>
  );
}

export function ResumoValores({ visao, freteDefinido }: { visao: VisaoCarrinho; freteDefinido: boolean }) {
  const t = visao.totais;
  return (
    <dl className="space-y-2 text-sm tabular">
      <div className="flex justify-between">
        <dt className="text-muted">Subtotal ({visao.quantidade === 1 ? "1 item" : `${visao.quantidade} itens`})</dt>
        <dd>{reais(t.subtotal)}</dd>
      </div>
      {t.descontoCupom > 0 && (
        <div className="flex justify-between text-ok">
          <dt>Cupom {visao.cupom?.codigo}</dt>
          <dd>− {reais(t.descontoCupom)}</dd>
        </div>
      )}
      {t.descontoPagamento > 0 && (
        <div className="flex justify-between text-ok">
          <dt>
            {t.descontoPagamentoPct}% {visao.forma === "pix" ? "no Pix" : "à vista no cartão"}
          </dt>
          <dd>− {reais(t.descontoPagamento)}</dd>
        </div>
      )}
      {visao.cupom?.ok && !t.cupomAplicado && <p className="text-xs text-muted">O cupom não soma com o desconto do Pix: ficou o maior, o do Pix.</p>}
      <div className="flex justify-between">
        <dt className="text-muted">Frete</dt>
        <dd className={cn(freteDefinido && t.frete === 0 && "text-ok")}>{!freteDefinido ? "a calcular" : t.frete === 0 ? "Grátis" : reais(t.frete)}</dd>
      </div>
      <div className="flex justify-between border-t border-line pt-3 text-lg font-bold">
        <dt>Total</dt>
        <dd>{reais(t.total)}</dd>
      </div>
    </dl>
  );
}

/** Opções de entrega para o CEP (no carrinho só mostra; no checkout escolhe). */
export function OpcoesFrete({ opcoes, escolhida, escolher }: { opcoes: NonNullable<VisaoCarrinho["frete"]>; escolhida?: string | null; escolher?: (id: string) => void }) {
  if (!opcoes.length)
    return (
      <p role="status" className="rounded-2xl bg-snow p-3 text-sm text-muted">
        Ainda não entregamos neste CEP pelo site. Fale com a gente no WhatsApp.
      </p>
    );
  if (!escolher)
    return (
      <ul className="divide-y divide-line text-sm">
        {opcoes.map((o) => (
          <li key={o.formaId} className="flex items-center justify-between gap-3 py-2.5">
            <span>
              <span className="font-medium">{o.nome}</span>
              <span className="block text-xs text-muted">{o.prazoTexto}</span>
            </span>
            <ValorFrete o={o} />
          </li>
        ))}
      </ul>
    );
  return (
    <div className="space-y-2" role="radiogroup" aria-label="Forma de entrega">
      {opcoes.map((o) => (
        <label key={o.formaId} className={cn("flex cursor-pointer items-center gap-3 rounded-2xl p-3.5 ring-1 transition", escolhida === o.formaId ? "ring-2 ring-ink" : "ring-line hover:ring-line-2")}>
          <input type="radio" name="frete" checked={escolhida === o.formaId} onChange={() => escolher(o.formaId)} className="size-4 accent-[var(--color-ink)]" />
          <span className="flex-1">
            <span className="block text-sm font-semibold">{o.nome}</span>
            <span className="text-xs text-muted">{o.prazoTexto}</span>
          </span>
          <ValorFrete o={o} />
        </label>
      ))}
    </div>
  );
}

function ValorFrete({ o }: { o: NonNullable<VisaoCarrinho["frete"]>[number] }) {
  if (o.valorCentavos > 0) return <span className="text-sm font-semibold tabular">{reais(o.valorCentavos)}</span>;
  return (
    <span className="text-right text-sm font-semibold text-ok">
      {o.valorCheioCentavos > 0 && <span className="block text-xs font-normal text-faint line-through tabular">{reais(o.valorCheioCentavos)}</span>}
      Grátis
    </span>
  );
}

export const mascaraCep = (v: string) =>
  v
    .replace(/\D/g, "")
    .slice(0, 8)
    .replace(/^(\d{5})(\d)/, "$1-$2");
