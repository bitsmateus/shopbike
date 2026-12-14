"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { reais } from "@/lib/format";
import { ehCorreios, rotuloAcao, type AcaoExpedicao } from "@/modules/expedicao";
import { avancarNaExpedicao, liberarRetidoNaExpedicao, verFichaExpedicao } from "@/modules/expedicao/acoes";
import type { CardExpedicao, FichaPedido } from "@/modules/expedicao/repositorio";
import { formatarCep } from "@/modules/pedidos";
import { Icon, type IconName } from "@/ui/icons";
import { Gaveta } from "@/ui/painel/controles";
import { Chip } from "@/ui/painel/ui";

type Props = {
  card: CardExpedicao;
  /** ação que abriu a ficha (o campo dela recebe o foco) */
  foco?: AcaoExpedicao;
  podeLiberar: boolean;
  copiar: (texto: string, rotulo: string) => void;
  avisar: (texto: string) => void;
  /** Só quando o pedido tem nota e não é retirada na loja. */
  etiqueta?: { imprimir: () => void; baixar: () => void };
  fechar: () => void;
};

const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", " às");
const campo = "h-10 w-full rounded-full bg-white px-4 text-sm ring-1 ring-line-2 outline-none focus:ring-2 focus:ring-ink";
const botaoInk = "inline-flex h-10 items-center justify-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-ink-2 disabled:opacity-50";

function Secao({ icone, titulo, children, acao }: { icone: IconName; titulo: string; children: React.ReactNode; acao?: React.ReactNode }) {
  return (
    <section className="rounded-[var(--radius-tile)] bg-snow p-4 ring-1 ring-line">
      <div className="mb-3 flex items-center gap-2">
        <Icon name={icone} className="size-4 text-muted" />
        <h3 className="text-sm font-bold">{titulo}</h3>
        {acao && <span className="ml-auto">{acao}</span>}
      </div>
      {children}
    </section>
  );
}

function Campo({ rotulo, valor, copiar }: { rotulo: string; valor: React.ReactNode; copiar?: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
      <dt className="shrink-0 text-muted">{rotulo}</dt>
      <dd className="flex min-w-0 items-center gap-1 text-right font-medium">
        <span className="break-words">{valor}</span>
        {copiar && (
          <button onClick={copiar} className="grid size-7 shrink-0 place-items-center rounded-full hover:bg-white" aria-label={`Copiar ${rotulo.toLowerCase()}`} title="Copiar">
            <Icon name="copy" className="size-3.5" />
          </button>
        )}
      </dd>
    </div>
  );
}

