"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cn } from "@/lib/format";
import { notaTexto, ROTULO_STATUS_MODERACAO, STATUS_MODERACAO, type StatusModeracao } from "@/modules/avaliacoes";
import * as acoes from "@/modules/avaliacoes/acoes-painel";
import type { ItemModeracao } from "@/modules/avaliacoes/repositorio";
import { Icon } from "@/ui/icons";
import { Abas, useAviso } from "@/ui/painel/controles";
import { Botao, Card, Chip, Vazio } from "@/ui/painel/ui";

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");
const ABAS = STATUS_MODERACAO.map((s) => ROTULO_STATUS_MODERACAO[s]);

function Estrelas({ nota }: { nota: number }) {
  return (
    <span className="ml-auto flex" role="img" aria-label={`${nota} de 5 estrelas`}>
      {Array.from({ length: 5 }, (_, k) => (
        <Icon key={k} name="star" className={cn("size-4", k < nota ? "fill-ink text-ink" : "text-line-2")} />
      ))}
    </span>
  );
}

export function Moderacao({ fila, status, porProduto }: { fila: ItemModeracao[]; status: StatusModeracao; porProduto: { produto: string; nota: number; total: number }[] }) {
  const router = useRouter();
  const [resposta, setResposta] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<Record<string, string>>({});
  const [ocupado, iniciar] = useTransition();
  const { avisar, aviso } = useAviso();

  const agir = (i: ItemModeracao, acao: "publicar" | "recusar") =>
    iniciar(async () => {
      const r = await acoes.moderar({ tipo: i.tipo, id: i.id, acao, resposta: resposta[i.id] ?? i.resposta });
      if (!r.ok) return setErro((e) => ({ ...e, [i.id]: r.erro }));
      avisar(acao === "recusar" ? "Não publicada (fica no histórico)" : i.tipo === "pergunta" ? "Resposta publicada" : "Avaliação publicada");
      router.refresh();
    });

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
      <div className="min-w-0 space-y-3">
        <Abas abas={ABAS} ativa={ROTULO_STATUS_MODERACAO[status]} onChange={(a) => router.push(`/admin/avaliacoes${a === ABAS[0] ? "" : `?s=${STATUS_MODERACAO[ABAS.indexOf(a)]}`}`)} />
        {fila.length === 0 && (
          <Card>
            <Vazio titulo={status === "pendente" ? "Tudo moderado" : "Nada por aqui"} texto={status === "pendente" ? "Novas avaliações e perguntas aparecem aqui." : undefined} />
          </Card>
        )}
        {fila.map((a) => (
          <Card key={a.id} className="p-5">
            <div className="flex flex-wrap items-center gap-2">
              <Chip tom={a.tipo === "pergunta" ? "info" : (a.nota ?? 5) <= 2 ? "red" : "ok"}>{a.tipo === "pergunta" ? "Pergunta" : "Avaliação"}</Chip>
              <Link href={`/p/${a.produtoSlug}`} target="_blank" className="font-semibold hover:underline">
                {a.produto}
              </Link>
              <span className="text-sm text-muted">
                · {a.nome} · {quando(a.criadoEm)}
              </span>
              {a.nota !== null && <Estrelas nota={a.nota} />}
            </div>
            {a.titulo && <p className="mt-3 font-semibold">{a.titulo}</p>}
            <p className={cn("text-[15px] whitespace-pre-line", a.titulo ? "mt-1" : "mt-3")}>{a.texto}</p>
            {a.verificada && <p className="mt-1 text-xs text-ok">Compra verificada</p>}
            {status === "pendente" ? (
              <>
                <textarea
                  value={resposta[a.id] ?? ""}
                  onChange={(e) => setResposta({ ...resposta, [a.id]: e.target.value })}
                  placeholder={a.tipo === "pergunta" ? "Resposta pública na página do produto…" : "Resposta pública da loja (opcional)…"}
                  aria-label={a.tipo === "pergunta" ? `Resposta à pergunta de ${a.nome}` : `Resposta da loja à avaliação de ${a.nome}`}
                  maxLength={2000}
                  className="campo mt-3 h-20 w-full resize-none rounded-xl bg-white p-3 text-sm"
                />
                {erro[a.id] && (
                  <p role="alert" className="mt-1 text-sm font-medium text-danger">
                    {erro[a.id]}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Botao tom="ink" disabled={ocupado} onClick={() => agir(a, "publicar")}>
                    <Icon name="check" className="size-4" /> {a.tipo === "pergunta" ? "Responder e publicar" : "Publicar"}
                  </Botao>
                  {a.tipo === "avaliacao" && (a.nota ?? 5) <= 2 && a.clienteId && (
                    <Link href={`/admin/clientes/${a.clienteId}`} className="inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold ring-1 ring-black/10 hover:bg-snow">
                      <Icon name="user" className="size-4" /> Ver cliente
                    </Link>
                  )}
                  <Botao tom="ghost" className="text-danger" disabled={ocupado} onClick={() => agir(a, "recusar")}>
                    Não publicar
                  </Botao>
                </div>
              </>
            ) : (
              <>
                {a.resposta && (
                  <div className="mt-3 rounded-xl bg-snow p-3 text-sm">
                    <span className="font-semibold">Resposta da loja:</span> {a.resposta}
                  </div>
                )}
                <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
                  {ROTULO_STATUS_MODERACAO[a.status]}
                  {a.moderadoPor && ` por ${a.moderadoPor}`}
                  {status === "publicada" && (
                    <button disabled={ocupado} onClick={() => agir(a, "recusar")} className="font-semibold text-danger hover:underline">
                      Tirar da loja
                    </button>
                  )}
                  {status === "recusada" && (a.tipo === "avaliacao" || a.resposta) && (
                    <button disabled={ocupado} onClick={() => agir(a, "publicar")} className="font-semibold text-ink hover:underline">
                      Publicar
                    </button>
                  )}
                </p>
                {erro[a.id] && (
                  <p role="alert" className="mt-1 text-sm font-medium text-danger">
                    {erro[a.id]}
                  </p>
                )}
              </>
            )}
          </Card>
        ))}
      </div>
      <Card titulo="Notas por produto">
        {porProduto.length === 0 && <p className="text-sm text-muted">Nenhuma avaliação publicada ainda.</p>}
        <ul className="space-y-3 text-sm">
          {porProduto.map(({ produto, nota, total }) => (
            <li key={produto} className="flex items-center gap-2">
              <span className="flex-1">{produto}</span>
              <span className="inline-flex items-center gap-1 font-bold tabular">
                <Icon name="star" className="size-3.5 fill-ink" /> {notaTexto(nota)}
              </span>
              <span className="w-10 text-right text-xs text-muted">{total}</span>
            </li>
          ))}
        </ul>
        {/* avaliações nativas substituem Trustvox e Ebit, que não continuam (decisão de 10/12/2026) */}
        <p className="mt-4 text-xs text-muted">Só quem comprou (pedido enviado ou entregue) avalia. Nada aparece na loja antes de publicado aqui.</p>
      </Card>
      {aviso}
    </div>
  );
}
