"use client";

/*
 * Pagamento com cartão na página do pedido (Passo 17). O cartão vai direto para a ação do servidor,
 * que o leva à Rede em memória; aqui ele vive só no estado do formulário e é apagado ao enviar.
 * Com 3DS, o cliente segue para a página do banco e volta para esta mesma tela.
 */
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { reais } from "@/lib/format";
import { pagarComCartaoNaLoja } from "@/modules/pagamentos/acoes-loja";
import { valorParcela } from "@/modules/precos/parcelamento";
import { Icon } from "@/ui/icons";
import { Campo } from "./pagamento";

type Props = {
  token: string;
  totalCentavos: number;
  parcelas: number;
  emCurso: boolean;
  tentativasRestantes: number;
  ultimaRecusa: string | null;
};

const so = (s: string, n: number) => s.replace(/\D/g, "").slice(0, n);

export function CartaoPedido({ token, totalCentavos, parcelas, emCurso, tentativasRestantes, ultimaRecusa }: Props) {
  const router = useRouter();
  const [numero, setNumero] = useState("");
  const [titular, setTitular] = useState("");
  const [validade, setValidade] = useState("");
  const [cvv, setCvv] = useState("");
  const [erro, setErro] = useState<string | null>(ultimaRecusa);
  const [indo, comecar] = useTransition();

  // esperando o banco ou a Rede: confere de novo a cada 5 s
  useEffect(() => {
    if (!emCurso) return;
    const t = setInterval(() => router.refresh(), 5_000);
    return () => clearInterval(t);
  }, [emCurso, router]);

  if (emCurso)
    return (
      <p className="mt-4 flex items-center gap-2 rounded-2xl bg-snow p-4 text-sm" role="status" aria-live="polite">
        <Icon name="clock" className="size-4 text-warn" /> Conferindo o pagamento com o banco. Esta página atualiza sozinha.
      </p>
    );
  if (tentativasRestantes <= 0)
    return <p className="mt-4 rounded-2xl bg-snow p-4 text-sm">{ultimaRecusa ?? "O pagamento não foi concluído."} Chegou o limite de tentativas neste pedido: fale com a gente no WhatsApp.</p>;

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    const [mes = "", ano = ""] = validade.split("/");
    const dados = { token, cartao: { numero, titular, mes, ano, cvv }, aparelho: { colorDepth: screen.colorDepth, screenHeight: screen.height, screenWidth: screen.width, timeZoneOffset: Math.round(new Date().getTimezoneOffset() / 60) } };
    setCvv("");
    comecar(async () => {
      const r = await pagarComCartaoNaLoja(dados);
      if (!r.ok) return setErro(r.erro);
      if (r.status === "autenticar") {
        window.location.assign(r.url);
        return;
      }
      setNumero("");
      setValidade("");
      router.refresh();
    });
  };

  const parcela = valorParcela(totalCentavos, parcelas);
  return (
    <form onSubmit={enviar} className="mt-5 space-y-3" aria-label="Pagar com cartão de crédito">
      <Campo
        label="Número do cartão"
        inputMode="numeric"
        autoComplete="cc-number"
        placeholder="0000 0000 0000 0000"
        required
        value={numero}
        onChange={(e) =>
          setNumero(
            so(e.target.value, 19)
              .replace(/(\d{4})(?=\d)/g, "$1 "),
          )
        }
      />
      <Campo label="Nome impresso no cartão" autoComplete="cc-name" placeholder="Como está no cartão" required maxLength={40} value={titular} onChange={(e) => setTitular(e.target.value)} />
      <div className="grid grid-cols-2 gap-3">
        <Campo
          label="Validade"
          autoComplete="cc-exp"
          placeholder="MM/AA"
          inputMode="numeric"
          required
          value={validade}
          onChange={(e) => {
            const d = so(e.target.value, 4);
            setValidade(d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d);
          }}
        />
        <Campo label="CVV" autoComplete="cc-csc" placeholder="123" inputMode="numeric" required value={cvv} onChange={(e) => setCvv(so(e.target.value, 4))} />
      </div>
      {erro && (
        <p className="rounded-2xl bg-danger-50 p-3 text-sm font-semibold text-danger" role="alert">
          {erro}
        </p>
      )}
      <button type="submit" disabled={indo} className="h-12 w-full rounded-full bg-red font-semibold text-white transition hover:bg-red-600 disabled:opacity-60">
        {indo ? "Processando…" : parcelas > 1 ? `Pagar ${parcelas}x de ${reais(parcela)}` : `Pagar ${reais(totalCentavos)}`}
      </button>
      <p className="flex items-center gap-1.5 text-xs text-muted">
        <Icon name="lock" className="size-3.5" /> Os dados do cartão vão direto para a Rede e não ficam salvos. Seu banco pode pedir uma confirmação no app.
      </p>
    </form>
  );
}
