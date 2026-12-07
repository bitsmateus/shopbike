"use client";

/*
 * Campo de busca do cabeçalho com resultados enquanto digita (Passo 15).
 * Combobox acessível: setas escolhem, Enter abre o produto (ou a página de resultados), Esc fecha.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { reais } from "@/lib/format";
import { Icon } from "@/ui/icons";

type Item = { slug: string; nome: string; marca: string; tipo: string; preco: number | null; precoDe: number | null; imagem: string | null };

export function BuscaInstantanea({ placeholder, className }: { placeholder: string; className: string }) {
  const router = useRouter();
  const id = useId();
  const caixa = useRef<HTMLFormElement>(null);
  const [q, setQ] = useState("");
  const [itens, setItens] = useState<Item[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(-1);

  // espera o cliente parar de digitar (150 ms) e cancela a consulta anterior
  useEffect(() => {
    const termo = q.trim();
    if (termo.length < 2) return;
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setCarregando(true);
      try {
        const r = await fetch(`/api/busca?q=${encodeURIComponent(termo)}`, { signal: ctl.signal });
        const d = (await r.json()) as { itens: Item[] };
        setItens(d.itens);
        setAtivo(-1);
      } catch {
        /* digitou de novo ou caiu a rede: fica a lista anterior */
      } finally {
        if (!ctl.signal.aborted) setCarregando(false);
      }
    }, 150);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q]);

  useEffect(() => {
    const fora = (e: MouseEvent) => {
      if (!caixa.current?.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, []);

  const termo = q.trim();
  const mostrar = aberto && termo.length >= 2;
  const ir = (href: string) => {
    setAberto(false);
    router.push(href);
  };

  return (
    <form
      ref={caixa}
      className={className}
      role="search"
      action="/busca"
      onSubmit={(e) => {
        e.preventDefault();
        if (ativo >= 0 && itens[ativo]) return ir(`/p/${itens[ativo].slug}`);
        if (termo) ir(`/busca?q=${encodeURIComponent(termo)}`);
      }}
    >
      <input
        name="q"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setAberto(true);
        }}
        onFocus={() => setAberto(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && itens.length) {
            e.preventDefault();
            setAberto(true);
            setAtivo((i) => (i + 1) % itens.length);
          } else if (e.key === "ArrowUp" && itens.length) {
            e.preventDefault();
            setAtivo((i) => (i <= 0 ? itens.length - 1 : i - 1));
          } else if (e.key === "Escape") setAberto(false);
        }}
        placeholder={placeholder}
        aria-label="Buscar produtos"
        role="combobox"
        aria-expanded={mostrar}
        aria-controls={`${id}-lista`}
        aria-autocomplete="list"
        aria-activedescendant={mostrar && ativo >= 0 ? `${id}-${ativo}` : undefined}
        autoComplete="off"
        maxLength={100}
      />
      <button aria-label="Buscar">
        <Icon name="search" />
      </button>
      {mostrar && (
        <div className="s-sug">
          {carregando && !itens.length ? (
            <p className="s-sug-msg">Buscando…</p>
          ) : !itens.length ? (
            <p className="s-sug-msg">
              Nada encontrado para <b>“{termo}”</b>. Tente outra palavra ou fale com um vendedor no WhatsApp.
            </p>
          ) : (
            <ul id={`${id}-lista`} role="listbox" aria-label="Produtos encontrados">
              {itens.map((p, i) => (
                <li key={p.slug} id={`${id}-${i}`} role="option" aria-selected={i === ativo}>
                  <Link href={`/p/${p.slug}`} onClick={() => setAberto(false)} className={i === ativo ? "on" : undefined} tabIndex={-1}>
                    <span className="im">
                      {/* eslint-disable-next-line @next/next/no-img-element -- miniatura pronta do /api/midia */}
                      {p.imagem ? <img src={p.imagem} alt="" loading="lazy" /> : <Icon name="search" />}
                    </span>
                    <span className="tx">
                      <b>{p.nome}</b>
                      <small>{[p.marca, p.tipo].filter(Boolean).join(" · ")}</small>
                    </span>
                    <span className="pr">{p.preco === null ? "Consulte" : reais(p.preco)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <button type="submit" className="s-sug-todos">
            Ver todos os resultados para “{termo}” <Icon name="chevronRight" />
          </button>
        </div>
      )}
    </form>
  );
}
