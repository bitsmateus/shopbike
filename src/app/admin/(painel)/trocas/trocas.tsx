"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { detalheTroca, listarTrocas, pedidoPeloNumero, resumoTrocas } from "@/modules/trocas/repositorio";
import * as acoes from "@/modules/trocas/acoes-painel";
import { FLUXO, numeroTroca, RESOLUCOES_ATIVAS, ROTULO_RESOLUCAO, ROTULO_STATUS_TROCA, ROTULO_TIPO, type Resolucao, type StatusTroca, type TipoTroca } from "@/modules/trocas/regras";
import { cn, reais } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { mascaraFone } from "@/ui/loja/mascaras";
import { Abas, Gaveta, useAviso } from "@/ui/painel/controles";
import { Botao, Card, CampoPainel, Chip, SelectPainel, type Tom } from "@/ui/painel/ui";

type Linha = Awaited<ReturnType<typeof listarTrocas>>[number];
type Detalhe = NonNullable<Awaited<ReturnType<typeof detalheTroca>>>;
type PedidoAchado = NonNullable<Awaited<ReturnType<typeof pedidoPeloNumero>>>;
type Resumo = Pick<Awaited<ReturnType<typeof resumoTrocas>>, "motivos" | "produtos">;
type Motivo = { id: string; nome: string; ativo: boolean };

/* Status pelo mapa de significado: âmbar = pede ação da loja, azul = esperando o cliente,
   verde = concluída, cinza = recusada. */
