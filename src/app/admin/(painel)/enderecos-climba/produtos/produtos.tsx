"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { cn, numero } from "@/lib/format";
import * as acoes from "@/modules/climba/acoes-painel";
import type { painelConteudo } from "@/modules/climba/conteudo-repositorio";
import { Icon } from "@/ui/icons";
import { useAviso } from "@/ui/painel/controles";
import { Botao, Card, Chip } from "@/ui/painel/ui";

type Dados = Awaited<ReturnType<typeof painelConteudo>>;
type Linha = Dados["linhas"][number];
type Filtro = { q: string; situacao: string; pagina: number };

const LOJA_ANTIGA = "https://www.shopbike.com.br";
const ABAS: [string, string][] = [
  ["", "Todas"],
  ["provaveis", "Prováveis"],
  ["escolher", "Para escolher"],
  ["ligados", "Ligadas"],
  ["sem_par", "Sem par"],
  ["erro", "Com erro"],
];

function urlDe(f: Filtro, mudar: Partial<Filtro>) {
  const n = { ...f, ...mudar };
  const sp = new URLSearchParams();
  if (n.q) sp.set("q", n.q);
  if (n.situacao) sp.set("situacao", n.situacao);
  if (n.pagina > 1) sp.set("p", String(n.pagina));
  const s = sp.toString();
  return `/admin/enderecos-climba/produtos${s ? `?${s}` : ""}`;
}

/**
 * Liga cada produto da loja antiga ao produto novo: o endereço antigo passa a ir direto para ele (301)
 * e a descrição (e o nome, se o produto ainda tem o da Bruning em maiúsculas) de lá entra no produto que ainda não tem. A sugestão é pelo nome; a equipe confirma.
 */
