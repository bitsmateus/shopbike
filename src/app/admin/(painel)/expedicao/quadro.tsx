"use client";

import { useState, useTransition } from "react";
import { cn } from "@/lib/format";
import { acaoPedeDados, ETAPAS, rotuloAcao, type AcaoExpedicao, type Etapa } from "@/modules/expedicao";
import { avancarNaExpedicao, etiquetasImpressas } from "@/modules/expedicao/acoes";
import type { CardExpedicao } from "@/modules/expedicao/repositorio";
import { Icon } from "@/ui/icons";
import { useAviso } from "@/ui/painel/controles";
import { BarraLote, Botao, Chip, plural, pontoSignificado, type Significado } from "@/ui/painel/ui";
import { FichaExpedicao } from "./ficha";

/* Cor de cada etapa vem do mapa único de significado (o mesmo dos status de pedido):
   em andamento = azul, esperando terceiro = âmbar, etapa interna = cinza, pronto = preto. */
const etapas: { id: Etapa; titulo: string; sub: string; significado: Significado }[] = [
  { id: "Separar", titulo: "Separar", sub: "Pagos e aprovados no antifraude", significado: "info" },
  { id: "Aguardando NF", titulo: "Aguardando NF", sub: "Separados, falta a nota fiscal", significado: "alerta" },
  { id: "Etiqueta", titulo: "Etiqueta", sub: "Nota emitida, falta etiqueta", significado: "neutro" },
  { id: "Pronto", titulo: "Pronto", sub: "Embalado, aguardando coleta ou retirada", significado: "destaque" },
  { id: "Enviado", titulo: "Enviado", sub: "Em trânsito (últimos 7 dias)", significado: "info" },
];

/** Quantos cards cada coluna mostra antes do "+N pedidos". */
const LIMITE = 5;

const URL_ETIQUETAS = "/admin/expedicao/etiquetas";
const urlEtiquetas = (cs: CardExpedicao[], baixar = false) => `${URL_ETIQUETAS}?pedidos=${cs.map((c) => c.numero).join(",")}${baixar ? "&baixar=1" : ""}`;
/** Retirada na loja não tem etiqueta de envio; sem nota fiscal o pedido ainda não pode ser etiquetado. */
const temEtiqueta = (c: CardExpedicao) => !c.retirada && !c.retido && (c.etapa === "Etiqueta" || c.etapa === "Pronto" || c.etapa === "Enviado");

/**
 * Imprime direto: carrega o PDF num quadro escondido e abre a janela de impressão do navegador,
 * sem abrir outra aba. (Impressão sem nenhuma janela exige um programa local, como o QZ Tray.)
 */
function imprimirPdf(url: string, falhou: () => void) {
  document.getElementById("sb-impressao")?.remove();
  const f = document.createElement("iframe");
  f.id = "sb-impressao";
  f.title = "Impressão de etiquetas";
  f.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
  f.src = url;
  f.onload = () => {
    try {
      f.contentWindow?.focus();
      f.contentWindow?.print();
    } catch {
      falhou();
    }
  };
  document.body.appendChild(f);
}