const tomStatus: Record<StatusTroca, Tom> = { solicitada: "warn", aprovada: "info", recebida: "warn", concluida: "ok", recusada: "apagado" };
const proximaAcao: Record<StatusTroca, { texto: string; tarefa: boolean }> = {
  solicitada: { texto: "Aprovar ou recusar", tarefa: true },
  aprovada: { texto: "Aguardando a peça", tarefa: false },
  recebida: { texto: "Conferir e concluir", tarefa: true },
  concluida: { texto: "—", tarefa: false },
  recusada: { texto: "—", tarefa: false },
};
const ABAS = ["Abertas", "Todas", "Concluídas"] as const;
const FILTRO: Record<(typeof ABAS)[number], string> = { Abertas: "abertas", Todas: "todas", Concluídas: "concluidas" };
const data = (d: Date | string) => new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const dataHora = (d: Date | string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
/** "123,45" → 12345 centavos (só leitura do campo; o limite é conferido no servidor). */
const centavos = (s: string) => {
  const n = Number(s.replace(/\./g, "").replace(",", ".").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const emReais = (c: number) => (c / 100).toFixed(2).replace(".", ",");

export function Trocas({ lista, filtro, resumo, motivos, podeEstornar, abrir }: { lista: Linha[]; filtro: string; resumo: Resumo; motivos: Motivo[]; podeEstornar: boolean; abrir?: string }) {
  const router = useRouter();
  const [aberta, setAberta] = useState<string | null>(abrir ?? null);
  const [nova, setNova] = useState(false);
  const [verMotivos, setVerMotivos] = useState(false);
  const { avisar, aviso } = useAviso();
  const aba = (Object.keys(FILTRO) as (typeof ABAS)[number][]).find((k) => FILTRO[k] === filtro) ?? "Abertas";
  const max = Math.max(1, ...resumo.motivos.map((m) => m.n));

  return (
    <div className="grid gap-4 2xl:grid-cols-[1fr_340px]">
      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Abas abas={ABAS} ativa={aba} onChange={(a) => router.push(a === "Abertas" ? "/admin/trocas" : `/admin/trocas?f=${FILTRO[a]}`)} />
          <span className="flex-1" />
          <Botao tom="ghost" onClick={() => setVerMotivos(true)}>
            Motivos
          </Botao>
          <Botao tom="ink" onClick={() => setNova(true)}>
            <Icon name="plus" className="size-4" /> Abrir troca pelo painel
          </Botao>
        </div>
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="tabela min-w-[960px]">
              <thead>
                <tr>
                  <th>Troca</th>
                  <th>Cliente</th>
                  <th>Peças e motivo</th>
                  <th>Pedido</th>
                  <th>Status</th>
                  <th>Próxima ação</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((t) => {
                  const acao = proximaAcao[t.status];
                  return (
                    <tr key={t.id} onClick={() => setAberta(t.id)} className="cursor-pointer">
                      <td className="whitespace-nowrap">
                        <button className="font-semibold hover:underline" onClick={() => setAberta(t.id)}>
                          {numeroTroca(t.numero)}
                        </button>
                        <span className="block text-xs text-muted">
                          {ROTULO_TIPO[t.tipo]} · {data(t.criadoEm)}
                          {t.origem === "painel" && " · pela equipe"}
                        </span>
                      </td>
                      <td className="min-w-[160px] font-medium whitespace-nowrap">{t.cliente}</td>
                      <td className="max-w-[300px]">
                        <span className="block truncate font-medium" title={t.itens}>
                          {t.itens}
                        </span>
                        <span className="flex items-center gap-1 truncate text-xs text-muted">
                          {t.avisos.length > 0 && <Icon name="alert" className="size-3.5 shrink-0 text-warn" aria-label="Fora do prazo" />}
                          {t.motivo}
                        </span>
                      </td>
                      <td className="whitespace-nowrap">
                        #{t.pedidoNumero}
                        <span className="block text-xs text-muted">{reais(t.valorCentavos)}</span>
                      </td>
                      <td>
                        <Chip tom={tomStatus[t.status]}>{ROTULO_STATUS_TROCA[t.status]}</Chip>
                        {t.resolucao && <span className="mt-0.5 block text-xs text-muted">{ROTULO_RESOLUCAO[t.resolucao]}</span>}
                      </td>
                      <td className="whitespace-nowrap">
                        {acao.tarefa ? (
                          <span className="-ml-2.5 inline-flex h-8 items-center gap-1 rounded-full px-2.5 font-semibold text-ink hover:bg-fundo-painel">
                            {acao.texto} <Icon name="chevronRight" className="size-3.5" />
                          </span>
                        ) : (
                          <span className="text-faint">{acao.texto}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {lista.length === 0 && <p className="p-10 text-center text-sm text-muted">{filtro === "abertas" ? "Nenhuma troca aberta." : "Nenhuma troca ainda."}</p>}
          </div>
        </Card>
      </div>

      {/* Relatório por motivo e por produto */}
      <div className="grid content-start gap-4 md:grid-cols-2 2xl:grid-cols-1">
        <Card titulo="Motivos (30 dias)">
          {resumo.motivos.length === 0 && <p className="text-sm text-muted">Nenhuma troca nos últimos 30 dias.</p>}
          <ul className="space-y-3">
            {resumo.motivos.map((m, i) => (
              <li key={m.motivo}>
                <div className="flex justify-between text-sm">
                  <span>{m.motivo}</span>
                  <span className="font-semibold tabular">{m.n}</span>
                </div>
                <div className="mt-1.5 h-1 rounded-full bg-fundo-painel">
                  <div className={cn("h-full rounded-full", i === 0 ? "bg-ink" : "bg-barra")} style={{ width: `${(m.n / max) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card titulo="Mais trocados (30 dias)">
          {resumo.produtos.length === 0 && <p className="text-sm text-muted">Nenhum produto trocado ainda.</p>}
          <ol className="space-y-2 text-sm">
            {resumo.produtos.map((p, i) => (
              <li key={p.nome} className="flex items-center gap-2">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-snow text-xs font-bold ring-1 ring-line">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate" title={p.nome}>
                  {p.nome}
                </span>
                <span className="font-semibold tabular">{p.n}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      {aberta && <DetalheTroca id={aberta} fechar={() => setAberta(null)} podeEstornar={podeEstornar} avisar={avisar} />}
      {nova && (
        <NovaTroca
          motivos={motivos.filter((m) => m.ativo)}
          fechar={() => setNova(false)}
          aberta={(id) => {
            setNova(false);
            setAberta(id);
            router.refresh();
          }}
        />
      )}
      {verMotivos && <Motivos motivos={motivos} fechar={() => setVerMotivos(false)} />}
      {aviso}
    </div>
  );
}

/* ---------------------------------------------------------------- detalhe */

function DetalheTroca({ id, fechar, podeEstornar, avisar }: { id: string; fechar: () => void; podeEstornar: boolean; avisar: (t: string) => void }) {
  const router = useRouter();
  const [t, setT] = useState<Detalhe | null>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [reversa, setReversa] = useState("");
  const [obs, setObs] = useState("");
  const [voltam, setVoltam] = useState<string[]>([]);
  const [resolucao, setResolucao] = useState<Resolucao>("estorno");
  const [credito, setCredito] = useState("");
  const [estornoFeito, setEstornoFeito] = useState(false);
  /** a Rede devolve no cartão do pedido (Passo 17); desmarcado, o estorno é feito por fora e marcado */
  const [noCartao, setNoCartao] = useState(true);
  const [substitutas, setSubstitutas] = useState<Record<string, string>>({});
  const [recusando, setRecusando] = useState(false);
  const [motivoRecusa, setMotivoRecusa] = useState("");

  const pelaRede = Boolean(t?.cartao && noCartao);
  const aplicar = (d: Detalhe | null) => {
    setT(d);
    if (d) {
      setReversa(d.reversa);
      setObs(d.observacao);
      setResolucao("estorno");
      setCredito(emReais(d.valorCentavos));
      setVoltam(d.itens.filter((i) => !i.erp && i.variacaoId).map((i) => i.id));
    }
  };
  useEffect(() => {
    let vivo = true;
    acoes.verTroca(id).then((d) => vivo && aplicar(d));
    return () => {
      vivo = false;
    };
  }, [id]);

  const rodar = async (fn: () => Promise<{ ok: boolean; erro?: string } & Record<string, unknown>>, ok: string) => {
    setOcupado(true);
    setErro("");
    const r = await fn();
    setOcupado(false);
    if (!r.ok) return setErro(r.erro ?? "Não deu certo.");
    avisar(ok);
    setRecusando(false);
    router.refresh();
    aplicar(await acoes.verTroca(id));
  };

  if (!t)
    return (
      <Gaveta titulo="Troca" fechar={fechar}>
        <p className="text-sm text-muted">Carregando…</p>
      </Gaveta>
    );

  const atual = FLUXO.indexOf(t.status);
  const fechada = t.status === "concluida" || t.status === "recusada";
  const end = t.pedido.entrega;

  const rodape = fechada ? null : recusando ? (
    <>
      <Botao tom="ghost" onClick={() => setRecusando(false)}>
        Voltar
      </Botao>
      <Botao tom="perigo" disabled={ocupado || motivoRecusa.trim().length < 5} onClick={() => void rodar(() => acoes.recusarTroca(t.id, motivoRecusa), `${numeroTroca(t.numero)} recusada · cliente avisado`)}>
        Recusar e avisar
      </Botao>
    </>
  ) : (
    <>
      <Botao tom="ghost" className="text-danger ring-danger/30 hover:bg-danger-50" onClick={() => setRecusando(true)}>
        Recusar
      </Botao>
      {t.status === "solicitada" && (
        <Botao disabled={ocupado} onClick={() => void rodar(() => acoes.aprovarTroca(t.id, reversa, obs === t.observacao ? "" : obs), `${numeroTroca(t.numero)} aprovada · cliente avisado`)}>
          Aprovar
        </Botao>
      )}
      {t.status === "aprovada" && (
        <Botao disabled={ocupado} onClick={() => void rodar(() => acoes.receberTroca(t.id, voltam), "Peça recebida · cliente avisado")}>
          Marcar como recebida
        </Botao>
      )}
      {t.status === "recebida" && (
        <Botao
          disabled={ocupado || (resolucao === "estorno" && (!podeEstornar || !(estornoFeito || pelaRede)))}
          onClick={() =>
            void rodar(
              () => acoes.concluirTroca(t.id, resolucao === "troca" ? { resolucao, substitutas } : resolucao === "vale" ? { resolucao, creditoCentavos: centavos(credito) } : { resolucao, creditoCentavos: centavos(credito), estornoFeito, noCartao: pelaRede }),
              `${numeroTroca(t.numero)} concluída · cliente avisado`,
            )
          }
        >
          Concluir
        </Botao>
      )}
    </>
  );

  return (
    <Gaveta
      titulo={`${numeroTroca(t.numero)} · ${ROTULO_TIPO[t.tipo]}`}
      sub={
        <>
          Pedido{" "}
          <Link href={`/admin/pedidos?pedido=${t.pedido.numero}`} className="font-semibold underline">
            #{t.pedido.numero}
          </Link>{" "}
          de {data(t.pedido.criadoEm)} · aberta em {data(t.criadoEm)} {t.origem === "painel" ? "pela equipe" : "pelo cliente"}
        </>
      }
      fechar={fechar}
      rodape={rodape}
      largura="max-w-[640px]"
    >
      {/* Etapas: feitas = preto com ✓ · atual = contorno forte · futuras = contorno claro */}
      {t.status === "recusada" ? (
        <p className="mb-5 rounded-[var(--radius-tile)] bg-cloud p-3 text-sm">
          <strong>Recusada.</strong> {t.recusa}
        </p>
      ) : (
        <ol className="mb-5 flex items-center" aria-label="Etapas da troca">
          {FLUXO.map((s, i) => {
            const feito = i < atual || t.status === "concluida";
            const eAtual = t.status !== "concluida" && i === atual;
            return (
              <li key={s} className="flex flex-1 items-center last:flex-none" aria-current={eAtual ? "step" : undefined}>
                <span className="flex flex-col items-center gap-1">
                  <span className={cn("grid size-8 place-items-center rounded-full text-xs font-bold", feito ? "bg-ink text-white" : eAtual ? "bg-white text-ink ring-2 ring-ink" : "bg-white text-faint ring-1 ring-line-2")}>{feito ? <Icon name="check" className="size-4" /> : i + 1}</span>
                  <span className={cn("text-xs whitespace-nowrap", eAtual ? "font-semibold text-ink" : "text-muted")}>{ROTULO_STATUS_TROCA[s]}</span>
                </span>
                {i < FLUXO.length - 1 && <span className={cn("mx-1 mb-5 h-0.5 flex-1 rounded", feito ? "bg-ink" : "bg-line")} />}
              </li>
            );
          })}
        </ol>
      )}

      {t.avisos.map((a) => (
        <p key={a} className="mb-3 flex items-center gap-2 rounded-[var(--radius-tile)] bg-warn-50 px-3 py-2 text-sm text-warn">
          <Icon name="alert" className="size-4 shrink-0" /> {a}
        </p>
      ))}

      <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-2.5 text-sm">
        <dt className="text-muted">Motivo</dt>
        <dd className="font-semibold">{t.motivo}</dd>
        {t.descricao && (
          <>
            <dt className="text-muted">O cliente disse</dt>
            <dd className="whitespace-pre-line">{t.descricao}</dd>
          </>
        )}
        <dt className="text-muted">Valor pago pelas peças</dt>
        <dd className="font-semibold">{reais(t.valorCentavos)} (sem frete)</dd>
        {t.resolucao && (
          <>
            <dt className="text-muted">Resolução</dt>
            <dd className="font-semibold">
              {ROTULO_RESOLUCAO[t.resolucao]}
              {t.creditoCentavos ? ` de ${reais(t.creditoCentavos)}` : ""}
              {t.cupomCodigo && <span className="ml-1 rounded bg-snow px-1.5 py-0.5 font-mono text-xs ring-1 ring-line">{t.cupomCodigo}</span>}
            </dd>
          </>
        )}
      </dl>

      <p className="mt-5 mb-2 text-sm font-semibold">Peças</p>
      <ul className="space-y-2">
        {t.itens.map((i) => (
          <li key={i.id} className="tile p-3 text-sm">
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">
                  {i.qtd > 1 && `${i.qtd}x `}
                  {i.nome}
                </span>
                <span className="text-xs text-muted">
                  {[i.variacaoTexto, `${i.qtd} un.`, reais(i.valorCentavos)].filter(Boolean).join(" · ")}
                  {i.voltouEstoque && " · voltou para venda"}
                  {i.substitutaTexto && ` · trocada por ${i.substitutaTexto}`}
                </span>
              </span>
              {i.erp && <Chip>Bruning</Chip>}
            </div>
            {t.status === "aprovada" && (
              <label className={cn("mt-2 flex items-center gap-2 text-xs", (i.erp || !i.variacaoId) && "text-muted")}>
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--color-ink)]"
                  disabled={i.erp || !i.variacaoId}
                  checked={voltam.includes(i.id)}
                  onChange={(e) => setVoltam(e.target.checked ? [...voltam, i.id] : voltam.filter((x) => x !== i.id))}
                />
                {i.erp ? "O estoque deste produto vem da Bruning: lance a devolução por lá." : "Volta para venda ao chegar (peça em perfeito estado)"}
              </label>
            )}
            {t.status === "recebida" && resolucao === "troca" && (
              <SelectPainel
                className="mt-2"
                label="Vai no lugar"
                value={substitutas[i.id] ?? ""}
                onChange={(e) => setSubstitutas({ ...substitutas, [i.id]: e.target.value })}
                opcoes={[{ valor: "", rotulo: "Escolha a peça" }, ...i.opcoes.map((o) => ({ valor: o.id, rotulo: `${o.texto}${o.erp ? " (Bruning)" : ` · ${o.livre > 0 ? `${o.livre} em estoque` : "sem estoque"}`}` }))]}
              />
            )}
          </li>
        ))}
      </ul>

      {!fechada && (
        <div className="mt-5 grid gap-3">
          <CampoPainel label="Etiqueta reversa (código dos Correios)" value={reversa} onChange={(e) => setReversa(e.target.value.toUpperCase())} maxLength={40} dica="À mão até a integração com os Correios. O cliente recebe o código ao aprovar." />
          {t.status !== "solicitada" && reversa !== t.reversa && (
            <Botao tom="ghost" tamanho="card" className="justify-self-start" disabled={ocupado} onClick={() => void rodar(() => acoes.anotarTroca(t.id, { reversa }), "Etiqueta salva")}>
              Salvar etiqueta
            </Botao>
          )}
        </div>
      )}

      {t.status === "recebida" && !recusando && (
        <div className="mt-5 grid gap-3 rounded-[var(--radius-tile)] bg-snow p-4">
          <SelectPainel label="Como resolver" value={resolucao} onChange={(e) => setResolucao(e.target.value as Resolucao)} opcoes={RESOLUCOES_ATIVAS.map((r) => ({ valor: r, rotulo: ROTULO_RESOLUCAO[r] }))} />
          {resolucao !== "troca" && <CampoPainel label="Valor (R$)" inputMode="decimal" value={credito} onChange={(e) => setCredito(e.target.value)} dica={`Até ${reais(t.valorCentavos)}, o que foi pago pelas peças.`} />}
          {resolucao === "vale" && <p className="text-xs text-muted">Vira um cupom de uso único, válido por 1 ano, mandado ao cliente por e-mail.</p>}
          {resolucao === "estorno" && podeEstornar && t.cartao && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-ink)]" checked={noCartao} onChange={(e) => setNoCartao(e.target.checked)} />
              <span>
                Devolver agora no cartão final {t.cartao.final}, pela Rede (até {reais(t.cartao.disponivelCentavos)}). O cliente vê na fatura em até duas faturas.
              </span>
            </label>
          )}
          {resolucao === "estorno" &&
            !pelaRede &&
            (podeEstornar ? (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-ink)]" checked={estornoFeito} onChange={(e) => setEstornoFeito(e.target.checked)} />
                <span>
                  O dinheiro já voltou ao cliente ({t.pedido.formaPagamento === "pix" ? "Pix pelo banco" : t.pedido.formaPagamento === "cartao" ? "no portal da Rede" : "na loja"}). O estorno foi feito lá e é marcado aqui.
                </span>
              </label>
            ) : (
              <p className="text-sm text-warn">O seu perfil não pode estornar. Peça a quem tem a permissão.</p>
            ))}
        </div>
      )}

      {recusando && (
        <label className="mt-5 block">
          <span className="mb-1.5 block text-sm font-medium">Motivo da recusa (vai para o cliente)</span>
          <textarea autoFocus value={motivoRecusa} onChange={(e) => setMotivoRecusa(e.target.value)} maxLength={500} className="campo h-24 w-full resize-none rounded-xl p-3 text-sm" />
          {t.status === "recebida" && t.itens.some((i) => i.voltouEstoque) && <span className="mt-1 block text-xs text-muted">As peças que voltaram para venda saem do estoque de novo (voltam para o cliente).</span>}
        </label>
      )}

      {erro && (
        <p role="alert" className="mt-4 rounded-xl bg-danger-50 px-3 py-2 text-sm font-medium text-danger">
          {erro}
        </p>
      )}

      {/* Cliente: contato, endereço da coleta e o histórico que ajuda a decidir */}
      <section className="mt-5 rounded-[var(--radius-tile)] bg-snow p-4 ring-1 ring-line" aria-label="Cliente">
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-muted">
              <Icon name="user" className="size-3.5" /> Cliente
            </p>
            <p className="mt-0.5 text-base font-bold">{t.cliente.nome}</p>
          </div>
          {t.cliente.id && (
            <Link href={`/admin/clientes/${t.cliente.id}`} className="inline-flex h-8 items-center gap-1 rounded-full bg-white px-3 text-xs font-semibold ring-1 ring-line hover:bg-paper">
              Ver perfil <Icon name="chevronRight" className="size-3.5" />
            </Link>
          )}
        </div>
        {t.outras.total > 0 && (
          <p className="mt-2">
            <Chip tom={t.outras.recusadas ? "warn" : "neutro"}>
              {t.outras.total === 1 ? "1 troca anterior" : `${t.outras.total} trocas anteriores`}
              {t.outras.recusadas ? ` · ${t.outras.recusadas} recusada${t.outras.recusadas > 1 ? "s" : ""}` : ""}
            </Chip>
          </p>
        )}
        {!t.cliente.removido && (
          <dl className="mt-3 grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-muted">E-mail</dt>
            <dd className="break-words">{t.cliente.email}</dd>
            <dt className="text-muted">WhatsApp</dt>
            <dd>{mascaraFone(t.cliente.whatsapp)}</dd>
            {end && (
              <>
                <dt className="text-muted">Coleta</dt>
                <dd>
                  {end.logradouro}, {end.numero}
                  {end.complemento && ` (${end.complemento})`}, {end.bairro}, {end.cidade}/{end.uf}, CEP {end.cep.replace(/^(\d{5})(\d{3})$/, "$1-$2")}
                </dd>
              </>
            )}
          </dl>
        )}
        {t.cliente.whatsapp && (
          <a href={`https://wa.me/55${t.cliente.whatsapp}`} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex h-9 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-line-2 hover:bg-paper">
            <Icon name="whatsapp" className="size-4" /> Falar com o cliente
          </a>
        )}
      </section>

      <div className="mt-5">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">Observações da equipe (o cliente não vê)</span>
          <textarea value={obs} onChange={(e) => setObs(e.target.value)} maxLength={2000} className="campo h-20 w-full resize-none rounded-xl p-3 text-sm" />
        </label>
        {obs !== t.observacao && (
          <Botao tom="ghost" tamanho="card" className="mt-2" disabled={ocupado} onClick={() => void rodar(() => acoes.anotarTroca(t.id, { observacao: obs }), "Observação salva")}>
            Salvar observação
          </Botao>
        )}
      </div>

      <p className="mt-5 mb-2 text-sm font-semibold">Histórico</p>
      <ol className="space-y-1.5 text-xs text-muted">
        {t.historico.map((h) => (
          <li key={h.id}>
            {dataHora(h.criadoEm)} · <strong className="text-ink-2">{ROTULO_STATUS_TROCA[h.para as StatusTroca] ?? h.para}</strong> · {h.quem}
            {h.observacao && ` · ${h.observacao}`}
          </li>
        ))}
      </ol>
    </Gaveta>
  );
}

/* ---------------------------------------------------------------- abrir pelo painel */

function NovaTroca({ motivos, fechar, aberta }: { motivos: Motivo[]; fechar: () => void; aberta: (id: string) => void }) {
  const [numero, setNumero] = useState("");
  const [pedido, setPedido] = useState<PedidoAchado | null>(null);
  const [qtds, setQtds] = useState<Record<string, number>>({});
  const tipo: TipoTroca = "devolucao";
  const [motivoId, setMotivoId] = useState("");
  const [descricao, setDescricao] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const buscar = async () => {
    setErro("");
    const n = Number(numero.replace(/\D/g, ""));
    const p = n ? await acoes.buscarPedido(n) : null;
    if (!p) return setErro("Pedido não encontrado.");
    if (!p.pago) return setErro("Este pedido não está pago: não dá para abrir troca.");
    setPedido(p);
    setQtds({});
  };
  const salvar = async () => {
    if (!pedido) return;
    setOcupado(true);
    setErro("");
    const r = await acoes.abrirTroca(pedido.numero, { tipo, motivoId, descricao, itens: Object.entries(qtds).map(([pedidoItemId, qtd]) => ({ pedidoItemId, qtd })) });
    setOcupado(false);
    if (!r.ok) return setErro(r.erro);
    aberta(r.id);
  };

  return (
    <Gaveta
      titulo="Abrir troca pelo painel"
      sub="Para quem pediu por telefone, WhatsApp ou na loja. Vale mesmo fora do prazo (fica o aviso)."
      fechar={fechar}
      rodape={
        <>
          <Botao tom="ghost" onClick={fechar}>
            Cancelar
          </Botao>
          <Botao disabled={!pedido || !motivoId || ocupado || !Object.values(qtds).some((q) => q > 0)} onClick={() => void salvar()}>
            {ocupado ? "Abrindo…" : "Abrir troca"}
          </Botao>
        </>
      }
    >
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void buscar();
        }}
      >
        <CampoPainel className="flex-1" label="Número do pedido" inputMode="numeric" value={numero} onChange={(e) => setNumero(e.target.value)} autoFocus />
        <Botao tom="ghost">Buscar</Botao>
      </form>
      {pedido && (
        <div className="mt-5 grid gap-4">
          <p className="text-sm">
            Pedido <strong>#{pedido.numero}</strong> de {data(pedido.criadoEm)} · {pedido.nome}
          </p>
          <ul className="space-y-2">
            {pedido.itens.map((i) => (
              <li key={i.id} className="tile flex items-center gap-3 p-3 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{i.nome}</span>
                  <span className="text-xs text-muted">
                    {[i.variacaoTexto, `comprou ${i.qtd}`].filter(Boolean).join(" · ")}
                    {i.disponivel < i.qtd && ` · ${i.qtd - i.disponivel} já em outra troca`}
                  </span>
                </span>
                <label className="flex items-center gap-1.5 text-xs">
                  Qtd.
                  <input
                    type="number"
                    min={0}
                    max={i.disponivel}
                    disabled={!i.disponivel}
                    value={qtds[i.id] ?? 0}
                    onChange={(e) => setQtds({ ...qtds, [i.id]: Math.max(0, Math.min(i.disponivel, Number(e.target.value) || 0)) })}
                    className="campo h-9 w-16 rounded-lg px-2 text-sm"
                    aria-label={`Quantidade de ${i.nome}`}
                  />
                </label>
              </li>
            ))}
          </ul>
          <SelectPainel label="Motivo" value={motivoId} onChange={(e) => setMotivoId(e.target.value)} opcoes={[{ valor: "", rotulo: "Escolha" }, ...motivos.map((m) => ({ valor: m.id, rotulo: m.nome }))]} />
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-ink-2">O que o cliente contou (opcional)</span>
            <textarea value={descricao} onChange={(e) => setDescricao(e.target.value)} maxLength={1000} className="campo h-20 w-full resize-none rounded-xl p-3 text-sm" />
          </label>
        </div>
      )}
      {erro && (
        <p role="alert" className="mt-4 rounded-xl bg-danger-50 px-3 py-2 text-sm font-medium text-danger">
          {erro}
        </p>
      )}
    </Gaveta>
  );
}

/* ---------------------------------------------------------------- motivos */

function Motivos({ motivos, fechar }: { motivos: Motivo[]; fechar: () => void }) {
  const router = useRouter();
  const [novo, setNovo] = useState("");
  const [erro, setErro] = useState("");
  const salvar = async (m: { id?: string; nome: string; ativo: boolean }) => {
    setErro("");
    const r = await acoes.salvarMotivo(m);
    if (!r.ok) return setErro(r.erro);
    if (!m.id) setNovo("");
    router.refresh();
  };
  return (
    <Gaveta titulo="Motivos de troca" sub="Os ativos aparecem para o cliente. Desativar não apaga o histórico." fechar={fechar}>
      <ul className="space-y-2">
        {motivos.map((m) => (
          <li key={m.id} className="tile flex items-center gap-3 p-3 text-sm">
            <span className={cn("min-w-0 flex-1 font-medium", !m.ativo && "text-muted line-through")}>{m.nome}</span>
            <Botao tom="ghost" tamanho="card" onClick={() => void salvar({ id: m.id, nome: m.nome, ativo: !m.ativo })}>
              {m.ativo ? "Desativar" : "Ativar"}
            </Botao>
          </li>
        ))}
      </ul>
      <form
        className="mt-5 flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar({ nome: novo, ativo: true });
        }}
      >
        <CampoPainel className="flex-1" label="Novo motivo" value={novo} onChange={(e) => setNovo(e.target.value)} maxLength={60} />
        <Botao disabled={novo.trim().length < 3}>Adicionar</Botao>
      </form>
      {erro && (
        <p role="alert" className="mt-3 rounded-xl bg-danger-50 px-3 py-2 text-sm font-medium text-danger">
          {erro}
        </p>
      )}
    </Gaveta>
  );
}
