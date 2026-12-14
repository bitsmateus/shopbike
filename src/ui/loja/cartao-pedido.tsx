"use client";

/*
 * Pagamento com cartão na página do pedido (Passos 17 e 19). Os cartões vão direto para a ação do
 * servidor, que os leva à Rede em memória; aqui eles vivem só no estado do formulário e o CVV é
 * apagado ao enviar. Com 3DS, o cliente segue para a página do banco e volta para esta mesma tela;
 * com 2 cartões e 3DS nos dois, a volta do 1º oferece o banco do 2º. Pix + cartão: o cartão é autorizado
 * aqui e a página passa a mostrar o QR do resto.
 */
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cn, reais } from "@/lib/format";
import { dividirEmDoisCartoes, dividirPixECartao, PARTE_MINIMA_CENTAVOS } from "@/modules/pagamentos";
import { pagarComCartaoNaLoja, pagarComDoisCartoesNaLoja, pagarComPixECartaoNaLoja } from "@/modules/pagamentos/acoes-loja";
import { valorParcela } from "@/modules/precos/parcelamento";
import { Icon } from "@/ui/icons";
import { Campo } from "./pagamento";

type Props = {
  token: string;
  totalCentavos: number;
  parcelas: number;
  emCurso: boolean;
  /** 2 cartões: o 1º já voltou do banco, falta confirmar o outro */
  autenticar: { url: string; ordem: string; final: string } | null;
  doisCartoes: boolean;
  pixECartao: boolean;
  tentativasRestantes: number;
  ultimaRecusa: string | null;
};

type Modo = "um" | "dois" | "pix";
const ROTULO_MODO: Record<Modo, string> = { um: "1 cartão", dois: "2 cartões", pix: "Pix + cartão" };

type Dados = { numero: string; titular: string; validade: string; cvv: string };
const VAZIO: Dados = { numero: "", titular: "", validade: "", cvv: "" };

const so = (s: string, n: number) => s.replace(/\D/g, "").slice(0, n);
/** "150,00" ou "150" → 15000 centavos */
const centavosDe = (s: string) => {
  const [r = "", c = ""] = s.replace(/[^\d,]/g, "").split(",");
  return Number(r || 0) * 100 + Number((c + "00").slice(0, 2));
};
const paraEnvio = (d: Dados) => {
  const [mes = "", ano = ""] = d.validade.split("/");
  return { numero: d.numero, titular: d.titular, mes, ano, cvv: d.cvv };
};
const textoParcelas = (valor: number, parcelas: number) => (parcelas > 1 ? `${parcelas}x de ${reais(valorParcela(valor, parcelas))}` : `${reais(valor)} em 1x`);

