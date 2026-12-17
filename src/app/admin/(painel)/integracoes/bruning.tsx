"use client";

/* Integração com a Bruning (Passo 11): saúde da sincronização, vendas com erro e o log de chamadas. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cn, numero } from "@/lib/format";
import * as acoes from "@/modules/erp-bruning/acoes";
import type { PainelBruning } from "@/modules/erp-bruning/repositorio";
import { rotuloTabela } from "@/modules/erp-bruning/produtos";
import { ROTULO_SITUACAO_ERP, type SituacaoErp } from "@/modules/erp-bruning/venda";
import { Icon } from "@/ui/icons";
import { useAviso } from "@/ui/painel/controles";
import { Botao, Card, Chip, Vazio, type Tom } from "@/ui/painel/ui";

const dataHora = (d: Date | string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const OPERACAO = { produtos: "Produtos e estoque", venda: "Envio de venda", consulta: "Situação da venda" } as Record<string, string>;
const RESULTADO: Record<string, { tom: Tom; rotulo: string }> = { ok: { tom: "ok", rotulo: "Ok" }, aviso: { tom: "warn", rotulo: "Aviso" }, erro: { tom: "red", rotulo: "Erro" } };
const TOM_FILA: Record<SituacaoErp, Tom> = { pendente: "info", enviado: "neutro", emitida: "ok", cancelada: "warn", erro: "red" };

export function SaudeBruning({ p }: { p: PainelBruning }) {
  const router = useRouter();
  const [pendente, comecar] = useTransition();
  const { avisar, aviso } = useAviso();
  const [erro, setErro] = useState("");

  const sincronizar = () =>
    comecar(async () => {
      setErro("");
      const r = await acoes.sincronizarProdutos();
      if (!r.ok) return setErro(r.erro);
      avisar(`Bruning lida: ${numero(r.lidos)} itens, ${r.atualizados} variações e ${r.precos} preços atualizados, ${r.criados} produtos novos`);
      router.refresh();
    });

  const situacao = !p.config.configurado
    ? { tom: "apagado" as Tom, texto: "Não configurada", detalhe: "Falta o token da Bruning (BRUNING_TOKEN) no servidor." }
    : p.ultima?.resultado === "erro"
      ? { tom: "red" as Tom, texto: "Erro na última leitura", detalhe: p.ultima.mensagem }
      : p.parada
        ? { tom: "warn" as Tom, texto: "Sincronização parada", detalhe: p.ultimaOk ? `Última leitura certa em ${dataHora(p.ultimaOk)}.` : "Ainda não houve leitura certa." }
        : { tom: "ok" as Tom, texto: "Sincronizando", detalhe: p.ultima ? `${dataHora(p.ultima.quando)}: ${p.ultima.mensagem}` : "" };

  return (
    <Card titulo="ERP Bruning" ferramentas={<Chip tom={situacao.tom}>{situacao.texto}</Chip>}>
      {aviso}
      <p className="text-sm text-ink-2">{situacao.detalhe}</p>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <div className="tile p-3">
          <dt className="text-xs text-muted">Leitura de produtos</dt>
          <dd className="font-semibold">a cada {p.config.intervaloMin} min · preço {rotuloTabela(p.config.tabela)}</dd>
        </div>
        <div className="tile p-3">
          <dt className="text-xs text-muted">Envio das vendas</dt>
          <dd className="font-semibold">{p.config.enviarPedidos ? "Ligado" : "Desligado (BRUNING_ENVIAR_PEDIDOS)"}</dd>
        </div>
        <div className="tile p-3">
          <dt className="text-xs text-muted">Variações ligadas à Bruning</dt>
          <dd className="font-semibold">{numero(p.ligados)}</dd>
        </div>
        <div className="tile p-3">
          <dt className="text-xs text-muted">Vindos da Bruning em rascunho</dt>
          <dd className="font-semibold">
            {p.rascunhos ? (
              <Link href="/admin/catalogo?status=rascunho" className="underline-offset-2 hover:underline">
                {numero(p.rascunhos)} para completar
              </Link>
            ) : (
              "0"
            )}
          </dd>
        </div>
      </dl>
      {p.ultima && p.ultima.avisos.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold">Avisos da última leitura ({p.ultima.avisos.length})</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-2">
            {p.ultima.avisos.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Botao onClick={sincronizar} disabled={pendente || !p.config.configurado}>
          <Icon name="sync" className="size-4" /> {pendente ? "Lendo a Bruning…" : "Sincronizar produtos agora"}
        </Botao>
        {(Object.keys(ROTULO_SITUACAO_ERP) as SituacaoErp[])
          .filter((s) => p.fila[s])
          .map((s) => (
            <Chip key={s} tom={TOM_FILA[s]}>
              {ROTULO_SITUACAO_ERP[s]}: {numero(p.fila[s]!)}
            </Chip>
          ))}
      </div>
      {erro && (
        <p className="mt-2 text-sm text-danger" role="alert">
          {erro}
        </p>
      )}
      <p className="mt-3 text-xs text-muted">
        A loja lê da Bruning preço, estoque, ativo e custo; produto novo entra em rascunho para a equipe completar fotos, descrição e categoria. Pedido pago e aprovado no antifraude vai como venda; quando a venda é finalizada na Bruning, o pedido passa a
        Faturado.
      </p>
    </Card>
  );
}

export function VendasComErro({ itens }: { itens: PainelBruning["comErro"] }) {
  const router = useRouter();
  const [pendente, comecar] = useTransition();
  const [qual, setQual] = useState("");
  const { avisar, aviso } = useAviso();
  const [erro, setErro] = useState("");
  if (!itens.length) return null;
  const reenviar = (id: string, numeroPedido: number) =>
    comecar(async () => {
      setQual(id);
      setErro("");
      const r = await acoes.reenviarVenda(id);
      setQual("");
      if (!r.ok) return setErro(`Pedido #${numeroPedido}: ${r.erro}`);
      avisar(`Pedido #${numeroPedido} enviado para a Bruning`);
      router.refresh();
    });
  return (
    <Card titulo="Vendas que não entraram na Bruning" tom="red" className="mt-4 overflow-hidden">
      {aviso}
      {erro && (
        <p className="mb-3 text-sm text-danger" role="alert">
          {erro}
        </p>
      )}
      <div className="-mx-4 overflow-x-auto">
        <table className="tabela min-w-[720px]">
          <thead>
            <tr>
              <th>Pedido</th>
              <th>Erro</th>
              <th>Tentativas</th>
              <th>Próxima tentativa</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {itens.map((c) => (
              <tr key={c.pedidoId}>
                <td>
                  <Link href={`/admin/pedidos?pedido=${c.numero}`} className="font-bold hover:underline">
                    #{c.numero}
                  </Link>
                </td>
                <td className="max-w-[380px] text-sm">{c.ultimoErro}</td>
                <td className="tabular">{c.tentativas}</td>
                <td className="text-sm">{c.proximaTentativa ? dataHora(c.proximaTentativa) : "Só reenviando"}</td>
                <td className="text-right">
                  <Botao tamanho="card" onClick={() => reenviar(c.pedidoId, c.numero)} disabled={pendente}>
                    {qual === c.pedidoId ? "Enviando…" : "Reenviar"}
                  </Botao>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function LogBruning({ log }: { log: PainelBruning["log"] }) {
  const [soErros, setSoErros] = useState(false);
  const lista = soErros ? log.filter((l) => l.resultado !== "ok") : log;
  return (
    <Card
      titulo="Log da integração Bruning"
      className="mt-4 overflow-hidden"
      ferramentas={
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={soErros} onChange={(e) => setSoErros(e.target.checked)} className="size-4" /> Só erros e avisos
        </label>
      }
    >
      <p className="-mt-1 mb-3 text-sm text-muted">Cada leitura e cada envio, com o resultado. Sem token e sem dados de cliente. Mostra as 100 últimas.</p>
      {lista.length === 0 ? (
        <Vazio icone="sync" titulo="Nenhuma chamada registrada" texto={log.length ? "Nenhum erro ou aviso nas últimas chamadas." : "Quando a integração estiver configurada, cada leitura e cada envio aparece aqui."} />
      ) : (
        <div className="-mx-4 overflow-x-auto">
          <table className="tabela min-w-[760px]">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Operação</th>
                <th>Resultado</th>
                <th>Detalhe</th>
                <th>Quem</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((l) => (
                <tr key={l.id} className={cn(l.resultado === "erro" && "bg-danger-50/60")}>
                  <td className="tabular whitespace-nowrap">{dataHora(l.criadoEm)}</td>
                  <td className="whitespace-nowrap">{OPERACAO[l.operacao] ?? l.operacao}</td>
                  <td>
                    <Chip tom={RESULTADO[l.resultado]?.tom ?? "neutro"}>{RESULTADO[l.resultado]?.rotulo ?? l.resultado}</Chip>
                  </td>
                  <td className="max-w-[440px] text-sm">
                    {l.mensagem}
                    {l.ms !== null && <span className="text-xs text-muted"> · {(l.ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s</span>}
                  </td>
                  <td className="text-sm">{l.quem}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
