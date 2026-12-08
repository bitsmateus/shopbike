/* Avaliações e perguntas publicadas na página do produto (Passo 25). Os formulários ficam em avaliacoes.tsx. */
import { cn } from "@/lib/format";
import { notaTexto, type ResumoNotas } from "@/modules/avaliacoes";
import type { AvaliacaoLoja, PerguntaLoja } from "@/modules/avaliacoes/repositorio";
import { Icon } from "@/ui/icons";
import { FormAvaliacao, FormPergunta } from "./avaliacoes";

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "short", year: "numeric" });

export function Estrelas({ nota, tamanho = "size-4" }: { nota: number; tamanho?: string }) {
  return (
    <span className="inline-flex" role="img" aria-label={`Nota ${notaTexto(nota)} de 5`}>
      {Array.from({ length: 5 }, (_, k) => (
        <Icon key={k} name="star" className={cn(tamanho, k < Math.round(nota) ? "fill-ink text-ink" : "text-line-2")} />
      ))}
    </span>
  );
}

export function SecaoAvaliacoes({ produtoId, resumo, lista }: { produtoId: string; resumo: ResumoNotas; lista: AvaliacaoLoja[] }) {
  return (
    <section id="avaliacoes" className="scroll-mt-40">
      <h2 className="text-2xl font-bold tracking-tight">Avaliações</h2>
      {resumo.total > 0 ? (
        <div className="mt-4 grid gap-6 sm:grid-cols-[auto_1fr] sm:items-center">
          <div className="text-center sm:pr-6">
            <p className="text-5xl font-bold tabular">{notaTexto(resumo.media)}</p>
            <Estrelas nota={resumo.media} />
            <p className="mt-1 text-sm text-muted">
              {resumo.total} {resumo.total === 1 ? "avaliação" : "avaliações"}
            </p>
          </div>
          <ul className="grid gap-1.5 text-sm" aria-label="Distribuição das notas">
            {[5, 4, 3, 2, 1].map((n) => {
              const q = resumo.distribuicao[n - 1];
              return (
                <li key={n} className="flex items-center gap-2">
                  <span className="w-16 text-muted">{n} {n === 1 ? "estrela" : "estrelas"}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-snow">
                    <span className="block h-full rounded-full bg-ink" style={{ width: `${(q / resumo.total) * 100}%` }} />
                  </span>
                  <span className="w-8 text-right tabular text-muted">{q}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted">Ainda sem avaliações. Comprou? Conte como foi.</p>
      )}
      <div className="mt-5">
        <FormAvaliacao produtoId={produtoId} />
      </div>
      {lista.length > 0 && (
        <ul className="mt-6 divide-y divide-line">
          {lista.map((a) => (
            <li key={a.id} className="py-5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Estrelas nota={a.nota} />
                <span className="text-sm font-semibold">{a.nome}</span>
                {a.verificada && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-ok">
                    <Icon name="check" className="size-3.5" /> Compra verificada
                  </span>
                )}
                <span className="text-xs text-muted">{data(a.data)}</span>
              </div>
              {a.titulo && <p className="mt-2 font-semibold">{a.titulo}</p>}
              <p className={cn("whitespace-pre-line text-ink-2", a.titulo ? "mt-1" : "mt-2")}>{a.texto}</p>
              {a.resposta && (
                <div className="mt-3 rounded-2xl bg-snow p-4 text-sm">
                  <p className="font-semibold">Resposta da ShopBike</p>
                  <p className="mt-1 whitespace-pre-line text-ink-2">{a.resposta}</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function SecaoPerguntas({ produtoId, lista }: { produtoId: string; lista: PerguntaLoja[] }) {
  return (
    <section id="perguntas" className="scroll-mt-40">
      <h2 className="text-2xl font-bold tracking-tight">Perguntas e respostas</h2>
      <div className="mt-4">
        <FormPergunta produtoId={produtoId} />
      </div>
      {lista.length > 0 ? (
        <ul className="mt-6 divide-y divide-line">
          {lista.map((p) => (
            <li key={p.id} className="py-4">
              <p className="font-semibold">{p.texto}</p>
              <p className="mt-0.5 text-xs text-muted">
                {p.nome} · {data(p.data)}
              </p>
              <p className="mt-2 border-l-2 border-ink pl-3 text-sm whitespace-pre-line text-ink-2">
                <span className="font-semibold text-ink">ShopBike:</span> {p.resposta}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-muted">Nenhuma pergunta respondida ainda.</p>
      )}
    </section>
  );
}
