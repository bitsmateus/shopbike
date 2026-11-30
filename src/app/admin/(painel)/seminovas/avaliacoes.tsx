"use client";

import { useEffect, useState } from "react";
import { cn, reais } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { Botao, Card, Chip, type Tom } from "@/ui/painel/ui";

const avaliacoes = [
  { cliente: "Carlos Eduardo Lima", bike: "Caloi Elite Carbon 2021 · M", fotos: 6, pedida: 520_000, proposta: 430_000, etapa: "Proposta enviada", interesse: "Specialized Rockhopper Sport" },
  { cliente: "Bruno Tavares", bike: "Oggi 7.0 2020 · 19", fotos: 4, pedida: 260_000, proposta: null, etapa: "Aguardando vistoria", interesse: "Oggi Big Wheel 7.0" },
  { cliente: "Lívia Rocha", bike: "Specialized Sirrus 2022 · S", fotos: 5, pedida: 310_000, proposta: 290_000, etapa: "Aceita · crédito no pedido", interesse: "Allez E5" },
  { cliente: "Mário Souza", bike: "Bike de supermercado aro 26", fotos: 2, pedida: 60_000, proposta: null, etapa: "Recusada", interesse: "—" },
];

const fluxo = ["Recebida", "Vistoria", "Proposta", "Aceita", "Crédito"];
const passoDa = (etapa: string) => (etapa === "Aguardando vistoria" ? 1 : etapa.startsWith("Proposta") ? 2 : etapa.startsWith("Aceita") ? 4 : 1);
const tomEtapa = (e: string): Tom => (e.startsWith("Aceita") ? "ok" : e === "Recusada" ? "apagado" : e.startsWith("Proposta") ? "info" : "warn");

/** Etapas compactas por card: feitas em preto, atual com contorno, futuras claras. */
function EtapasCompactas({ etapa }: { etapa: string }) {
  const recusada = etapa === "Recusada";
  const atual = passoDa(etapa);
  return (
    <ol className="mt-2.5 flex items-center gap-1" aria-label="Etapas da avaliação">
      {fluxo.map((f, i) => {
        const feito = !recusada && i < atual;
        const eAtual = !recusada && i === atual;
        return (
          <li key={f} className="flex flex-1 flex-col gap-1" aria-current={eAtual ? "step" : undefined}>
            <span className={cn("h-1 rounded-full", feito ? "bg-ink" : eAtual ? "bg-ink/40" : "bg-line")} />
            <span className={cn("text-xs", eAtual ? "font-semibold text-ink" : "text-muted")}>{f}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function AvaliacoesUsadas() {
  const [foto, setFoto] = useState<{ cliente: string; n: number } | null>(null);
  useEffect(() => {
    if (!foto) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setFoto(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [foto]);

  return (
    <Card titulo="Avaliação de bike usada (vinda do site e do WhatsApp)">
      <ul className="space-y-2">
        {avaliacoes.map((a) => {
          const dif = a.proposta ? a.proposta - a.pedida : 0;
          return (
            <li key={a.cliente} className="tile p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{a.cliente}</span>
                <Chip tom={tomEtapa(a.etapa)}>{a.etapa}</Chip>
              </div>
              <p className="mt-1 text-sm">{a.bike}</p>
              <p className="text-xs text-muted">Quer comprar: {a.interesse}</p>

              {/* fotos visíveis: miniaturas que abrem em tela cheia */}
              <div className="mt-2 flex gap-1.5">
                {Array.from({ length: Math.min(a.fotos, 5) }, (_, i) => (
                  <button key={i} data-leitura onClick={() => setFoto({ cliente: a.cliente, n: i + 1 })} className="grid size-12 place-items-center rounded-lg bg-white text-faint ring-1 ring-line hover:ring-ink" aria-label={`Ver foto ${i + 1} da bike de ${a.cliente}`}>
                    <Icon name="imagem" className="size-4" />
                  </button>
                ))}
                {a.fotos > 5 && (
                  <button data-leitura onClick={() => setFoto({ cliente: a.cliente, n: 6 })} className="grid size-12 place-items-center rounded-lg bg-white text-xs font-semibold text-muted ring-1 ring-line hover:ring-ink">
                    +{a.fotos - 5}
                  </button>
                )}
              </div>

              <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                <span>
                  Pede <strong className="tabular">{reais(a.pedida)}</strong>
                </span>
                {a.proposta && (
                  <span>
                    Proposta <strong className="text-ink tabular">{reais(a.proposta)}</strong>{" "}
                    <span className="text-xs text-muted tabular">
                      ({dif < 0 ? "−" : "+"}
                      {reais(Math.abs(dif)).replace(",00", "")} · {Math.round((dif / a.pedida) * 100)}%)
                    </span>
                  </span>
                )}
                <span className="flex-1" />
                {a.etapa === "Aguardando vistoria" && <Botao tamanho="card">Fazer proposta</Botao>}
                {a.etapa.startsWith("Proposta") && (
                  <Botao tom="ghost" tamanho="card">
                    <Icon name="whatsapp" className="size-4" /> Cobrar resposta
                  </Botao>
                )}
              </div>
              <EtapasCompactas etapa={a.etapa} />
            </li>
          );
        })}
      </ul>

      {foto && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/80 p-6" role="dialog" aria-modal aria-label={`Foto ${foto.n} de ${foto.cliente}`} onClick={() => setFoto(null)}>
          <div className="grid aspect-[4/3] w-full max-w-3xl place-items-center rounded-[var(--radius-card)] bg-snow text-faint">
            <span className="grid justify-items-center gap-2">
              <Icon name="imagem" className="size-8" />
              Foto {foto.n} da bike de {foto.cliente} (no protótipo, sem imagem real)
            </span>
          </div>
          <button data-leitura onClick={() => setFoto(null)} className="absolute top-5 right-5 grid size-11 place-items-center rounded-full bg-white" aria-label="Fechar">
            <Icon name="close" />
          </button>
        </div>
      )}
    </Card>
  );
}
