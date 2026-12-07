"use client";

import Link from "next/link";
import { useState } from "react";
import { reais } from "@/lib/format";
import * as acoes from "@/modules/pedidos/acoes-loja";
import { Icon } from "@/ui/icons";
import { useCarrinho } from "@/ui/loja/carrinho";
import { CupomCampo, mascaraCep, OpcoesFrete, ResumoValores } from "@/ui/loja/checkout-partes";
import { AvisoRemovidos, BarraFreteGratis, LinhaItem } from "@/ui/loja/mini-carrinho";

export default function CarrinhoPage() {
  const { visao, receber } = useCarrinho();
  const [cep, setCep] = useState<string | null>(null);
  const [erroCep, setErroCep] = useState<string | null>(null);
  const [calculando, setCalculando] = useState(false);

  if (!visao)
    return (
      <div className="container-loja pt-8" aria-busy>
        <h1 className="text-3xl font-bold tracking-tight">Carrinho</h1>
        <div className="mt-6 h-40 animate-pulse rounded-[28px] bg-snow" />
      </div>
    );

  const calcular = async (e: React.FormEvent) => {
    e.preventDefault();
    setCalculando(true);
    try {
      const r = await acoes.calcularFrete(cep ?? visao.cep ?? "");
      receber(r.visao);
      setErroCep(r.ok ? null : (r.erro ?? null));
    } catch {
      setErroCep("Não conseguimos calcular agora.");
    } finally {
      setCalculando(false);
    }
  };

  return (
    <div className="container-loja pt-8">
      <h1 className="text-3xl font-bold tracking-tight">Carrinho</h1>
      {visao.itens.length === 0 ? (
        <div className="mt-8 space-y-4">
          <AvisoRemovidos n={visao.removidos} />
          <div className="rounded-[28px] bg-snow p-12 text-center">
            <p className="font-semibold">Seu carrinho está vazio.</p>
            <Link href="/c/bicicletas" className="mt-4 inline-flex rounded-full bg-ink px-5 py-2.5 font-semibold text-white">
              Ver bikes
            </Link>
          </div>
        </div>
      ) : (
        <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_380px]">
          <div className="space-y-4">
            <AvisoRemovidos n={visao.removidos} />
            <ul className="divide-y divide-line rounded-[28px] ring-1 ring-line">
              {visao.itens.map((i) => (
                <li key={i.variacaoId} className="p-4 md:p-5">
                  <LinhaItem i={i} grande />
                </li>
              ))}
            </ul>
          </div>
          <aside className="space-y-3 lg:sticky lg:top-[150px] lg:self-start">
            <BarraFreteGratis fg={visao.freteGratis} />
            <div className="space-y-4 rounded-[28px] bg-snow p-5">
              <form onSubmit={calcular}>
                <label htmlFor="cep-carrinho" className="mb-1.5 flex items-center gap-2 text-sm font-semibold">
                  <Icon name="truck" className="size-4" /> Frete e prazo
                </label>
                <div className="flex gap-2">
                  <input
                    id="cep-carrinho"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    value={cep ?? visao.cep ?? ""}
                    onChange={(e) => setCep(mascaraCep(e.target.value))}
                    placeholder="Seu CEP"
                    className="h-11 min-w-0 flex-1 rounded-full bg-white px-4 text-sm ring-1 ring-line-2 outline-none focus:ring-2 focus:ring-ink"
                  />
                  <button disabled={calculando} className="h-11 rounded-full bg-ink px-4 text-sm font-semibold text-white disabled:opacity-60">
                    {calculando ? "…" : "Calcular"}
                  </button>
                </div>
                {erroCep && (
                  <p role="alert" className="mt-1.5 pl-4 text-xs font-semibold text-danger">
                    {erroCep}
                  </p>
                )}
              </form>
              {visao.frete && <OpcoesFrete opcoes={visao.frete} />}
              <CupomCampo visao={visao} />
              <ResumoValores visao={visao} freteDefinido={false} />
              <p className="text-sm text-muted">
                ou <strong className="text-ok">{reais(visao.porForma.pix)} no Pix</strong>
                {visao.opcoesParcelas.length > 1 && (
                  <>
                    {" "}
                    · em até {visao.opcoesParcelas.length}x de {reais(visao.opcoesParcelas.at(-1)!.valorCentavos)} sem juros
                  </>
                )}
              </p>
              {visao.bloqueio && visao.itens.length > 0 && (
                <p role="alert" className="text-sm font-semibold text-danger">
                  {visao.bloqueio}
                </p>
              )}
              <Link
                href="/checkout"
                aria-disabled={!!visao.bloqueio}
                onClick={(e) => visao.bloqueio && e.preventDefault()}
                className="flex h-12 items-center justify-center rounded-full bg-red font-semibold text-white hover:bg-red-600 aria-disabled:opacity-50"
              >
                Finalizar compra
              </Link>
              <Link href="/" className="flex h-11 items-center justify-center rounded-full bg-white font-semibold ring-1 ring-line-2">
                Continuar comprando
              </Link>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
