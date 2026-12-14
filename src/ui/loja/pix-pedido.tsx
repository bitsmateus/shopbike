"use client";

/*
 * Pix na página do pedido (Passo 18). Ao abrir, pede o QR ao servidor (o que ainda vale ou um novo,
 * gerado na Rede) e confere a cada 4 s se foi pago. Pago → a página recarrega e mostra o pedido confirmado.
 * QR vencido sem pagamento → oferece gerar outro, enquanto a reserva do pedido durar.
 */
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { reais } from "@/lib/format";
import { conferirPixNaLoja, gerarPixNaLoja, type PixNaLoja } from "@/modules/pagamentos/acoes-loja";
import { Icon } from "@/ui/icons";

type Qr = Extract<PixNaLoja, { copiaECola: string }>;

const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export function PixPedido({ token }: { token: string }) {
  const router = useRouter();
  const [qr, setQr] = useState<Qr | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [vencido, setVencido] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [gerando, comecar] = useTransition();

  const aplicar = (r: PixNaLoja) => {
    if (!r.ok) return setErro(r.erro);
    if ("pago" in r) return router.refresh();
    setErro(null);
    setVencido(false);
    setQr(r);
  };
  const gerar = () => {
    setErro(null);
    comecar(async () => aplicar(await gerarPixNaLoja(token)));
  };

  // ao abrir: o QR que ainda vale ou um novo
  useEffect(() => {
    let ativo = true;
    comecar(async () => {
      const r = await gerarPixNaLoja(token);
      if (ativo) aplicar(r);
    });
    return () => {
      ativo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao abrir a página
  }, [token]);

  // com o QR na tela: confere o pagamento a cada 4 s
  useEffect(() => {
    if (!qr || vencido) return;
    let ativo = true;
    const t = setInterval(async () => {
      const s = await conferirPixNaLoja(token);
      if (!ativo) return;
      if (s === "pago") router.refresh();
      else if (s === "vencido") setVencido(true);
    }, 4_000);
    return () => {
      ativo = false;
      clearInterval(t);
    };
  }, [qr, vencido, token, router]);

  async function copiar() {
    if (!qr) return;
    try {
      await navigator.clipboard.writeText(qr.copiaECola);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 3_000);
    } catch {
      setErro("Não deu para copiar. Selecione o código e copie.");
    }
  }

  return (
    <div className="mt-6 space-y-4">
      {qr && !vencido && (
        <>
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start sm:gap-6">
            {/* eslint-disable-next-line @next/next/no-img-element -- imagem gerada na hora (data URL) */}
            <img src={qr.imagem} alt="QR Code do Pix para pagar o pedido" width={200} height={200} className="size-[200px] rounded-2xl ring-1 ring-line" />
            <ol className="space-y-2 text-sm text-ink-2">
              <li>1. Abra o app do seu banco e escolha pagar com Pix.</li>
              <li>2. Leia o QR Code ou use o Pix copia e cola.</li>
              <li>3. Confira o valor de <strong className="text-ink">{reais(qr.valorCentavos)}</strong> e confirme.</li>
              <li className="flex items-center gap-1.5 font-semibold text-warn">
                <Icon name="clock" className="size-3.5" /> Pague até {hora(qr.venceEm)}
              </li>
            </ol>
          </div>
          <div>
            <label htmlFor="pix-copia" className="text-sm font-semibold">
              Pix copia e cola
            </label>
            <div className="mt-1.5 flex gap-2">
              <input id="pix-copia" readOnly value={qr.copiaECola} onFocus={(e) => e.currentTarget.select()} className="h-12 min-w-0 flex-1 rounded-2xl bg-snow px-4 text-sm ring-1 ring-line focus:outline-none focus-visible:ring-2 focus-visible:ring-ink" />
              <button type="button" onClick={copiar} className="h-12 shrink-0 rounded-full bg-red px-5 text-sm font-semibold text-white transition hover:bg-red-600">
                {copiado ? "Copiado!" : "Copiar"}
              </button>
            </div>
          </div>
          <p className="flex items-center gap-2 text-sm text-muted" role="status" aria-live="polite">
            <span className="size-2 animate-pulse rounded-full bg-warn" aria-hidden="true" /> Aguardando o pagamento. Esta página atualiza sozinha.
          </p>
        </>
      )}
      {vencido && (
        <div className="rounded-2xl bg-snow p-4 text-sm" role="status">
          <p className="font-semibold">O QR Code venceu sem pagamento.</p>
          <button type="button" onClick={gerar} disabled={gerando} className="mt-3 h-11 rounded-full bg-red px-5 font-semibold text-white transition hover:bg-red-600 disabled:opacity-60">
            {gerando ? "Gerando…" : "Gerar outro QR Code"}
          </button>
        </div>
      )}
      {!qr && gerando && <p className="text-sm text-muted">Gerando o QR Code do Pix…</p>}
      {erro && (
        <div className="space-y-3">
          <p className="rounded-2xl bg-danger-50 p-3 text-sm font-semibold text-danger" role="alert">
            {erro}
          </p>
          {!qr && (
            <button type="button" onClick={gerar} disabled={gerando} className="h-11 rounded-full bg-ink px-5 text-sm font-semibold text-white disabled:opacity-60">
              Tentar de novo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
