"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { StatusPedido as RotuloStatus } from "@/mock/operacao";
import { cn, reais } from "@/lib/format";
import type { Faixa } from "@/modules/antifraude";
import { podeCancelar, ROTULO_SIMULACAO, simulacaoDoStatus, ROTULO_FORMA, ROTULO_STATUS, STATUS_PEDIDO, type StatusPedido } from "@/modules/pedidos";
import * as acoesAntifraude from "@/modules/antifraude/acoes-painel";
import { ROTULO_STATUS_PAGAMENTO, ROTULO_STATUS_PIX } from "@/modules/pagamentos";
import * as acoes from "@/modules/pedidos/acoes-painel";
import * as acoesErp from "@/modules/erp-bruning/acoes";
import { ROTULO_SITUACAO_ERP } from "@/modules/erp-bruning/venda";
import type { VendaErp } from "@/modules/erp-bruning/repositorio";
import type { PedidoDetalhe, PedidoLista } from "@/modules/pedidos/repositorio";
import { Icon } from "@/ui/icons";
import { Gaveta, useAviso } from "@/ui/painel/controles";
import { Botao, Card, NotaRisco, RiscoNumero, StatusChip, Vazio } from "@/ui/painel/ui";

const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const chip = (s: StatusPedido) => <StatusChip status={ROTULO_STATUS[s] as RotuloStatus} />;
const documento = (d: string) => (d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5"));
const fone = (d: string) => d.replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");

export function ListaPedidos({ lista, status, q, abrir, podeAlterar, podeEstornar, simular }: { lista: PedidoLista[]; status: StatusPedido | "todos"; q: string; abrir?: string; podeAlterar: boolean; podeEstornar: boolean; simular: boolean }) {
  const router = useRouter();
  const [busca, setBusca] = useState(q);
  const [aberto, setAberto] = useState<string | null>(abrir ?? null);
  const filtrar = (s: string, termo: string) => {
    const p = new URLSearchParams();
    if (s !== "todos") p.set("status", s);
    if (termo.trim()) p.set("q", termo.trim());
    router.push(`/admin/pedidos${p.size ? `?${p}` : ""}`);
  };

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            filtrar(status, busca);
          }}
          className="flex h-10 min-w-[260px] flex-1 items-center gap-2 rounded-full bg-white px-4 ring-1 ring-black/10"
        >
          <Icon name="search" className="size-4 text-faint" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Número, nome, e-mail ou CPF" aria-label="Buscar pedidos" className="h-full flex-1 bg-transparent text-sm outline-none" />
        </form>
        <select value={status} onChange={(e) => filtrar(e.target.value, busca)} aria-label="Status" className="h-10 rounded-full bg-white px-4 text-sm ring-1 ring-black/10">
          <option value="todos">Todos os status</option>
          {STATUS_PEDIDO.map((s) => (
            <option key={s} value={s}>
              {ROTULO_STATUS[s]}
            </option>
          ))}
        </select>
      </div>
      <Card className="overflow-hidden p-0">
        {lista.length === 0 ? (
          <Vazio icone="doc" titulo={q || status !== "todos" ? "Nenhum pedido com esse filtro" : "Ainda não há pedidos na loja nova"} texto="Os pedidos feitos no site aparecem aqui na hora." />
        ) : (
          <div className="overflow-x-auto">
            <table className="tabela min-w-[860px]">
              <thead>
                <tr>
                  <th>Pedido</th>
                  <th>Data</th>
                  <th>Cliente</th>
                  <th>Pagamento</th>
                  <th className="text-right">Itens</th>
                  <th className="text-right">Total</th>
                  <th className="text-right">Risco</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((p) => (
                  <tr key={p.id} onClick={() => setAberto(p.id)} className="cursor-pointer">
                    <td>
                      <button type="button" className="font-bold hover:underline" onClick={() => setAberto(p.id)}>
                        #{p.numero}
                      </button>
                    </td>
                    <td className="tabular">{dataHora(p.criadoEm)}</td>
                    <td className="max-w-[220px] truncate">{p.nome}</td>
                    <td>
                      {ROTULO_FORMA[p.formaPagamento]}
                      {p.formaPagamento === "cartao" && p.parcelas > 1 ? ` ${p.parcelas}x` : ""}
                    </td>
                    <td className="text-right tabular">{p.itens}</td>
                    <td className="text-right font-semibold tabular">{reais(p.totalCentavos)}</td>
                    <td className="text-right">{p.notaRisco !== null ? <RiscoNumero nota={p.notaRisco} faixa={(p.faixaRisco ?? undefined) as Faixa | undefined} /> : <span className="text-faint">–</span>}</td>
                    <td>
                      {chip(p.status)}
                      {p.expiraEm && <span className="mt-1 block text-xs text-muted">expira {dataHora(p.expiraEm).split(" ")[1]}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {aberto && <DetalhePedido id={aberto} fechar={() => setAberto(null)} podeAlterar={podeAlterar} podeEstornar={podeEstornar} simular={simular} />}
    </>
  );
}

function DetalhePedido({ id, fechar, podeAlterar, podeEstornar, simular }: { id: string; fechar: () => void; podeAlterar: boolean; podeEstornar: boolean; simular: boolean }) {
  const router = useRouter();
  const { avisar, aviso } = useAviso();
  const [p, setP] = useState<PedidoDetalhe | null | undefined>(undefined);
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [pendente, comecar] = useTransition();

  useEffect(() => {
    let vivo = true;
    acoes.verPedido(id).then((r) => vivo && setP(r));
    return () => {
      vivo = false;
    };
  }, [id]);

  const cancelar = () =>
    comecar(async () => {
      const r = await acoes.cancelarPedido(id, motivo);
      if (!r.ok) return setErro(r.erro);
      avisar("Pedido cancelado; o estoque voltou");
      setCancelando(false);
      setP(await acoes.verPedido(id));
      router.refresh();
    });

  const simulacao = p && simular && podeAlterar ? simulacaoDoStatus(p.status) : null;
  const simularAgora = () =>
    comecar(async () => {
      if (!simulacao) return;
      const r = await acoes.simularNoPedido(id, simulacao);
      if (!r.ok) return avisar(r.erro);
      avisar(`Simulado: pedido ${ROTULO_STATUS[r.status].toLowerCase()}`);
      setP(await acoes.verPedido(id));
      router.refresh();
    });

  /** estorno pendente que a Rede pode fazer: autorização aberta ou captura com saldo */
  const noCartao = Boolean(p?.cartoes.some((c) => c.status === "autorizado" || (c.status === "capturado" && c.estornadoCentavos < c.valorCentavos)));
  const naRetirada = p && podeAlterar && p.status === "aguardando_pagamento" && p.formaPagamento === "retirada";
  const receber = () =>
    comecar(async () => {
      if (!window.confirm("Confirma que o cliente pagou na loja?")) return;
      const r = await acoes.receberNaRetirada(id);
      if (!r.ok) return avisar(r.erro);
      avisar(r.status === "pago" ? "Pagamento confirmado. Registrado na auditoria." : "Pagamento registrado; o pedido ficou para conferência do antifraude.");
      setP(await acoes.verPedido(id));
      router.refresh();
    });

  const estornarRede = () =>
    comecar(async () => {
      if (!window.confirm("Devolver o valor ao cliente no cartão, pela Rede? Isso não pode ser desfeito.")) return;
      const r = await acoesAntifraude.estornarNaRede(id);
      if (!r.ok) return avisar(r.erro);
      avisar(r.aviso ?? "Estorno feito pela Rede. Registrado na auditoria.");
      setP(await acoes.verPedido(id));
      router.refresh();
    });
  const estornar = () =>
    comecar(async () => {
      if (!window.confirm("Confirma que o valor já foi devolvido ao cliente (no portal da Rede ou no banco)?")) return;
      const r = await acoesAntifraude.marcarEstorno(id);
      if (!r.ok) return avisar(r.erro);
      avisar("Estorno marcado como feito. Registrado na auditoria.");
      setP(await acoes.verPedido(id));
      router.refresh();
    });

  const endereco = (e: NonNullable<PedidoDetalhe["entrega"]>) => (
    <p className="text-sm leading-relaxed">
      {e.destinatario}
      <br />
      {e.logradouro}, {e.numero}
      {e.complemento && ` · ${e.complemento}`}
      <br />
      {e.bairro} · {e.cidade}/{e.uf} · CEP {e.cep.replace(/^(\d{5})(\d{3})$/, "$1-$2")}
    </p>
  );

  return (
    <Gaveta
      titulo={p ? `Pedido #${p.numero}` : "Pedido"}
      sub={p ? <span className="inline-flex items-center gap-2">{chip(p.status)} {dataHora(p.criadoEm)} · {p.canal === "link" ? `link de pagamento${p.vendedor ? ` de ${p.vendedor}` : ""}` : "site"}</span> : undefined}
      fechar={fechar}
      rodape={
        p && podeAlterar && podeCancelar(p.status) ? (
          cancelando ? (
            <>
              <Botao tom="ghost" onClick={() => setCancelando(false)}>
                Voltar
              </Botao>
              <Botao tom="perigo" disabled={pendente} onClick={cancelar}>
                Confirmar cancelamento
              </Botao>
            </>
          ) : (
            <Botao tom="perigo" onClick={() => setCancelando(true)}>
              Cancelar pedido
            </Botao>
          )
        ) : undefined
      }
    >
      {p === undefined ? (
        <div className="h-40 animate-pulse rounded-2xl bg-white" />
      ) : p === null ? (
        <p className="text-sm text-muted">Pedido não encontrado.</p>
      ) : (
        <div className="space-y-4">
          {cancelando && (
            <div className="rounded-2xl bg-danger-50 p-4">
              <label className="block text-sm font-semibold text-danger" htmlFor="motivo-cancelar">
                Motivo do cancelamento (vai para o histórico e a auditoria)
              </label>
              <input id="motivo-cancelar" autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} className="mt-2 h-10 w-full rounded-xl bg-white px-3 text-sm campo" />
              {erro && <p className="mt-1 text-xs font-semibold text-danger">{erro}</p>}
            </div>
          )}
          <section className="tile p-4">
            <h3 className="mb-2 text-sm font-bold">Produtos</h3>
            <ul className="divide-y divide-line text-sm">
              {p.itens.map((i) => (
                <li key={i.sku} className="flex justify-between gap-3 py-2">
                  <span>
                    {i.qtd}× {i.nome}
                    <span className="block text-xs text-muted">
                      {i.variacaoTexto} · SKU {i.sku}
                    </span>
                  </span>
                  <span className="text-right tabular">
                    {reais(i.precoUnitarioCentavos * i.qtd)}
                    {i.descontoCentavos > 0 && <span className="block text-xs text-ok">− {reais(i.descontoCentavos)}</span>}
                  </span>
                </li>
              ))}
            </ul>
            <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm tabular">
              <Linha rotulo="Subtotal" valor={reais(p.subtotalCentavos)} />
              {p.descontoCupomCentavos > 0 && <Linha rotulo={`Cupom ${p.cupomCodigo}`} valor={`− ${reais(p.descontoCupomCentavos)}`} />}
              {p.descontoVendedorCentavos > 0 && <Linha rotulo={`Desconto do vendedor${p.vendedor ? ` (${p.vendedor})` : ""}`} valor={`− ${reais(p.descontoVendedorCentavos)}`} />}
              {p.descontoPagamentoCentavos > 0 && <Linha rotulo="Desconto à vista" valor={`− ${reais(p.descontoPagamentoCentavos)}`} />}
              <Linha rotulo={`${p.frete.nome} (${p.frete.prazo})`} valor={p.frete.valorCentavos ? reais(p.frete.valorCentavos) : "Grátis"} />
              <Linha rotulo="Total" valor={reais(p.totalCentavos)} forte />
              <Linha rotulo="Pagamento" valor={`${ROTULO_FORMA[p.formaPagamento]}${p.formaPagamento === "cartao" ? ` em ${p.parcelas}x` : ""}`} />
            </dl>
          </section>
          <section className="tile p-4">
            <h3 className="mb-2 text-sm font-bold">Cliente</h3>
            <p className="text-sm leading-relaxed">
              {p.contato.nome}
              <br />
              {documento(p.contato.documento)} · {p.contato.email}
              <br />
              WhatsApp {fone(p.contato.whatsapp)}
              {p.aceitaWhatsapp ? " · aceita avisos" : " · não quer avisos"}
            </p>
          </section>
          <section className="grid gap-4 sm:grid-cols-2">
            <div className="tile p-4">
              <h3 className="mb-2 text-sm font-bold">Entrega</h3>
              {p.entrega ? endereco(p.entrega) : <p className="text-sm">Retirada na loja</p>}
            </div>
            <div className="tile p-4">
              <h3 className="mb-2 text-sm font-bold">Cobrança</h3>
              {p.cobranca ? endereco(p.cobranca) : <p className="text-sm text-muted">—</p>}
            </div>
          </section>
          {p.cartoes.length > 0 && (
            <section className="tile p-4">
              <h3 className="mb-2 text-sm font-bold">Cartão (Rede)</h3>
              <ul className="space-y-2 text-sm">
                {p.cartoes.map((c) => (
                  <li key={c.referencia} className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span>
                      <strong>{ROTULO_STATUS_PAGAMENTO[c.status] ?? c.status}</strong> · {c.bin}••••••{c.final} · {reais(c.valorCentavos)} em {c.parcelas}x{c.tresDS ? " · 3DS" : ""}{c.pixCentavos ? ` · + ${reais(c.pixCentavos)} no Pix` : ""}
                      {c.estornadoCentavos > 0 && <span className="text-ok"> · estornado {reais(c.estornadoCentavos)}{c.estornadoCentavos === c.valorCentavos ? " (total)" : ""}</span>}
                      {!c.titularConfere && <span className="text-warn"> · titular diferente</span>}
                      <span className="block text-xs text-muted">
                        Ref. {c.referencia}
                        {c.tid ? ` · TID ${c.tid}` : ""}
                        {c.nsu ? ` · NSU ${c.nsu}` : ""}
                        {c.autorizacao ? ` · autorização ${c.autorizacao}` : ""}
                        {c.codigo ? ` · código ${c.codigo}${c.mensagem ? ` (${c.mensagem})` : ""}` : ""}
                      </span>
                    </span>
                    <span className="text-xs text-muted">{dataHora(c.criadoEm)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {p.pix.length > 0 && (
            <section className="tile p-4">
              <h3 className="mb-2 text-sm font-bold">Pix (Rede)</h3>
              <ul className="space-y-2 text-sm">
                {p.pix.map((x) => (
                  <li key={x.referencia} className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span>
                      <strong>{ROTULO_STATUS_PIX[x.status] ?? x.status}</strong> · {reais(x.valorCentavos)}{x.grupo ? ` · Pix + cartão (${x.grupo})` : ""}
                      {x.pagoEm ? ` · pago em ${dataHora(x.pagoEm)}` : ` · vence ${dataHora(x.venceEm)}`}
                      <span className="block text-xs text-muted">
                        Ref. {x.referencia}
                        {x.tid ? ` · TID ${x.tid}` : ""}
                        {x.codigo ? ` · código ${x.codigo}${x.mensagem ? ` (${x.mensagem})` : ""}` : ""}
                      </span>
                    </span>
                    <span className="text-xs text-muted">{dataHora(x.criadoEm)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <SecaoBruning id={p.id} podeAlterar={podeAlterar} avisar={avisar} />
          {p.estorno && (
            <section className={`tile p-4 ${p.estorno === "pendente" ? "bg-warn-50" : ""}`}>
              <h3 className="text-sm font-bold">Estorno</h3>
              {p.estorno === "pendente" ? (
                <>
                  <p className="mt-1 text-sm">
                    Recusado depois de pago: devolver <strong>{reais(p.totalCentavos)}</strong> ao cliente.{" "}
                    {noCartao ? "No cartão, a Rede devolve pelo botão abaixo." : "Faça a devolução no banco (Pix) ou na loja e marque aqui."}
                  </p>
                  {podeEstornar && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {noCartao && (
                        <Botao tamanho="card" onClick={estornarRede} disabled={pendente}>
                          Estornar no cartão (Rede)
                        </Botao>
                      )}
                      <Botao tamanho="card" tom={noCartao ? "ghost" : "ink"} onClick={estornar} disabled={pendente}>
                        {noCartao ? "Já estornei no portal da Rede" : "Marcar estorno como feito"}
                      </Botao>
                    </div>
                  )}
                </>
              ) : (
                <p className="mt-1 text-sm text-muted">Feito{p.estornoEm ? ` em ${dataHora(p.estornoEm)}` : ""}.</p>
              )}
            </section>
          )}
          {p.risco && (
            <section className="tile p-4">
              <div className="mb-2 flex items-center gap-2">
                <h3 className="text-sm font-bold">Antifraude</h3>
                <NotaRisco nota={p.risco.nota} faixa={p.risco.faixa} />
                <Link href={`/admin/antifraude?pedido=${p.numero}`} className="ml-auto text-sm font-semibold underline-offset-2 hover:underline">
                  Dados ligados
                </Link>
              </div>
              {p.risco.motivos.length ? (
                <ul className="space-y-1 text-sm">
                  {p.risco.motivos.map((m) => (
                    <li key={m.codigo} className="flex gap-3">
                      <span className="flex-1">
                        {m.descricao}
                        {m.detalhe && <span className="block text-xs text-muted">{m.detalhe}</span>}
                      </span>
                      <span className="font-semibold tabular">{m.peso > 0 ? `+${m.peso}` : m.peso}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">Nenhuma regra pontuou.</p>
              )}
            </section>
          )}
          <section className="tile p-4">
            <h3 className="mb-2 text-sm font-bold">Histórico</h3>
            <ol className="space-y-2 text-sm">
              {p.historico.map((h, i) => (
                <li key={i} className="flex gap-2">
                  <span className="text-muted tabular">{dataHora(h.quando)}</span>
                  <span>
                    <strong>{ROTULO_STATUS[h.para as StatusPedido] ?? h.para}</strong> · {h.quem}
                    {h.motivo && <span className="block text-xs text-muted">{h.motivo}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </section>
          {naRetirada && (
            <section className="tile p-4">
              <h3 className="mb-1 text-sm font-bold">Pagar na retirada</h3>
              <p className="mb-3 text-xs text-muted">O cliente paga no balcão. Receba (Pix, cartão ou dinheiro) e confirme aqui; o pedido passa pelo antifraude.</p>
              <Botao disabled={pendente} onClick={receber}>
                Confirmar pagamento na loja
              </Botao>
            </section>
          )}
          {simulacao && (
            <section className="tile p-4">
              <h3 className="mb-1 text-sm font-bold">Homologação</h3>
              <p className="mb-3 text-xs text-muted">Enquanto cartão, Pix e Correios não estão ligados, avance o pedido à mão para testar o resto. O pagamento simulado passa pelo antifraude. Não existe na produção.</p>
              <Botao tom="ghost" disabled={pendente} onClick={simularAgora}>
                {ROTULO_SIMULACAO[simulacao]}
              </Botao>
            </section>
          )}
          <a href={`/pedido/${p.token}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm font-semibold underline-offset-2 hover:underline">
            <Icon name="eye" className="size-4" /> Ver como o cliente vê
          </a>
          {/* TODO(passo 22): separação, NF, etiqueta e rastreio; a expedição não despacha pedido com nota de bloqueio */}
        </div>
      )}
      {aviso}
    </Gaveta>
  );
}

function Linha({ rotulo, valor, forte }: { rotulo: string; valor: string; forte?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3", forte && "border-t border-line pt-2 text-base font-bold")}>
      <dt className={cn(!forte && "text-muted")}>{rotulo}</dt>
      <dd>{valor}</dd>
    </div>
  );
}

/** Venda do pedido na Bruning (Passo 11): situação, número lá e "Reenviar" quando deu erro. */
function SecaoBruning({ id, podeAlterar, avisar }: { id: string; podeAlterar: boolean; avisar: (t: string) => void }) {
  const router = useRouter();
  const [v, setV] = useState<VendaErp | null | undefined>(undefined);
  const [erro, setErro] = useState("");
  const [pendente, comecar] = useTransition();
  useEffect(() => {
    let vivo = true;
    acoesErp.verVendaErp(id).then((r) => vivo && setV(r));
    return () => {
      vivo = false;
    };
  }, [id]);
  if (!v) return null;
  const reenviar = () =>
    comecar(async () => {
      setErro("");
      const r = await acoesErp.reenviarVenda(id);
      if (!r.ok) return setErro(r.erro);
      avisar("Venda enviada para a Bruning");
      setV(await acoesErp.verVendaErp(id));
      router.refresh();
    });
  return (
    <section className={cn("tile p-4", v.situacao === "erro" && "bg-danger-50/60")}>
      <h3 className="text-sm font-bold">Bruning</h3>
      <p className="mt-1 text-sm">
        {ROTULO_SITUACAO_ERP[v.situacao]}
        {v.idVenda && <span className="text-muted"> · venda {v.idVenda}</span>}
        {v.emitidaEm ? <span className="text-muted"> · {dataHora(v.emitidaEm)}</span> : v.enviadoEm ? <span className="text-muted"> · enviado {dataHora(v.enviadoEm)}</span> : null}
      </p>
      {v.situacao === "erro" && (
        <>
          <p className="mt-1 text-sm text-danger">{v.ultimoErro}</p>
          <p className="mt-1 text-xs text-muted">{v.proximaTentativa ? `Nova tentativa automática ${dataHora(v.proximaTentativa)}.` : "Sem nova tentativa automática: corrija e reenvie."}</p>
          {podeAlterar && (
            <Botao tamanho="card" className="mt-3" onClick={reenviar} disabled={pendente}>
              {pendente ? "Enviando…" : "Reenviar para a Bruning"}
            </Botao>
          )}
          {erro && (
            <p className="mt-2 text-sm text-danger" role="alert">
              {erro}
            </p>
          )}
        </>
      )}
    </section>
  );
}
