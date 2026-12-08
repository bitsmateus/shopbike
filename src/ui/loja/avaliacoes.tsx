"use client";

/*
 * Formulários da página do produto (Passo 25): avaliar (quem comprou) e perguntar (qualquer visitante).
 * A lista publicada vem do servidor (avaliacoes-lista.tsx). Tudo passa pela moderação antes de aparecer.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { cn } from "@/lib/format";
import { avaliarProduto, perguntarProduto, situacaoAvaliacao } from "@/modules/avaliacoes/acoes-loja";
import type { SituacaoAvaliacao } from "@/modules/avaliacoes/repositorio";
import { Icon } from "@/ui/icons";

const campoCls = "w-full rounded-xl border border-borda-campo bg-white px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-ink";
const ROTULO_NOTA = ["", "Ruim", "Fraco", "Bom", "Muito bom", "Excelente"];

function EscolherNota({ nota, mudar }: { nota: number; mudar: (n: number) => void }) {
  return (
    <fieldset>
      <legend className="text-sm font-semibold">Sua nota</legend>
      <div className="mt-1.5 flex items-center gap-1" role="radiogroup" aria-label="Sua nota">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={nota === n}
            aria-label={`${n} ${n === 1 ? "estrela" : "estrelas"} (${ROTULO_NOTA[n]})`}
            onClick={() => mudar(n)}
            className="grid size-10 place-items-center rounded-full hover:bg-snow"
          >
            <Icon name="star" className={cn("size-7", n <= nota ? "fill-ink text-ink" : "text-line-2")} />
          </button>
        ))}
        {nota > 0 && <span className="ml-2 text-sm text-muted">{ROTULO_NOTA[nota]}</span>}
      </div>
    </fieldset>
  );
}

export function FormAvaliacao({ produtoId }: { produtoId: string }) {
  const caminho = usePathname();
  const [sit, setSit] = useState<SituacaoAvaliacao | null>(null);
  const [aberto, setAberto] = useState(false);
  const [nota, setNota] = useState(0);
  const [titulo, setTitulo] = useState("");
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState("");
  const [enviado, setEnviado] = useState(false);
  const [ocupado, iniciar] = useTransition();

  useEffect(() => {
    void situacaoAvaliacao(produtoId)
      .then((s) => {
        setSit(s);
        if (s.pode && s.existente) {
          setNota(s.existente.nota);
          setTitulo(s.existente.titulo);
          setTexto(s.existente.texto);
        }
      })
      .catch(() => setSit(null));
  }, [produtoId]);

  if (!sit) return null;
  if (!sit.pode)
    return (
      <p className="text-sm text-muted">
        {sit.motivo === "entrar" ? (
          <>
            Comprou este produto?{" "}
            <Link href={`/conta?voltar=${encodeURIComponent(caminho + "#avaliacoes")}`} className="font-semibold text-ink underline">
              Entre na sua conta
            </Link>{" "}
            para avaliar.
          </>
        ) : (
          "Só quem comprou este produto pode avaliar. A avaliação libera quando o pedido sai da loja."
        )}
      </p>
    );
  if (enviado)
    return (
      <p role="status" className="flex items-center gap-2 rounded-2xl bg-snow p-4 text-sm font-semibold">
        <Icon name="check" className="size-5 text-ok" /> Obrigado! Sua avaliação aparece aqui depois que a equipe conferir.
      </p>
    );
  if (!aberto)
    return (
      <button onClick={() => setAberto(true)} className="inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold ring-1 ring-ink hover:bg-snow">
        <Icon name="star" className="size-4" /> {sit.existente ? "Editar minha avaliação" : "Avaliar este produto"}
      </button>
    );

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    setErro("");
    if (!nota) return setErro("Escolha de 1 a 5 estrelas.");
    iniciar(async () => {
      const r = await avaliarProduto(produtoId, { nota, titulo, texto });
      if (!r.ok) return setErro(r.erro);
      setEnviado(true);
    });
  };

  return (
    <form onSubmit={enviar} className="grid gap-3 rounded-3xl p-5 ring-1 ring-line" noValidate>
      {sit.existente && <p className="text-xs text-muted">Ao editar, a avaliação volta para a conferência da equipe.</p>}
      <EscolherNota nota={nota} mudar={setNota} />
      <label className="grid gap-1 text-sm font-semibold">
        Título (opcional)
        <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={80} className={cn(campoCls, "h-11 font-normal")} />
      </label>
      <label className="grid gap-1 text-sm font-semibold">
        Conte como foi
        <textarea value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={2000} rows={4} className={cn(campoCls, "resize-y py-2.5 font-normal")} />
      </label>
      <p className="text-xs text-muted">Aparece com seu primeiro nome e a inicial do sobrenome.</p>
      {erro && (
        <p role="alert" className="text-sm font-semibold text-red">
          {erro}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={ocupado} className="h-11 rounded-full bg-ink px-6 text-sm font-semibold text-white disabled:opacity-60">
          {ocupado ? "Enviando…" : "Enviar avaliação"}
        </button>
        <button type="button" onClick={() => setAberto(false)} className="h-11 rounded-full px-5 text-sm font-semibold hover:bg-snow">
          Cancelar
        </button>
      </div>
    </form>
  );
}

export function FormPergunta({ produtoId }: { produtoId: string }) {
  const [nome, setNome] = useState("");
  const [texto, setTexto] = useState("");
  const [robo, setRobo] = useState("");
  const [erro, setErro] = useState("");
  const [enviado, setEnviado] = useState(false);
  const [ocupado, iniciar] = useTransition();

  if (enviado)
    return (
      <p role="status" className="flex items-center gap-2 rounded-2xl bg-snow p-4 text-sm font-semibold">
        <Icon name="check" className="size-5 text-ok" /> Pergunta enviada! A resposta aparece aqui assim que a equipe responder.
      </p>
    );

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    setErro("");
    iniciar(async () => {
      const r = await perguntarProduto(produtoId, { nome, texto, site: robo });
      if (!r.ok) return setErro(r.erro);
      setEnviado(true);
    });
  };

  return (
    <form onSubmit={enviar} className="grid gap-3" noValidate>
      <label className="grid gap-1 text-sm font-semibold">
        Sua pergunta
        <textarea value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={600} rows={3} placeholder="Ex.: serve no quadro aro 29?" className={cn(campoCls, "resize-y py-2.5 font-normal")} />
      </label>
      <div className="flex flex-wrap gap-2">
        <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={60} placeholder="Seu nome" aria-label="Seu nome" autoComplete="given-name" className={cn(campoCls, "h-11 min-w-[180px] flex-1")} />
        <button type="submit" disabled={ocupado} className="h-11 rounded-full bg-ink px-6 text-sm font-semibold text-white disabled:opacity-60">
          {ocupado ? "Enviando…" : "Perguntar"}
        </button>
      </div>
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Site <input tabIndex={-1} autoComplete="off" value={robo} onChange={(e) => setRobo(e.target.value)} />
        </label>
      </div>
      {erro && (
        <p role="alert" className="text-sm font-semibold text-red">
          {erro}
        </p>
      )}
      <p className="text-xs text-muted">Aparece com seu primeiro nome. Não coloque telefone, e-mail ou documento na pergunta.</p>
    </form>
  );
}
