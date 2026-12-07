"use client";

/*
 * Chargebacks e fraudes confirmadas (Passo 21). Registrar com "bloquear" põe todos os dados do
 * pedido na lista e refaz a nota dos pedidos ligados. Tudo auditado.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { reais } from "@/lib/format";
import * as acoes from "@/modules/antifraude/acoes-painel";
import { ROTULO_CHARGEBACK, ROTULO_SITUACAO, SITUACOES_CHARGEBACK, TIPOS_CHARGEBACK, type ChargebackTipo, type SituacaoChargeback } from "@/modules/antifraude/decisao";
import type { ChargebackLista } from "@/modules/antifraude/repositorio";
import { Icon } from "@/ui/icons";
import { useAviso } from "@/ui/painel/controles";
import { Botao, Card, Chip, plural } from "@/ui/painel/ui";

const data = (d: Date | string) => new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const hojeIso = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

/** "1.234,56" ou "1234,5" → centavos; null se não for valor. */
function centavos(t: string): number | null {
  const limpo = t.trim().replace(/^R\$\s*/, "").replace(/\./g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(limpo)) return null;
  return Math.round(Number(limpo) * 100);
}

export function Chargebacks({ lista }: { lista: ChargebackLista[] }) {
  const [novo, setNovo] = useState(false);
  const router = useRouter();
  const { avisar, aviso } = useAviso();
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
      <Card
        titulo="Chargebacks e fraudes confirmadas"
        ferramentas={
          <Botao tom="ink" onClick={() => setNovo(true)}>
            <Icon name="plus" className="size-4" /> Registrar
          </Botao>
        }
        className="overflow-hidden"
      >
        <div className="-mx-4 overflow-x-auto">
          <table className="tabela min-w-[760px]">
            <thead>
              <tr>
                <th>Pedido</th>
                <th>Avisado em</th>
                <th className="text-right">Valor</th>
                <th>Motivo</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 && (
                <tr>
                  <td colSpan={5} className="text-center text-muted">
                    Nenhum chargeback ou fraude registrado.
                  </td>
                </tr>
              )}
              {lista.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link href={`/admin/pedidos?q=${c.numero}&pedido=${c.numero}`} className="font-semibold hover:underline">
                      #{c.numero}
                    </Link>
                    <span className="block text-xs text-muted">
                      {c.nome} · {ROTULO_CHARGEBACK[c.tipo as ChargebackTipo]}
                    </span>
                  </td>
                  <td className="tabular">{data(c.recebidoEm)}</td>
                  <td className="text-right font-semibold tabular">{reais(c.valorCentavos)}</td>
                  <td>
                    {c.motivo}
                    <span className="block text-xs text-muted">
                      por {c.quem}
                      {c.bloqueouDados && " · dados bloqueados"}
                    </span>
                  </td>
                  <td>
                    {c.tipo === "chargeback" ? (
                      <select
                        aria-label={`Situação do chargeback do pedido #${c.numero}`}
                        defaultValue={c.situacao ?? "em_disputa"}
                        className="campo h-9 rounded-full px-3 text-sm"
                        onChange={async (e) => {
                          const r = await acoes.mudarSituacaoChargeback(c.id, e.target.value);
                          avisar(r.ok ? "Situação atualizada. Registrado na auditoria." : r.erro);
                          router.refresh();
                        }}
                      >
                        {SITUACOES_CHARGEBACK.map((s) => (
                          <option key={s} value={s}>
                            {ROTULO_SITUACAO[s]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Chip tom="red">Fraude confirmada</Chip>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card titulo="O que acontece ao registrar" tom="red">
        <ol className="space-y-2.5 text-sm">
          {[
            "Com \"bloquear os dados\", CPF, e-mail, telefone, endereços e aparelho do pedido vão para a lista de bloqueio",
            "Todo pedido ligado a esses dados que ainda não saiu tem a nota refeita; quem ainda não pagou é barrado",
            "As regras que deixaram o pedido passar aparecem no Relatório",
            "Sem 3DS, o prejuízo do chargeback é da loja; com 3DS, a responsabilidade vai para o banco",
          ].map((t, i) => (
            <li key={t} className="flex gap-2">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-xs font-bold text-white">{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
      </Card>
      {novo && (
        <NovoChargeback
          fechar={() => setNovo(false)}
          feito={(m) => {
            setNovo(false);
            avisar(m);
            router.refresh();
          }}
        />
      )}
      {aviso}
    </div>
  );
}

function NovoChargeback({ fechar, feito }: { fechar: () => void; feito: (m: string) => void }) {
  const [tipo, setTipo] = useState<ChargebackTipo>("chargeback");
  const [numero, setNumero] = useState("");
  const [valor, setValor] = useState("");
  const [recebidoEm, setRecebidoEm] = useState(hojeIso);
  const [situacao, setSituacao] = useState<SituacaoChargeback>("em_disputa");
  const [motivo, setMotivo] = useState("");
  const [bloquear, setBloquear] = useState(true);
  const [erro, setErro] = useState("");
  const [ocupado, iniciar] = useTransition();
  const enviar = () => {
    const v = centavos(valor);
    if (v === null || v <= 0) return setErro("Informe o valor (ex.: 1.299,90).");
    iniciar(async () => {
      const r = await acoes.registrarChargeback({ numero: numero.replace(/\D/g, ""), tipo, valorCentavos: v, motivo, recebidoEm, situacao: tipo === "chargeback" ? situacao : null, bloquear }).catch((e: unknown) => ({ ok: false as const, erro: e instanceof Error ? e.message : "Não foi possível salvar." }));
      if (!r.ok) return setErro(r.erro);
      feito(`${ROTULO_CHARGEBACK[tipo]} registrado.${bloquear ? ` ${plural(r.incluidos, "dado foi", "dados foram")} para a lista de bloqueio${r.reavaliados ? `; ${plural(r.reavaliados, "pedido ligado reavaliado", "pedidos ligados reavaliados")}` : ""}.` : ""}`);
    });
  };
  return (
    <div role="dialog" aria-modal="true" aria-label="Registrar chargeback ou fraude" className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onKeyDown={(e) => e.key === "Escape" && fechar()}>
      <div className="w-full max-w-md rounded-[22px] bg-white p-5 shadow-xl">
        <h2 className="text-lg font-bold">Registrar chargeback ou fraude</h2>
        <fieldset className="mt-3 flex gap-2">
          <legend className="sr-only">Tipo</legend>
          {TIPOS_CHARGEBACK.map((t) => (
            <label key={t} className={`inline-flex h-9 cursor-pointer items-center rounded-full px-3.5 text-sm font-semibold ring-1 ${tipo === t ? "bg-ink text-white ring-ink" : "ring-black/10"}`}>
              <input type="radio" name="tipo-cb" value={t} checked={tipo === t} onChange={() => setTipo(t)} className="sr-only" />
              {ROTULO_CHARGEBACK[t]}
            </label>
          ))}
        </fieldset>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="text-sm font-semibold">
            Pedido nº
            <input autoFocus inputMode="numeric" value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="100001" className="campo mt-1 h-11 w-full rounded-xl px-3 font-normal" />
          </label>
          <label className="text-sm font-semibold">
            Valor (R$)
            <input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" className="campo mt-1 h-11 w-full rounded-xl px-3 font-normal" />
          </label>
          <label className="text-sm font-semibold">
            Avisado em
            <input type="date" value={recebidoEm} max={hojeIso()} onChange={(e) => setRecebidoEm(e.target.value)} className="campo mt-1 h-11 w-full rounded-xl px-3 font-normal" />
          </label>
          {tipo === "chargeback" && (
            <label className="text-sm font-semibold">
              Situação
              <select value={situacao} onChange={(e) => setSituacao(e.target.value as SituacaoChargeback)} className="campo mt-1 h-11 w-full rounded-xl px-3 font-normal">
                {SITUACOES_CHARGEBACK.map((s) => (
                  <option key={s} value={s}>
                    {ROTULO_SITUACAO[s]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <label className="mt-3 block text-sm font-semibold">
          Motivo
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder={tipo === "chargeback" ? "Ex.: titular não reconhece a compra" : "Ex.: cliente avisou que o cartão foi clonado"} className="campo mt-1 h-11 w-full rounded-xl px-3 font-normal" />
        </label>
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input type="checkbox" checked={bloquear} onChange={(e) => setBloquear(e.target.checked)} className="mt-0.5 size-4" />
          <span>
            <strong>Bloquear os dados do pedido</strong>
            <span className="block text-xs text-muted">Desmarque se foi desacordo comercial (ex.: produto não chegou), não fraude.</span>
          </span>
        </label>
        {erro && (
          <p className="mt-2 text-sm text-danger" role="alert">
            {erro}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Botao tom="ghost" onClick={fechar}>
            Cancelar
          </Botao>
          <Botao tom="perigo" onClick={enviar} disabled={ocupado}>
            {ocupado ? "Salvando…" : "Registrar"}
          </Botao>
        </div>
      </div>
    </div>
  );
}
