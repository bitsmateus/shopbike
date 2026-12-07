"use client";

import { useState } from "react";
import { expedicao } from "@/mock/painel";
import { cn } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { useAviso } from "@/ui/painel/controles";
import { BarraLote, Botao, Chip, plural, pontoSignificado, type Significado } from "@/ui/painel/ui";
import { fichaDoPedido } from "./detalhe";
import { FichaExpedicao } from "./ficha";

/* Cor de cada etapa vem do mapa único de significado (o mesmo dos status de pedido):
   em andamento = azul, esperando terceiro = âmbar, etapa interna = cinza, pronto = preto. */
const etapas: { id: Etapa; titulo: string; sub: string; significado: Significado }[] = [
  { id: "Separar", titulo: "Separar", sub: "Pagos e aprovados no antifraude", significado: "info" },
  { id: "Aguardando NF", titulo: "Aguardando NF", sub: "Aguardando a nota fiscal da Bruning", significado: "alerta" },
  { id: "Etiqueta", titulo: "Etiqueta", sub: "Nota emitida, falta etiqueta", significado: "neutro" },
  { id: "Pronto", titulo: "Pronto", sub: "Embalado, aguardando coleta ou retirada", significado: "destaque" },
  { id: "Enviado", titulo: "Enviado", sub: "Em trânsito, rastreio automático", significado: "info" },
];

type Etapa = "Separar" | "Aguardando NF" | "Etiqueta" | "Pronto" | "Enviado";
type CardExp = { pedido: string; cliente: string; itens: number; envio: string; etapa: Etapa; nf: boolean; obs?: string; rastreio?: string };

/** Quantos cards cada coluna mostra antes do "+N pedidos". */
const LIMITE = 5;

const URL_ETIQUETAS = "/admin/expedicao/etiquetas";
const urlEtiquetas = (ids: string[], baixar = false) => `${URL_ETIQUETAS}?pedidos=${ids.join(",")}${baixar ? "&baixar=1" : ""}`;
/** Retirada na loja não tem etiqueta de envio; sem nota fiscal o pedido ainda não pode ser etiquetado. */
const temEtiqueta = (c: CardExp) => c.nf && c.envio !== "Retirada na loja";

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

const ORDEM: Etapa[] = ["Separar", "Aguardando NF", "Etiqueta", "Pronto", "Enviado"];

/** Regra única do arrastar e do seletor da ficha: sem nota fiscal o pedido não passa de "Aguardando NF". */
function erroAoMover(c: CardExp, para: Etapa): string | null {
  if (c.etapa === para) return null;
  if (!c.nf && ORDEM.indexOf(para) >= ORDEM.indexOf("Etiqueta")) return `#${c.pedido} ainda não tem nota fiscal: espere a Bruning emitir antes de ir para "${para}".`;
  return null;
}

const proxima: Record<Etapa, { para: Etapa; rotulo: string } | null> = {
  Separar: { para: "Aguardando NF", rotulo: "Marcar separado" },
  "Aguardando NF": null,
  Etiqueta: { para: "Pronto", rotulo: "Imprimir etiqueta" },
  Pronto: { para: "Enviado", rotulo: "Despachar" },
  Enviado: null,
};