function baixarPdf(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Arrastar para a coluna seguinte = a ação daquela passagem. Voltar etapa não existe. */
function acaoAoMover(c: CardExpedicao, para: Etapa): { acao: AcaoExpedicao } | { erro: string } | null {
  if (c.etapa === para) return null;
  if (c.retido) return { erro: `#${c.numero} está retido pelo antifraude: abra a ficha.` };
  const de = ETAPAS.indexOf(c.etapa!);
  const ate = ETAPAS.indexOf(para);
  if (ate < de) return { erro: `#${c.numero}: não dá para voltar de etapa.` };
  const quer: AcaoExpedicao | null = para === "Aguardando NF" ? "separar" : para === "Etiqueta" ? "nf" : para === "Pronto" ? "pronto" : para === "Enviado" ? "despachar" : null;
  if (!quer) return { erro: "Etapa inválida." };
  if (c.retirada && para === "Enviado") return { erro: `#${c.numero} é retirada na loja: marque como entregue ao titular na ficha.` };
  if (!c.acoes.includes(quer)) return { erro: c.status === "pago" || c.status === "em_separacao" ? `#${c.numero} ainda não tem nota fiscal: informe a nota antes de ir para "${para}".` : `#${c.numero} não pode ir para "${para}" agora.` };
  return { acao: quer };
}

export function QuadroExpedicao({ cards, podeLiberar }: { cards: CardExpedicao[]; podeLiberar: boolean }) {
  const [sel, setSel] = useState<string[]>([]);
  const [abertas, setAbertas] = useState<Etapa[]>([]);
  const [aberto, setAberto] = useState<{ id: string; foco?: AcaoExpedicao } | null>(null);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<Etapa | null>(null);
  const [ocupado, iniciar] = useTransition();
  const { avisar, aviso } = useAviso();

  const fazer = (c: CardExpedicao, acao: AcaoExpedicao) => {
    if (acaoPedeDados(acao)) return setAberto({ id: c.id, foco: acao });
    iniciar(async () => {
      const r = await avancarNaExpedicao({ id: c.id, acao });
      avisar(r.ok ? `#${c.numero}: ${rotuloAcao(acao, c.retirada).toLowerCase()}` : r.erro);
    });
  };
  const copiar = async (texto: string, rotulo = "Rastreio") => {
    try {
      await navigator.clipboard.writeText(texto);
      avisar(`${rotulo} copiado`);
    } catch {
      avisar("Não foi possível copiar: selecione o texto e use Ctrl C");
    }
  };
  /** Move um card para outra etapa arrastando (as que pedem dados abrem a ficha). */
  const moverPara = (id: string, para: Etapa) => {
    const c = cards.find((x) => x.id === id);
    if (!c) return;
    const m = acaoAoMover(c, para);
    if (!m) return;
    if ("erro" in m) return avisar(m.erro);
    fazer(c, m.acao);
  };
  /** Imprime as etiquetas; as que estavam na etapa Etiqueta passam para Pronto. */
  const imprimir = (cs: CardExpedicao[]) => {
    imprimirPdf(urlEtiquetas(cs), () => window.open(urlEtiquetas(cs), "_blank", "noopener"));
    setSel((s) => s.filter((x) => !cs.some((c) => c.id === x)));
    const naEtapa = cs.filter((c) => c.etapa === "Etiqueta");
    if (!naEtapa.length) return avisar(`${plural(cs.length, "etiqueta enviada", "etiquetas enviadas")} para a impressora`);
    iniciar(async () => {
      const r = await etiquetasImpressas(naEtapa.map((c) => c.id));
      avisar(r.ok ? `${plural(cs.length, "etiqueta enviada", "etiquetas enviadas")} para a impressora` : r.erro);
    });
  };
  const baixar = (cs: CardExpedicao[]) => {
    baixarPdf(urlEtiquetas(cs, true));
    avisar(`PDF com ${plural(cs.length, "etiqueta", "etiquetas")} baixado`);
  };
  const arrastandoCard = cards.find((c) => c.id === arrastando);
  const etiquetas = cards.filter((c) => c.etapa === "Etiqueta" && temEtiqueta(c) && sel.includes(c.id));
  const cardAberto = cards.find((c) => c.id === aberto?.id);

  return (
    <>
      <p className="-mt-2 mb-3 flex items-center gap-1.5 text-sm font-medium text-muted">
        <Icon name="info" className="size-3.5 shrink-0" />
        Pedidos em análise no antifraude não aparecem aqui: nada é despachado antes da aprovação.
      </p>

      <div className={cn("scrollbar-none -mx-1 flex items-start gap-3 overflow-x-auto px-1 pb-2 xl:grid xl:grid-cols-5 xl:overflow-visible", ocupado && "cursor-progress")} aria-busy={ocupado}>
        {etapas.map((e) => {
          const lista = cards.filter((c) => c.etapa === e.id);
          const aberta = abertas.includes(e.id);
          const visiveis = aberta ? lista : lista.slice(0, LIMITE);
          const resto = lista.length - visiveis.length;
          const movimento = arrastandoCard ? acaoAoMover(arrastandoCard, e.id) : null;
          return (
            <section
              key={e.id}
              aria-labelledby={`col-${e.id}`}
              onDragOver={(ev) => {
                if (!arrastando) return;
                ev.preventDefault();
                ev.dataTransfer.dropEffect = "move";
                if (alvo !== e.id) setAlvo(e.id);
              }}
              onDragLeave={(ev) => {
                if (!ev.currentTarget.contains(ev.relatedTarget as Node)) setAlvo((a) => (a === e.id ? null : a));
              }}
              onDrop={(ev) => {
                ev.preventDefault();
                const id = arrastando ?? ev.dataTransfer.getData("text/plain");
                setAlvo(null);
                setArrastando(null);
                if (id) moverPara(id, e.id);
              }}
              className={cn(
                "glass flex min-h-60 w-[272px] shrink-0 flex-col rounded-[var(--radius-card)] p-3 transition xl:w-auto",
                alvo === e.id && movimento && ("erro" in movimento ? "ring-2 ring-danger" : "ring-2 ring-ink"),
              )}
            >
              <header className="px-1 pt-0.5 pb-3">
                <div className="flex items-center gap-2">
                  <span className={cn("size-2 shrink-0 rounded-full", pontoSignificado[e.significado])} aria-hidden />
                  <h2 id={`col-${e.id}`} className="text-base font-bold">
                    {e.titulo}
                  </h2>
                  <span className="ml-auto rounded-full bg-snow px-2 py-0.5 text-xs font-bold ring-1 ring-line tabular" aria-label={plural(lista.length, "pedido", "pedidos")}>
                    {lista.length}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted">{e.sub}</p>
              </header>

              <ul
                className={cn(
                  "flex flex-col gap-2",
                  aberta && lista.length > LIMITE && "fila-scroll -mr-1.5 max-h-[60dvh] overflow-y-auto pr-1.5 pb-6 [mask-image:linear-gradient(to_bottom,black_calc(100%-24px),transparent)]",
                )}
              >
                {visiveis.map((c) => {
                  const prox = c.acoes[0];
                  const marcado = sel.includes(c.id);
                  const comNota = c.nf || c.nfBruning || c.etapa === "Etiqueta" || c.etapa === "Pronto" || c.etapa === "Enviado";
                  return (
                    <li
                      key={c.id}
                      draggable={!c.retido}
                      tabIndex={0}
                      aria-label={`Pedido ${c.numero}, ${c.cliente}. Enter abre a ficha.`}
                      onDragStart={(ev) => {
                        ev.dataTransfer.setData("text/plain", c.id);
                        ev.dataTransfer.effectAllowed = "move";
                        setArrastando(c.id);
                      }}
                      onDragEnd={() => {
                        setArrastando(null);
                        setAlvo(null);
                      }}
                      onClick={(ev) => {
                        if ((ev.target as HTMLElement).closest("button, a, input, label")) return;
                        setAberto({ id: c.id });
                      }}
                      onKeyDown={(ev) => {
                        if (ev.target === ev.currentTarget && ev.key === "Enter") setAberto({ id: c.id });
                      }}
                      className={cn(
                        "rounded-[var(--radius-tile)] bg-snow p-3 ring-1 transition hover:bg-white",
                        c.retido ? "cursor-pointer" : "cursor-grab active:cursor-grabbing",
                        marcado ? "ring-2 ring-ink" : "ring-line hover:ring-line-2",
                        arrastando === c.id && "opacity-40",
                      )}
                    >
                      <div className="flex items-start gap-2">
                        {c.etapa === "Etiqueta" && temEtiqueta(c) && (
                          <label className="-m-1.5 grid size-8 shrink-0 cursor-pointer place-items-center" title="Selecionar para imprimir em lote">
                            <input
                              type="checkbox"
                              aria-label={`Selecionar pedido ${c.numero} para impressão em lote`}
                              checked={marcado}
                              onChange={(ev) => setSel((s) => (ev.target.checked ? [...s, c.id] : s.filter((x) => x !== c.id)))}
                              className="size-[18px] cursor-pointer accent-[var(--color-ink)]"
                            />
                          </label>
                        )}
                        <div className="min-w-0 flex-1">
                          <span className="text-base font-bold tabular">#{c.numero}</span>
                          <p className="truncate text-sm">{c.cliente}</p>
                        </div>
                        <span className="pt-1 text-xs whitespace-nowrap text-muted">{plural(c.itens, "item", "itens")}</span>
                      </div>

                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Chip>
                          <Icon name={c.retirada ? "store" : "truck"} className="size-3.5" /> {c.retirada ? "Retirada na loja" : c.envio}
                        </Chip>
                        <Chip tom={comNota ? "ok" : "warn"}>{c.nf ? `NF ${c.nf}` : comNota ? "NF ok" : "Sem NF"}</Chip>
                      </div>

                      {c.retido && (
                        <p className="mt-2 flex items-start gap-1.5 rounded-[var(--radius-tile)] bg-danger-50 px-2.5 py-2 text-xs font-semibold text-danger">
                          <Icon name="alert" className="mt-px size-3.5 shrink-0" /> Retido: dado na lista de bloqueio depois do pagamento. Abra a ficha.
                        </p>
                      )}

                      {c.codigo && (
                        <button
                          onClick={() => copiar(c.codigo!)}
                          title="Copiar código de rastreio"
                          className="-mx-1.5 mt-1.5 inline-flex h-8 items-center gap-1.5 rounded-full px-1.5 text-xs font-semibold text-ink hover:bg-white"
                        >
                          <span className="text-muted">Rastreio</span>
                          <span className="tabular">{c.codigo}</span>
                          <Icon name="copy" className="size-3.5" />
                        </button>
                      )}

                      {c.etapa === "Etiqueta" && temEtiqueta(c) ? (
                        <div className="mt-2.5 flex gap-1.5">
                          <Botao tamanho="card" className="flex-1" disabled={ocupado} onClick={() => imprimir([c])}>
                            <Icon name="doc" className="size-3.5" /> Imprimir etiqueta
                          </Botao>
                          <Botao tom="ghost" tamanho="card" onClick={() => baixar([c])} aria-label={`Baixar etiqueta do pedido ${c.numero} em PDF`} title="Baixar PDF">
                            <Icon name="download" className="size-3.5" />
                          </Botao>
                        </div>
                      ) : (
                        prox && (
                          <Botao tamanho="card" className="mt-2.5 w-full" disabled={ocupado} onClick={() => fazer(c, prox)}>
                            {rotuloAcao(prox, c.retirada)} <Icon name="chevronRight" className="size-3.5" />
                          </Botao>
                        )
                      )}
                      {(c.etapa === "Pronto" || c.etapa === "Enviado") && temEtiqueta(c) && (
                        <div className="mt-1.5 flex items-center gap-1 text-xs">
                          <span className="text-muted">Etiqueta:</span>
                          <button onClick={() => imprimir([c])} className="rounded-full px-2 py-1 font-semibold hover:bg-white">
                            Reimprimir
                          </button>
                          <button onClick={() => baixar([c])} className="rounded-full px-2 py-1 font-semibold hover:bg-white">
                            Baixar PDF
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
                {lista.length === 0 && <li className="rounded-[var(--radius-tile)] border border-dashed border-line-2 p-4 text-center text-xs text-muted">Nenhum pedido nesta etapa</li>}
              </ul>

              {lista.length > LIMITE && (
                <button
                  onClick={() => setAbertas((a) => (aberta ? a.filter((x) => x !== e.id) : [...a, e.id]))}
                  className="mt-2 h-8 rounded-full text-sm font-semibold text-ink hover:bg-snow"
                >
                  {aberta ? "Mostrar menos" : `+${plural(resto, "pedido", "pedidos")}`}
                </button>
              )}
            </section>
          );
        })}
      </div>

      {etiquetas.length > 0 && (
        <BarraLote
          texto={plural(etiquetas.length, "etiqueta selecionada", "etiquetas selecionadas")}
          acoes={[
            { rotulo: `Imprimir etiquetas (${etiquetas.length})`, icone: "doc", onClick: () => imprimir(etiquetas) },
            { rotulo: "Baixar PDF", icone: "download", onClick: () => baixar(etiquetas) },
          ]}
          limpar={() => setSel([])}
        />
      )}
      {cardAberto && (
        <FichaExpedicao
          key={`${cardAberto.id}-${cardAberto.status}-${cardAberto.etapa}-${cardAberto.retido}`}
          card={cardAberto}
          foco={aberto?.foco}
          podeLiberar={podeLiberar}
          copiar={copiar}
          avisar={avisar}
          etiqueta={temEtiqueta(cardAberto) ? { imprimir: () => imprimir([cardAberto]), baixar: () => baixar([cardAberto]) } : undefined}
          fechar={() => setAberto(null)}
        />
      )}
      {aviso}
    </>
  );
}