export function CartaoPedido({ token, totalCentavos, parcelas, emCurso, autenticar, doisCartoes, pixECartao, tentativasRestantes, ultimaRecusa }: Props) {
  const router = useRouter();
  const cabe = totalCentavos >= 2 * PARTE_MINIMA_CENTAVOS;
  const modos: Modo[] = ["um", ...(cabe && doisCartoes ? (["dois"] as const) : []), ...(cabe && pixECartao ? (["pix"] as const) : [])];
  const [modo, setModo] = useState<Modo>("um");
  const dois = modo === "dois";
  const [c1, setC1] = useState<Dados>(VAZIO);
  const [c2, setC2] = useState<Dados>(VAZIO);
  const [primeira, setPrimeira] = useState(((Math.round(totalCentavos / 2) / 100).toFixed(2)).replace(".", ","));
  const [erro, setErro] = useState<string | null>(ultimaRecusa);
  const [indo, comecar] = useTransition();

  // esperando o banco ou a Rede: confere de novo a cada 5 s
  useEffect(() => {
    if (!emCurso) return;
    const t = setInterval(() => router.refresh(), 5_000);
    return () => clearInterval(t);
  }, [emCurso, router]);

  if (autenticar)
    return (
      <div className="mt-4 rounded-2xl bg-snow p-4 text-sm" role="status">
        <p>
          O outro cartão já foi autorizado. Falta o banco confirmar o {autenticar.ordem} cartão (final {autenticar.final}).
        </p>
        <a href={autenticar.url} className="mt-3 inline-flex h-11 items-center rounded-full bg-red px-6 font-semibold text-white hover:bg-red-600">
          Confirmar no banco
        </a>
        <p className="mt-2 text-xs text-muted">Se não confirmar em 20 minutos, a cobrança nos 2 cartões é desfeita e nada é cobrado.</p>
      </div>
    );
  if (emCurso)
    return (
      <p className="mt-4 flex items-center gap-2 rounded-2xl bg-snow p-4 text-sm" role="status" aria-live="polite">
        <Icon name="clock" className="size-4 text-warn" /> Conferindo o pagamento com o banco. Esta página atualiza sozinha.
      </p>
    );
  if (tentativasRestantes <= 0)
    return <p className="mt-4 rounded-2xl bg-snow p-4 text-sm">{ultimaRecusa ?? "O pagamento não foi concluído."} Chegou o limite de tentativas neste pedido: fale com a gente no WhatsApp.</p>;

  const divisao = dois ? dividirEmDoisCartoes(totalCentavos, centavosDe(primeira), parcelas) : null;
  const comPix = modo === "pix" ? dividirPixECartao(totalCentavos, centavosDe(primeira), parcelas) : null;

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    if (divisao && !divisao.ok) return setErro(divisao.erro);
    if (comPix && !comPix.ok) return setErro(comPix.erro);
    const aparelho = { colorDepth: screen.colorDepth, screenHeight: screen.height, screenWidth: screen.width, timeZoneOffset: Math.round(new Date().getTimezoneOffset() / 60) };
    const pedidoDois = dois ? { token, cartoes: [paraEnvio(c1), paraEnvio(c2)], primeiraCentavos: centavosDe(primeira), aparelho } : null;
    const pedidoUm = { token, cartao: paraEnvio(c1), aparelho };
    const pedidoPix = modo === "pix" ? { ...pedidoUm, cartaoCentavos: centavosDe(primeira) } : null;
    setC1((d) => ({ ...d, cvv: "" }));
    setC2((d) => ({ ...d, cvv: "" }));
    comecar(async () => {
      const r = pedidoDois ? await pagarComDoisCartoesNaLoja(pedidoDois) : pedidoPix ? await pagarComPixECartaoNaLoja(pedidoPix) : await pagarComCartaoNaLoja(pedidoUm);
      if (!r.ok) return setErro(r.erro);
      if (r.status === "autenticar") {
        window.location.assign(r.url);
        return;
      }
      setC1(VAZIO);
      setC2(VAZIO);
      router.refresh();
    });
  };

  const botao = dois ? "Pagar com os 2 cartões" : comPix ? "Pagar no cartão e seguir para o Pix" : parcelas > 1 ? `Pagar ${parcelas}x de ${reais(valorParcela(totalCentavos, parcelas))}` : `Pagar ${reais(totalCentavos)}`;
  return (
    <form onSubmit={enviar} className="mt-5 space-y-3" aria-label="Pagar com cartão de crédito">
      {modos.length > 1 && (
        <div role="radiogroup" aria-label="Como pagar" className={cn("grid gap-2", modos.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
          {modos.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={modo === m}
              onClick={() => setModo(m)}
              className={cn("rounded-full px-3 py-2 text-sm font-semibold ring-1 transition", modo === m ? "bg-white ring-2 ring-ink" : "bg-snow ring-transparent hover:ring-line-2")}
            >
              {ROTULO_MODO[m]}
            </button>
          ))}
        </div>
      )}

      {dois ? (
        <>
          <Campo label="Valor no 1º cartão (R$)" inputMode="decimal" required value={primeira} onChange={(e) => setPrimeira(e.target.value.replace(/[^\d,]/g, "").slice(0, 12))} />
          {divisao?.ok ? (
            <p className="text-xs text-muted">
              1º cartão: {textoParcelas(divisao.partes[0].valorCentavos, divisao.partes[0].parcelas)} · 2º cartão: {textoParcelas(divisao.partes[1].valorCentavos, divisao.partes[1].parcelas)}
            </p>
          ) : (
            divisao && <p className="text-xs font-semibold text-danger">{divisao.erro}</p>
          )}
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">1º cartão</legend>
            <CamposCartao dados={c1} mudar={setC1} />
          </fieldset>
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">2º cartão</legend>
            <CamposCartao dados={c2} mudar={setC2} />
          </fieldset>
        </>
      ) : comPix ? (
        <>
          <Campo label="Valor no cartão (R$)" inputMode="decimal" required value={primeira} onChange={(e) => setPrimeira(e.target.value.replace(/[^\d,]/g, "").slice(0, 12))} />
          {comPix.ok ? (
            <p className="text-xs text-muted">
              Cartão: {textoParcelas(comPix.cartao.valorCentavos, comPix.cartao.parcelas)} · Pix: {reais(comPix.pixCentavos)} (o QR Code aparece depois que o cartão for autorizado)
            </p>
          ) : (
            <p className="text-xs font-semibold text-danger">{comPix.erro}</p>
          )}
          <CamposCartao dados={c1} mudar={setC1} />
        </>
      ) : (
        <CamposCartao dados={c1} mudar={setC1} />
      )}

      {erro && (
        <p className="rounded-2xl bg-danger-50 p-3 text-sm font-semibold text-danger" role="alert">
          {erro}
        </p>
      )}
      <button type="submit" disabled={indo} className="h-12 w-full rounded-full bg-red font-semibold text-white transition hover:bg-red-600 disabled:opacity-60">
        {indo ? "Processando…" : botao}
      </button>
      <p className="flex items-center gap-1.5 text-xs text-muted">
        <Icon name="lock" className="size-3.5" /> Os dados do cartão vão direto para a Rede e não ficam salvos. Seu banco pode pedir uma confirmação no app.
      </p>
      {dois && <p className="text-xs text-muted">Se um dos cartões for recusado, a autorização do outro é cancelada e nada é cobrado.</p>}
      {comPix && <p className="text-xs text-muted">O cartão só é cobrado quando o Pix for pago. Se o Pix não for pago no prazo, a autorização do cartão é cancelada e nada é cobrado.</p>}
    </form>
  );
}