export function QuadroExpedicao() {
  const [cards, setCards] = useState<CardExp[]>(expedicao.map((e) => ({ ...e })) as CardExp[]);
  const [sel, setSel] = useState<string[]>([]);
  const [abertas, setAbertas] = useState<Etapa[]>([]);
  const [aberto, setAberto] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<Etapa | null>(null);
  const { avisar, aviso } = useAviso();

  const mover = (ids: string[], para: Etapa, msg: string) => {
    setCards((cs) => cs.map((c) => (ids.includes(c.pedido) ? { ...c, etapa: para, rastreio: para === "Enviado" ? (c.rastreio ?? "QB1200" + c.pedido + "BR") : c.rastreio } : c)));
    setSel((s) => s.filter((x) => !ids.includes(x)));
    avisar(msg);
  };
  const copiar = async (texto: string, rotulo = "Rastreio") => {
    try {
      await navigator.clipboard.writeText(texto);
      avisar(`${rotulo} copiado`);
    } catch {
      avisar("Não foi possível copiar: selecione o texto e use Ctrl C");
    }
  };
  /** Move um card para outra etapa (arrastando ou pela ficha), respeitando a regra da nota fiscal. */
  const moverPara = (pedido: string, para: Etapa) => {
    const c = cards.find((x) => x.pedido === pedido);
    if (!c || c.etapa === para) return;
    const erro = erroAoMover(c, para);
    if (erro) return avisar(erro);
    mover([pedido], para, `#${pedido} movido para ${para}`);
  };
  const cardAberto = cards.find((c) => c.pedido === aberto);
  /** Imprime as etiquetas e, se estavam na etapa Etiqueta, passa para Pronto. */
  const imprimir = (ids: string[]) => {
    imprimirPdf(urlEtiquetas(ids), () => window.open(urlEtiquetas(ids), "_blank", "noopener"));
    const naEtapa = cards.filter((c) => ids.includes(c.pedido) && c.etapa === "Etiqueta").map((c) => c.pedido);
    if (naEtapa.length) mover(naEtapa, "Pronto", `${plural(ids.length, "etiqueta enviada", "etiquetas enviadas")} para a impressora`);
    else avisar(`${plural(ids.length, "etiqueta enviada", "etiquetas enviadas")} para a impressora`);
  };
  const baixar = (ids: string[]) => {
    baixarPdf(urlEtiquetas(ids, true));
    avisar(`PDF com ${plural(ids.length, "etiqueta", "etiquetas")} baixado`);
  };
  const arrastandoCard = cards.find((c) => c.pedido === arrastando);
  const etiquetas = cards.filter((c) => c.etapa === "Etiqueta" && temEtiqueta(c) && sel.includes(c.pedido));
  const correios = cards.filter((c) => c.etapa === "Pronto" && /PAC|Sedex/.test(c.envio)).length;

  return (
    <>
      <p className="-mt-2 mb-3 flex items-center gap-1.5 text-sm font-medium text-muted">
        <Icon name="info" className="size-3.5 shrink-0" />
        Pedidos em análise no antifraude não aparecem aqui: nada é despachado antes da aprovação.
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Botao tom="ghost" onClick={() => avisar(cards.some((c) => c.etapa === "Separar") ? "Lista de separação gerada (PDF)" : "Nenhum pedido para separar")}>
          <Icon name="doc" className="size-4" /> Lista de separação
        </Botao>
        <Botao tom="ghost" onClick={() => avisar(correios ? `PLP dos Correios gerada com ${plural(correios, "objeto", "objetos")}` : "Nenhum pedido dos Correios pronto para a PLP")}>
          <Icon name="box" className="size-4" /> Gerar PLP Correios
        </Botao>
      </div>

      <div className="scrollbar-none -mx-1 flex items-start gap-3 overflow-x-auto px-1 pb-2 xl:grid xl:grid-cols-5 xl:overflow-visible">
        {etapas.map((e) => {
          const lista = cards.filter((c) => c.etapa === e.id);
          const aberta = abertas.includes(e.id);
          const visiveis = aberta ? lista : lista.slice(0, LIMITE);
          const resto = lista.length - visiveis.length;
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
                const pedido = arrastando ?? ev.dataTransfer.getData("text/plain");
                setAlvo(null);
                setArrastando(null);
                if (pedido) moverPara(pedido, e.id);
              }}
              className={cn(
                "glass flex min-h-60 w-[272px] shrink-0 flex-col rounded-[var(--radius-card)] p-3 transition xl:w-auto",
                alvo === e.id && arrastandoCard?.etapa !== e.id && (arrastandoCard && erroAoMover(arrastandoCard, e.id) ? "ring-2 ring-danger" : "ring-2 ring-ink"),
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
                  const prox = proxima[c.etapa];
                  const marcado = sel.includes(c.pedido);
                  return (
                    <li
                      key={c.pedido}
                      draggable
                      tabIndex={0}
                      aria-label={`Pedido ${c.pedido}, ${c.cliente}. Enter abre a ficha; arraste para mudar de etapa.`}
                      onDragStart={(ev) => {
                        ev.dataTransfer.setData("text/plain", c.pedido);
                        ev.dataTransfer.effectAllowed = "move";
                        setArrastando(c.pedido);
                      }}
                      onDragEnd={() => {
                        setArrastando(null);
                        setAlvo(null);
                      }}
                      onClick={(ev) => {
                        if ((ev.target as HTMLElement).closest("button, a, input, label")) return;
                        setAberto(c.pedido);
                      }}
                      onKeyDown={(ev) => {
                        if (ev.target === ev.currentTarget && ev.key === "Enter") setAberto(c.pedido);
                      }}
                      className={cn(
                        "cursor-grab rounded-[var(--radius-tile)] bg-snow p-3 ring-1 transition hover:bg-white active:cursor-grabbing",
                        marcado ? "ring-2 ring-ink" : "ring-line hover:ring-line-2",
                        arrastando === c.pedido && "opacity-40",
                      )}
                    >
                      <div className="flex items-start gap-2">
                        {c.etapa === "Etiqueta" && temEtiqueta(c) && (
                          <label className="-m-1.5 grid size-8 shrink-0 cursor-pointer place-items-center" title="Selecionar para imprimir em lote">
                            <input
                              type="checkbox"
                              aria-label={`Selecionar pedido ${c.pedido} para impressão em lote`}
                              checked={marcado}
                              onChange={(ev) => setSel((s) => (ev.target.checked ? [...s, c.pedido] : s.filter((x) => x !== c.pedido)))}
                              className="size-[18px] cursor-pointer accent-[var(--color-ink)]"
                            />
                          </label>
                        )}
                        <div className="min-w-0 flex-1">
                          <span className="text-base font-bold tabular">#{c.pedido}</span>
                          <p className="truncate text-sm">{c.cliente}</p>
                        </div>
                        <span className="pt-1 text-xs whitespace-nowrap text-muted">{plural(c.itens, "item", "itens")}</span>
                      </div>

                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Chip>
                          <Icon name={c.envio === "Retirada na loja" ? "store" : "truck"} className="size-3.5" /> {c.envio}
                        </Chip>
                        <Chip tom={c.nf ? "ok" : "warn"}>{c.nf ? "NF ok" : "Sem NF"}</Chip>
                      </div>

                      {/* Orientação = âmbar com ícone de info (erro seria vermelho escuro com alerta) */}
                      {c.obs && (
                        <p className="mt-2 flex items-start gap-1.5 rounded-[var(--radius-tile)] bg-warn-50 px-2.5 py-2 text-xs font-semibold text-warn">
                          <Icon name="info" className="mt-px size-3.5 shrink-0" /> {c.obs}
                        </p>
                      )}

                      {c.rastreio && (
                        <button
                          onClick={() => copiar(c.rastreio!)}
                          title="Copiar código de rastreio"
                          className="-mx-1.5 mt-1.5 inline-flex h-8 items-center gap-1.5 rounded-full px-1.5 text-xs font-semibold text-ink hover:bg-white"
                        >
                          <span className="text-muted">Rastreio</span>
                          <span className="tabular">{c.rastreio}</span>
                          <Icon name="copy" className="size-3.5" />
                        </button>
                      )}

                      {c.etapa === "Aguardando NF" && (
                        <div className="mt-2.5">
                          <span className="mb-1 inline-block rounded-full bg-info-50 px-2 py-0.5 text-xs font-semibold text-info">Simulação · só no protótipo</span>
                          <Botao tom="ghost" tamanho="card" className="w-full" onClick={() => {
                              setCards((cs) => cs.map((x) => (x.pedido === c.pedido ? { ...x, nf: true } : x)));
                              mover([c.pedido], "Etiqueta", `NF recebida da Bruning para #${c.pedido} (simulado)`);
                            }}>
                            Simular NF recebida
                          </Botao>
                        </div>
                      )}

                      {c.etapa === "Etiqueta" && temEtiqueta(c) ? (
                        <div className="mt-2.5 flex gap-1.5">
                          <Botao tamanho="card" className="flex-1" onClick={() => imprimir([c.pedido])}>
                            <Icon name="doc" className="size-3.5" /> Imprimir etiqueta
                          </Botao>
                          <Botao tom="ghost" tamanho="card" onClick={() => baixar([c.pedido])} aria-label={`Baixar etiqueta do pedido ${c.pedido} em PDF`} title="Baixar PDF">
                            <Icon name="download" className="size-3.5" />
                          </Botao>
                        </div>
                      ) : prox && (
                        <Botao
                          tamanho="card"
                          className="mt-2.5 w-full"
                          onClick={() => mover([c.pedido], prox.para, c.etapa === "Etiqueta" ? `Etiqueta de #${c.pedido} impressa` : `#${c.pedido}: ${prox.rotulo.toLowerCase()}`)}
                        >
                          {c.envio === "Retirada na loja" && c.etapa === "Pronto" ? "Entregue ao titular" : c.envio === "Retirada na loja" && c.etapa === "Etiqueta" ? "Pronto para retirada" : prox.rotulo} <Icon name="chevronRight" className="size-3.5" />
                        </Botao>
                      )}
                      {(c.etapa === "Pronto" || c.etapa === "Enviado") && temEtiqueta(c) && (
                        <div className="mt-1.5 flex items-center gap-1 text-xs">
                          <span className="text-muted">Etiqueta:</span>
                          <button onClick={() => imprimir([c.pedido])} className="rounded-full px-2 py-1 font-semibold hover:bg-white">
                            Reimprimir
                          </button>
                          <button onClick={() => baixar([c.pedido])} className="rounded-full px-2 py-1 font-semibold hover:bg-white">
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
            {
              rotulo: `Imprimir etiquetas (${etiquetas.length})`,
              icone: "doc",
              onClick: () => imprimir(etiquetas.map((c) => c.pedido)),
            },
            { rotulo: "Baixar PDF", icone: "download", onClick: () => baixar(etiquetas.map((c) => c.pedido)) },
          ]}
          limpar={() => setSel([])}
        />
      )}
      {cardAberto && (
        <FichaExpedicao
          ficha={fichaDoPedido(cardAberto.pedido, cardAberto.cliente)}
          etapa={cardAberto.etapa}
          etapas={ORDEM}
          envio={cardAberto.envio}
          rastreio={cardAberto.rastreio}
          obs={cardAberto.obs}
          erroMover={(para) => erroAoMover(cardAberto, para as Etapa)}
          mover={(para) => moverPara(cardAberto.pedido, para as Etapa)}
          copiar={copiar}
          etiqueta={temEtiqueta(cardAberto) ? { imprimir: () => imprimir([cardAberto.pedido]), baixar: () => baixar([cardAberto.pedido]) } : undefined}
          fechar={() => setAberto(null)}
        />
      )}
      {aviso}
    </>
  );
}