export function ProdutosLojaAntiga({
  linhas,
  resumo,
  leitura,
  filtro,
  total,
  sugeridas,
  paginas,
}: {
  linhas: Linha[];
  resumo: Dados["resumo"];
  leitura: Dados["leitura"];
  filtro: Filtro;
  total: number;
  sugeridas: number;
  paginas: number;
}) {
  const router = useRouter();
  const { avisar, aviso } = useAviso();
  const [pendente, iniciar] = useTransition();
  const [q, setQ] = useState(filtro.q);
  const [estado, setEstado] = useState(leitura);
  const ir = (mudar: Partial<Filtro>) => router.push(urlDe(filtro, { pagina: 1, ...mudar }));

  // enquanto lê, mostra o andamento e atualiza a lista de vez em quando
  useEffect(() => {
    if (!estado.rodando) return;
    let voltas = 0;
    const t = setInterval(async () => {
      const e = await acoes.estadoLeituraLojaAntiga();
      setEstado(e);
      if (!e.rodando || ++voltas % 5 === 0) router.refresh();
    }, 3_000);
    return () => clearInterval(t);
  }, [estado.rodando, router]);

  const faltam = resumo.enderecos - resumo.lidos + resumo.erros;
  const ler = () =>
    iniciar(async () => {
      const r = await acoes.lerLojaAntiga();
      avisar(r.comecou ? "Lendo a loja antiga: uma página por segundo" : "A leitura já está rodando");
      setEstado(await acoes.estadoLeituraLojaAntiga());
    });
  const parar = () =>
    iniciar(async () => {
      await acoes.pararLeituraLojaAntiga();
      avisar("A leitura para depois da página atual");
    });
  const confirmarProvaveis = () =>
    iniciar(async () => {
      const r = await acoes.confirmarProvaveisLojaAntiga();
      avisar(`${numero(r.ligados)} ligada(s) · ${numero(r.descricoes)} produto(s) ganharam a descrição · ${numero(r.nomes)} o nome`);
      router.refresh();
    });
  const confirmarSugestoes = () => {
    const onde = filtro.q ? ` da busca "${filtro.q}"` : "";
    if (!window.confirm(`Confirmar as ${numero(sugeridas)} sugestões${onde} da aba Para escolher? Cada endereço antigo passa a ir para o produto sugerido. Dá para desfazer uma a uma na aba Ligadas.`)) return;
    iniciar(async () => {
      const r = await acoes.confirmarSugestoesLojaAntiga(filtro.q);
      avisar(`${numero(r.ligados)} ligada(s) · ${numero(r.descricoes)} produto(s) ganharam a descrição · ${numero(r.nomes)} o nome`);
      router.refresh();
    });
  };
  const recalcular = () =>
    iniciar(async () => {
      const r = await acoes.recalcularSugestoesLojaAntiga();
      avisar(`Sugestões recalculadas para ${numero(r.recalculadas)} página(s)`);
      router.refresh();
    });

  return (
    <>
      <Card titulo="Descrição e endereço de cada produto">
        <p className="-mt-2 text-sm text-muted">
          A loja nova lê as páginas de produto da loja atual (shopbike.com.br) e sugere, pelo nome, o produto novo de cada uma. Ao confirmar, o endereço antigo passa a ir direto para o produto
          (redirecionamento definitivo, que mantém a posição no Google) e a descrição de lá entra no produto que ainda não tem. O nome de lá também entra, sem a cor e o tamanho do fim, se o produto ainda tem o nome da Bruning em maiúsculas. Descrição e nome já escritos nunca são trocados. As fotos ficam anotadas para
          importar quando o armazenamento de imagens estiver ligado.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {estado.rodando ? (
            <>
              <span className="inline-flex items-center gap-2 text-sm font-semibold" role="status">
                <span className="size-2 animate-pulse rounded-full bg-ok" aria-hidden />
                Lendo… {numero(estado.lidas)} página(s) lida(s){estado.erros ? `, ${numero(estado.erros)} com erro` : ""}
              </span>
              <Botao tom="ghost" tamanho="card" disabled={pendente} onClick={parar}>
                Parar
              </Botao>
            </>
          ) : (
            faltam > 0 && (
              <Botao tamanho="card" disabled={pendente} onClick={ler}>
                {resumo.lidos ? `Ler as ${numero(faltam)} que faltam` : `Ler as ${numero(resumo.enderecos)} páginas`}
              </Botao>
            )
          )}
          {resumo.provaveis > 0 && (
            <Botao tamanho="card" disabled={pendente} onClick={confirmarProvaveis}>
              Confirmar as {numero(resumo.provaveis)} prováveis
            </Botao>
          )}
          {resumo.lidos > 0 && (
            <Botao tom="ghost" tamanho="card" disabled={pendente} onClick={recalcular}>
              Recalcular sugestões
            </Botao>
          )}
          {!estado.rodando && faltam > 0 && <span className="text-xs text-muted">Leva cerca de {numero(Math.ceil(faltam / 60))} min. Pode sair da tela: continua lendo.</span>}
        </div>
        {resumo.provaveis > 0 && (
          <p className="mt-3 text-xs text-muted">Provável = nome quase igual e bem à frente da segunda opção. Confira alguns na aba Prováveis antes de confirmar todos; dá para desfazer um a um.</p>
        )}
      </Card>

      <Card className="mt-4 overflow-hidden p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="scrollbar-none -mx-1 flex gap-1 overflow-x-auto px-1 py-1" role="tablist" aria-label="Situação">
            {ABAS.map(([k, r]) => (
              <button
                key={k}
                role="tab"
                aria-selected={filtro.situacao === k}
                onClick={() => ir({ situacao: k })}
                className={cn("rounded-full px-3.5 py-1.5 text-sm font-semibold transition", filtro.situacao === k ? "bg-ink text-white" : "text-muted hover:text-ink")}
              >
                {r}
              </button>
            ))}
          </div>
          {filtro.situacao === "escolher" && sugeridas > 0 && (
            <Botao tamanho="card" disabled={pendente} onClick={confirmarSugestoes}>
              Confirmar as {numero(sugeridas)} sugestões{filtro.q ? " da busca" : ""}
            </Botao>
          )}
          <form
            role="search"
            className="campo ml-auto flex h-10 min-w-[220px] items-center gap-2 rounded-xl px-3"
            onSubmit={(e) => {
              e.preventDefault();
              ir({ q: q.trim() });
            }}
          >
            <Icon name="search" className="size-4 text-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome ou endereço (Enter)" aria-label="Buscar na loja antiga" className="flex-1 bg-transparent text-sm" />
          </form>
        </div>
        {linhas.length === 0 ? (
          <p className="p-10 text-center text-sm text-muted">{resumo.lidos ? "Nada nesta situação." : "Nenhuma página lida ainda. Comece por “Ler as páginas”."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tabela min-w-[1000px]">
              <thead>
                <tr>
                  <th>Loja antiga</th>
                  <th>Produto novo</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => (
                  <LinhaProduto key={l.climbaId} l={l} avisar={avisar} aoMudar={() => router.refresh()} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-sm">
          <span className="text-muted tabular">{numero(total)} página(s)</span>
          <span className="flex gap-1.5">
            <Botao tom="ghost" tamanho="card" disabled={filtro.pagina <= 1} onClick={() => router.push(urlDe(filtro, { pagina: filtro.pagina - 1 }))}>
              <Icon name="chevronLeft" className="size-4" /> Anterior
            </Botao>
            <Botao tom="ghost" tamanho="card" disabled={filtro.pagina >= paginas} onClick={() => router.push(urlDe(filtro, { pagina: filtro.pagina + 1 }))}>
              Próxima <Icon name="chevronRight" className="size-4" />
            </Botao>
          </span>
        </div>
      </Card>
      {aviso}
    </>
  );
}

function LinhaProduto({ l, avisar, aoMudar }: { l: Linha; avisar: (m: string) => void; aoMudar: () => void }) {
  const [pendente, iniciar] = useTransition();
  const [escolhendo, setEscolhendo] = useState(false);
  const rodar = (fn: () => Promise<{ ok: boolean; erro?: string }>, ok: string) =>
    iniciar(async () => {
      const r = await fn();
      if (!r.ok) return avisar(r.erro ?? "Não deu certo");
      avisar(ok);
      setEscolhendo(false);
      aoMudar();
    });
  const ligar = (produtoId: string) =>
    iniciar(async () => {
      const r = await acoes.ligarProdutoLojaAntiga(l.climbaId, produtoId);
      if (!r.ok) return avisar(r.erro);
      const trouxe = [r.descricoes ? "a descrição" : "", r.nomes ? "o nome" : ""].filter(Boolean);
      avisar(trouxe.length ? `Ligado, com ${trouxe.join(" e ")} da loja antiga` : "Ligado");
      setEscolhendo(false);
      aoMudar();
    });

  return (
    <tr>
      <td className="w-1/2 align-top">
        <span className="block font-semibold">{l.nome || l.caminho}</span>
        <span className="block text-xs text-muted">{[l.categoria, l.marca, `${l.fotos} foto(s)`, l.temDescricao ? "com descrição" : "sem descrição"].filter(Boolean).join(" · ")}</span>
        <a href={`${LOJA_ANTIGA}${l.caminho}`} target="_blank" rel="noreferrer" className="text-xs text-muted underline underline-offset-2 hover:text-ink">
          {l.caminho}
        </a>
        {l.erro && (
          <span className="mt-1 block">
            <Chip tom="red">{l.erro}</Chip>
          </span>
        )}
        {l.temDescricao && (
          <details className="mt-1 text-xs">
            <summary className="cursor-pointer text-muted hover:text-ink">Ver o começo da descrição</summary>
            <p className="mt-1 whitespace-pre-line text-ink-2">{l.descricao}…</p>
          </details>
        )}
      </td>
      <td className="align-top">
        {l.produtoId ? (
          <div className="flex flex-wrap items-center gap-2">
            <Chip tom="ok">Ligado</Chip>
            <Link href={`/admin/catalogo/${l.produtoId}`} className="font-semibold underline-offset-2 hover:underline">
              {l.produtoNome}
            </Link>
            <Botao tom="ghost" tamanho="card" disabled={pendente} onClick={() => rodar(() => acoes.desligarLojaAntiga(l.climbaId), "Ligação desfeita")}>
              Desfazer
            </Botao>
          </div>
        ) : l.semPar ? (
          <div className="flex flex-wrap items-center gap-2">
            <Chip tom="apagado">Sem par na loja nova</Chip>
            <Botao tom="ghost" tamanho="card" disabled={pendente} onClick={() => rodar(() => acoes.semParLojaAntiga(l.climbaId, false), "Reaberta")}>
              Reabrir
            </Botao>
          </div>
        ) : l.erro ? null : (
          <>
            {l.sugestaoId && (
              <div className="flex flex-wrap items-center gap-2">
                <Chip tom={l.provavel ? "ok" : "warn"}>{l.provavel ? `Provável · ${l.sugestaoNota}%` : `Talvez · ${l.sugestaoNota}%`}</Chip>
                <Link href={`/admin/catalogo/${l.sugestaoId}`} target="_blank" className="font-semibold underline-offset-2 hover:underline">
                  {l.sugestaoNome}
                </Link>
              </div>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {l.sugestaoId && (
                <Botao tamanho="card" disabled={pendente} onClick={() => ligar(l.sugestaoId!)}>
                  Confirmar
                </Botao>
              )}
              <Botao tom="ghost" tamanho="card" disabled={pendente} onClick={() => setEscolhendo((v) => !v)} aria-expanded={escolhendo}>
                {l.sugestaoId ? "Escolher outro" : "Escolher produto"}
              </Botao>
              <Botao tom="ghost" tamanho="card" disabled={pendente} onClick={() => rodar(() => acoes.semParLojaAntiga(l.climbaId, true), "Marcada sem par")}>
                Sem par
              </Botao>
            </div>
            {escolhendo && <EscolherProduto inicial={l.nome} escolher={ligar} />}
          </>
        )}
      </td>
    </tr>
  );
}

function EscolherProduto({ inicial, escolher }: { inicial: string; escolher: (id: string) => void }) {
  const [q, setQ] = useState(inicial.split(" ").slice(0, 3).join(" "));
  const [lista, setLista] = useState<{ id: string; nome: string; codigo: string }[] | null>(null);
  const [pendente, iniciar] = useTransition();
  const buscar = () => iniciar(async () => setLista(await acoes.buscarProdutoNovo(q)));
  return (
    <div className="mt-2 rounded-[var(--radius-tile)] bg-snow p-2">
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          buscar();
        }}
      >
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar produto novo" placeholder="Nome ou código" className="campo h-9 flex-1 rounded-xl bg-white px-2 text-sm" />
        <Botao type="submit" tamanho="card" disabled={pendente}>
          Buscar
        </Botao>
      </form>
      {lista && (
        <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
          {lista.length === 0 && <li className="px-2 text-xs text-muted">Nada com esse nome.</li>}
          {lista.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => escolher(p.id)} className="w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-white">
                {p.nome} <span className="text-xs text-muted">{p.codigo}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