function CamposCartao({ dados, mudar }: { dados: Dados; mudar: (f: (d: Dados) => Dados) => void }) {
  const set = (k: keyof Dados, v: string) => mudar((d) => ({ ...d, [k]: v }));
  return (
    <>
      <Campo label="Número do cartão" inputMode="numeric" autoComplete="cc-number" placeholder="0000 0000 0000 0000" required value={dados.numero} onChange={(e) => set("numero", so(e.target.value, 19).replace(/(\d{4})(?=\d)/g, "$1 "))} />
      <Campo label="Nome impresso no cartão" autoComplete="cc-name" placeholder="Como está no cartão" required maxLength={40} value={dados.titular} onChange={(e) => set("titular", e.target.value)} />
      <div className="grid grid-cols-2 gap-3">
        <Campo
          label="Validade"
          autoComplete="cc-exp"
          placeholder="MM/AA"
          inputMode="numeric"
          required
          value={dados.validade}
          onChange={(e) => {
            const d = so(e.target.value, 4);
            set("validade", d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d);
          }}
        />
        <Campo label="CVV" autoComplete="cc-csc" placeholder="123" inputMode="numeric" required value={dados.cvv} onChange={(e) => set("cvv", so(e.target.value, 4))} />
      </div>
    </>
  );
}