/** Ficha do pedido na expedição: tudo o que a equipe precisa para separar, faturar, embalar e despachar. */
export function FichaExpedicao({ card, foco, podeLiberar, copiar, avisar, etiqueta, fechar }: Props) {
  const [f, setF] = useState<FichaPedido | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [nf, setNf] = useState("");
  const [transportadora, setTransportadora] = useState(ehCorreios(card.envio) && !/correios/i.test(card.envio) ? `Correios ${card.envio}` : card.envio);
  const [codigo, setCodigo] = useState("");
  const [motivo, setMotivo] = useState("");
  const [ocupado, iniciar] = useTransition();
  const refNf = useRef<HTMLInputElement>(null);
  const refCodigo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let vivo = true;
    verFichaExpedicao(card.id).then(
      (r) => vivo && (r ? setF(r) : setErroCarga("Pedido não encontrado.")),
      () => vivo && setErroCarga("Não foi possível abrir a ficha. Tente de novo."),
    );
    return () => {
      vivo = false;
    };
  }, [card.id]);
  useEffect(() => {
    if (foco === "nf") refNf.current?.focus();
    if (foco === "despachar") refCodigo.current?.focus();
  }, [foco, f]);

  const fazer = (acao: AcaoExpedicao, dados: { nf?: string; transportadora?: string; codigo?: string } = {}) =>
    iniciar(async () => {
      setErro(null);
      const r = await avancarNaExpedicao({ id: card.id, acao, ...dados });
      if (!r.ok) return setErro(r.erro);
      avisar(`#${card.numero}: ${rotuloAcao(acao, card.retirada).toLowerCase()}`);
      if (acao === "entregar" || acao === "despachar") fechar();
    });
  const liberar = () =>
    iniciar(async () => {
      setErro(null);
      const r = await liberarRetidoNaExpedicao(card.id, motivo);
      if (!r.ok) return setErro(r.erro);
      avisar(`#${card.numero} liberado para despacho`);
    });

  const simples = card.acoes.filter((a) => a !== "nf" && a !== "despachar");
  const e = f?.entrega;
  const enderecoCompleto = e ? `${e.endereco}, ${e.bairro}, ${e.cidade}/${e.uf}, CEP ${formatarCep(e.cep)}` : "";
  const whats = f?.contato.whatsapp.replace(/\D/g, "") ?? "";
  const subtotal = f?.itensLista.reduce((s, i) => s + i.precoCentavos * i.qtd, 0) ?? 0;

  return (
    <Gaveta
      titulo={
        <span className="flex flex-wrap items-center gap-2">
          Pedido #{card.numero}
          {card.etapa && <Chip tom="info">{card.etapa}</Chip>}
          {card.retido && <Chip tom="red">Retido</Chip>}
        </span>
      }
      sub={f ? `${dataHora(f.criadoEm)} · ${f.canal}` : "Carregando…"}
      fechar={fechar}
      largura="max-w-[620px]"
      rodape={
        <>
          {whats && (
            <a href={`https://wa.me/55${whats}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold ring-1 ring-line-2 hover:bg-snow">
              <Icon name="whatsapp" className="size-4" /> WhatsApp do cliente
            </a>
          )}
          <Link href={`/admin/pedidos?pedido=${card.numero}`} className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-ink-2">
            Abrir pedido completo <Icon name="chevronRight" className="size-4" />
          </Link>
        </>
      }
    >
      <div className="space-y-3">
        {erro && (
          <p role="alert" className="flex items-start gap-1.5 rounded-[var(--radius-tile)] bg-danger-50 px-3 py-2.5 text-sm font-semibold text-danger">
            <Icon name="alert" className="mt-0.5 size-4 shrink-0" /> {erro}
          </p>
        )}

        {card.retido && (
          <Secao icone="alert" titulo="Retido pelo antifraude">
            <p className="text-sm">Depois do pagamento, um dado deste pedido entrou na lista de bloqueio. Nada sai até o antifraude liberar.</p>
            {podeLiberar ? (
              <form
                className="mt-3 space-y-2"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  liberar();
                }}
              >
                <label className="block text-sm font-semibold" htmlFor="motivo-liberar">
                  Por que liberar
                </label>
                <textarea id="motivo-liberar" value={motivo} onChange={(ev) => setMotivo(ev.target.value)} maxLength={300} rows={2} className="w-full rounded-[var(--radius-tile)] bg-white p-3 text-sm ring-1 ring-line-2 outline-none focus:ring-2 focus:ring-ink" />
                <button type="submit" disabled={ocupado} className={botaoInk}>
                  Liberar para despacho
                </button>
              </form>
            ) : (
              <p className="mt-2 text-xs text-muted">Peça a quem cuida do antifraude para liberar (ou não) este pedido.</p>
            )}
          </Secao>
        )}

        {/* Próximo passo: os botões e campos da etapa (o mesmo que arrastar o card) */}
        {!card.retido && card.acoes.length > 0 && (
          <Secao icone="box" titulo="Próximo passo">
            <div className="space-y-3">
              {card.acoes.includes("nf") && (
                <form
                  className="space-y-2"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    fazer("nf", { nf });
                  }}
                >
                  <label className="block text-sm font-semibold" htmlFor="nf">
                    Número da nota fiscal
                  </label>
                  <div className="flex gap-2">
                    <input id="nf" ref={refNf} value={nf} onChange={(ev) => setNf(ev.target.value)} inputMode="numeric" autoComplete="off" maxLength={12} className={campo} placeholder="Ex.: 12345" />
                    <button type="submit" disabled={ocupado} className={botaoInk}>
                      Informar
                    </button>
                  </div>
                  <p className="text-xs text-muted">Emitida na Bruning. Com o envio de vendas à Bruning ligado, o pedido passa a faturado sozinho.</p>
                </form>
              )}
              {card.acoes.includes("despachar") && (
                <form
                  className="space-y-2"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    fazer("despachar", { transportadora, codigo });
                  }}
                >
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="block text-sm">
                      <span className="mb-1 block font-semibold">Quem leva</span>
                      <input value={transportadora} onChange={(ev) => setTransportadora(ev.target.value)} maxLength={60} autoComplete="off" className={campo} />
                    </label>
                    <label className="block text-sm">
                      <span className="mb-1 block font-semibold">{ehCorreios(transportadora) ? "Código de rastreio" : "Rastreio ou minuta"}</span>
                      <input ref={refCodigo} value={codigo} onChange={(ev) => setCodigo(ev.target.value)} maxLength={40} autoComplete="off" className={`${campo} uppercase`} placeholder={ehCorreios(transportadora) ? "AB123456789BR" : ""} />
                    </label>
                  </div>
                  <button type="submit" disabled={ocupado} className={botaoInk}>
                    <Icon name="truck" className="size-4" /> Despachar
                  </button>
                  <p className="text-xs text-muted">O cliente vê o código na página do pedido.</p>
                </form>
              )}
              {simples.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {simples.map((a) => (
                    <button key={a} type="button" disabled={ocupado} onClick={() => fazer(a)} className={botaoInk}>
                      {rotuloAcao(a, card.retirada)} <Icon name="chevronRight" className="size-4" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </Secao>
        )}

        {erroCarga && <p className="text-sm text-danger">{erroCarga}</p>}
        {f && (
          <>
            <Secao
              icone="user"
              titulo="Cliente"
              acao={
                <Link href={`/admin/clientes/${f.clienteId}`} className="text-xs font-semibold underline-offset-4 hover:underline">
                  Ver perfil completo
                </Link>
              }
            >
              <p className="text-lg leading-tight font-bold">{f.contato.nome}</p>
              <dl className="mt-2 divide-y divide-line">
                <Campo rotulo={f.contato.documento.replace(/\D/g, "").length > 11 ? "CNPJ" : "CPF"} valor={f.contato.documento} />
                <Campo rotulo="E-mail" valor={f.contato.email} copiar={() => copiar(f.contato.email, "E-mail")} />
                <Campo rotulo="WhatsApp" valor={f.contato.whatsapp} copiar={() => copiar(f.contato.whatsapp, "Telefone")} />
              </dl>
            </Secao>

            <Secao icone="truck" titulo="Entrega">
              <dl className="divide-y divide-line">
                <Campo rotulo="Forma" valor={f.prazo ? `${f.envio} · ${f.prazo}` : f.envio} />
                {f.retirada || !e ? (
                  <Campo rotulo="Retira" valor={`${f.contato.nome} (titular, com documento)`} />
                ) : (
                  <>
                    <Campo rotulo="Destinatário" valor={e.destinatario} />
                    <Campo rotulo="Endereço" valor={e.endereco} copiar={() => copiar(enderecoCompleto, "Endereço")} />
                    <Campo rotulo="Bairro" valor={e.bairro} />
                    <Campo rotulo="Cidade" valor={`${e.cidade}/${e.uf}`} />
                    <Campo rotulo="CEP" valor={formatarCep(e.cep)} />
                  </>
                )}
                {f.transportadora && <Campo rotulo="Despachado por" valor={f.transportadora} />}
                {f.codigo && <Campo rotulo="Rastreio" valor={f.codigo} copiar={() => copiar(f.codigo!, "Rastreio")} />}
              </dl>
              {etiqueta ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button onClick={etiqueta.imprimir} className="inline-flex h-9 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-ink-2">
                    <Icon name="doc" className="size-4" /> Imprimir etiqueta
                  </button>
                  <button onClick={etiqueta.baixar} className="inline-flex h-9 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-line-2 hover:bg-snow">
                    <Icon name="download" className="size-4" /> Baixar PDF
                  </button>
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted">{f.retirada ? "Retirada na loja: sem etiqueta de envio." : card.retido ? "Retido: sem etiqueta até o antifraude liberar." : "A etiqueta libera depois da nota fiscal."}</p>
              )}
            </Secao>

            <Secao icone="box" titulo={`Itens (${f.itens})`}>
              <ul className="divide-y divide-line">
                {f.itensLista.map((i) => (
                  <li key={`${i.sku}-${i.variacao}`} className="flex items-start gap-3 py-2 text-sm">
                    <span className="grid h-7 min-w-7 shrink-0 place-items-center rounded-full bg-white px-1.5 text-xs font-bold ring-1 ring-line tabular">{i.qtd}×</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{i.nome}</span>
                      <span className="text-xs text-muted">
                        SKU {i.sku}
                        {i.variacao ? ` · ${i.variacao}` : ""}
                      </span>
                    </span>
                    <span className="font-semibold tabular">{reais(i.precoCentavos * i.qtd)}</span>
                  </li>
                ))}
              </ul>
              <dl className="mt-2 border-t border-line pt-2 text-sm tabular">
                <div className="flex justify-between py-0.5">
                  <dt className="text-muted">Produtos</dt>
                  <dd>{reais(subtotal)}</dd>
                </div>
                <div className="flex justify-between py-0.5">
                  <dt className="text-muted">Frete</dt>
                  <dd>{f.freteCentavos ? reais(f.freteCentavos) : "Grátis"}</dd>
                </div>
                <div className="flex justify-between py-0.5 text-base font-bold">
                  <dt>Total pago</dt>
                  <dd>{reais(f.totalCentavos)}</dd>
                </div>
              </dl>
            </Secao>

            <Secao icone="card" titulo="Pagamento e nota fiscal">
              <dl className="divide-y divide-line">
                <Campo rotulo="Forma" valor={f.pagamento.parcelas > 1 && !f.pagamento.detalhe ? `${f.pagamento.forma} em ${f.pagamento.parcelas}x` : f.pagamento.forma} />
                {f.pagamento.detalhe && <Campo rotulo="Detalhe" valor={f.pagamento.detalhe} />}
                <Campo rotulo="Nota fiscal" valor={f.nf ? `NF ${f.nf}` : f.nfBruning ? "Emitida na Bruning" : card.etapa === "Separar" || card.etapa === "Aguardando NF" ? "Aguardando" : "Emitida"} />
              </dl>
            </Secao>

            {f.historico.length > 0 && (
              <Secao icone="clock" titulo="Histórico">
                <ol className="space-y-2 text-sm">
                  {f.historico.map((h, i) => (
                    <li key={i}>
                      <span className="font-medium">{h.motivo || h.para}</span>
                      <span className="block text-xs text-muted">
                        {dataHora(h.quando)} · {h.quem}
                      </span>
                    </li>
                  ))}
                </ol>
              </Secao>
            )}
          </>
        )}
      </div>
    </Gaveta>
  );
}
