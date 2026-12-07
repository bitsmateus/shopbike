"use client";

/*
 * Chargebacks e relatório do antifraude: ainda sem fonte no banco, mostram as telas vazias.
 * TODO(roteiro): entram com a fila de revisão real, no Passo 21 (docs/ROTEIRO.md).
 */
import { reais } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { Botao, Card, Chip } from "@/ui/painel/ui";

export function AvisoPrototipo() {
  return (
    <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-warn-50 px-3 py-1.5 text-sm font-semibold text-warn">
      <Icon name="info" className="size-4" /> Esta aba passa a registrar dados com a fila de revisão (Passo 21).
    </p>
  );
}

function Num({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="text-lg font-bold tabular">{v}</dd>
    </div>
  );
}

export function Chargebacks() {
  // valor em centavos
  const lista: { pedido: string; data: string; valor: number; motivo: string; status: "Perdido" | "Em disputa" | "Contestado com sucesso"; origem: string }[] = [];
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
      <Card titulo="Chargebacks e fraudes confirmadas" ferramentas={<Botao tom="ink"><Icon name="plus" className="size-4" /> Registrar chargeback</Botao>} className="overflow-hidden">
        <div className="-mx-4 overflow-x-auto">
          <table className="tabela min-w-[760px]">
            <thead>
              <tr>
                <th>Pedido</th>
                <th>Data</th>
                <th className="text-right">Valor</th>
                <th>Motivo</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 && (
                <tr>
                  <td colSpan={5} className="text-center text-muted">
                    Nenhum chargeback registrado.
                  </td>
                </tr>
              )}
              {lista.map((c) => (
                <tr key={c.pedido}>
                  <td>
                    <span className="font-semibold">#{c.pedido}</span>
                    <span className="block text-xs text-muted">{c.origem}</span>
                  </td>
                  <td className="tabular">{c.data}</td>
                  <td className="text-right font-semibold tabular">{reais(c.valor)}</td>
                  <td>{c.motivo}</td>
                  <td>
                    <Chip tom={c.status === "Perdido" ? "red" : c.status === "Em disputa" ? "warn" : "ok"}>{c.status}</Chip>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card titulo="O que acontece ao marcar fraude" tom="red">
        <ol className="space-y-2.5 text-sm">
          {["CPF, e-mail, telefone, endereço, cartão e aparelho do pedido vão para a lista de bloqueio", "Todo pedido ligado a esses dados trava na hora", "A regra que deixou passar aparece no relatório", "Sem 3DS, o prejuízo é da loja; com 3DS, a responsabilidade vai para o banco"].map((t, i) => (
            <li key={t} className="flex gap-2">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-xs font-bold text-white">{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

export function Relatorio() {
  // percentuais por semana (aprovado sozinho, revisão, bloqueado)
  const semanas: { s: string; aprov: number; rev: number; bloq: number }[] = [];
  // [regra, disparos (30d), fraudes confirmadas]
  const regras: [string, number, number][] = [];
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card titulo="Decisões por semana (%)">
        {semanas.length === 0 && <p className="text-sm text-muted">Nenhuma decisão registrada ainda.</p>}
        <ul className="space-y-3">
          {semanas.map((w) => (
            <li key={w.s} className="flex items-center gap-3 text-sm">
              <span className="w-12 text-muted tabular">{w.s}</span>
              <div className="flex h-5 flex-1 overflow-hidden rounded-full">
                <span className="bg-ok" style={{ width: `${w.aprov}%` }} />
                <span className="bg-warn-400" style={{ width: `${w.rev}%` }} />
                <span className="bg-danger" style={{ width: `${w.bloq}%` }} />
              </div>
              <span className="w-10 text-right font-semibold tabular">{w.aprov}%</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex gap-4 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-ok" /> Aprovado sozinho</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-warn-400" /> Revisão</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-danger" /> Bloqueado</span>
        </div>
      </Card>
      <Card titulo="Indicadores (30 dias)">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Num k="Pedidos analisados" v="0" />
          <Num k="Revisões manuais" v="0" />
          <Num k="Tempo médio de revisão" v="—" />
          <Num k="Aprovados na revisão" v="—" />
          <Num k="Pedidos com 3DS" v="—" />
          <Num k="Chargebacks" v="0" />
        </dl>
      </Card>
      <Card titulo="Regras que mais pegaram fraude" className="xl:col-span-2 overflow-hidden">
        <div className="-mx-4 overflow-x-auto">
          <table className="tabela min-w-[600px]">
            <thead>
              <tr>
                <th>Regra</th>
                <th className="text-right">Disparos (30d)</th>
                <th className="text-right">Fraudes confirmadas</th>
              </tr>
            </thead>
            <tbody>
              {regras.length === 0 && (
                <tr>
                  <td colSpan={3} className="text-center text-muted">
                    Nenhuma fraude confirmada.
                  </td>
                </tr>
              )}
              {regras.map(([r, n, f]) => (
                <tr key={r}>
                  <td className="font-medium">{r}</td>
                  <td className="text-right tabular">{n}</td>
                  <td className="text-right font-semibold tabular">{f}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
