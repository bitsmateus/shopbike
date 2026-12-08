"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ROTULO_COMO, ROTULO_SITUACAO, ROTULO_TIPO, type Situacao, type TipoEndereco } from "@/modules/climba";
import * as acoes from "@/modules/climba/acoes-painel";
import { numero } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { useAviso } from "@/ui/painel/controles";
import { Botao, Card, Chip } from "@/ui/painel/ui";

type Linha = { caminho: string; tipo: TipoEndereco; destino: string | null; status: number; situacao: Situacao; como: string; manual: boolean; acessos: number; ultimoAcesso: string | null };
type Filtro = { q: string; tipo: string; situacao: string; pagina: number };

const TOM = { certo: "ok", provisorio: "warn", faltando: "red" } as const;
const EXPORTAR = "/admin/enderecos-climba/exportar";

function urlDe(f: Filtro, mudar: Partial<Filtro>) {
  const n = { ...f, ...mudar };
  const sp = new URLSearchParams();
  if (n.q) sp.set("q", n.q);
  if (n.tipo) sp.set("tipo", n.tipo);
  if (n.situacao) sp.set("situacao", n.situacao);
  if (n.pagina > 1) sp.set("p", String(n.pagina));
  const s = sp.toString();
  return `/admin/enderecos-climba${s ? `?${s}` : ""}`;
}

export function ListaEnderecos({ linhas, filtro, total, pagina, paginas }: { linhas: Linha[]; filtro: Filtro; total: number; pagina: number; paginas: number }) {
  const router = useRouter();
  const [q, setQ] = useState(filtro.q);
  const [editando, setEditando] = useState<string | null>(null);
  const [valor, setValor] = useState("");
  const [ocupado, iniciar] = useTransition();
  const { avisar, aviso } = useAviso();
  const ir = (mudar: Partial<Filtro>) => router.push(urlDe(filtro, { pagina: 1, ...mudar }));

  const salvar = (caminho: string, destino: string) =>
    iniciar(async () => {
      const r = await acoes.salvarDestino(caminho, destino);
      if (!r.ok) return avisar(r.erro);
      avisar(destino ? "Destino salvo · registrado na auditoria" : "Destino manual removido");
      setEditando(null);
      router.refresh();
    });

  return (
    <Card className="overflow-hidden p-0">
      <div className="border-b border-line p-3 md:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto px-1 text-base font-bold">
            {numero(total)} {total === 1 ? "endereço" : "endereços"}
          </h2>
          {/* download de arquivo: <a> de propósito (o Link tentaria navegar) */}
          <a href={EXPORTAR} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-black/10 hover:bg-snow">
            <Icon name="download" className="size-4" /> Exportar CSV
          </a>
        </div>
        <form
          className="mt-3 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            ir({ q: q.trim() });
          }}
        >
          <label className="campo flex h-11 min-w-[220px] flex-1 items-center gap-2 rounded-full px-4">
            <Icon name="search" className="size-4 text-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Endereço antigo ou destino" className="flex-1 bg-transparent text-sm font-medium" aria-label="Buscar endereços" maxLength={120} />
          </label>
          <select value={filtro.tipo} onChange={(e) => ir({ tipo: e.target.value })} className="campo h-11 rounded-xl px-3 text-sm" aria-label="Tipo">
            <option value="">Todos os tipos</option>
            {Object.entries(ROTULO_TIPO).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select value={filtro.situacao} onChange={(e) => ir({ situacao: e.target.value })} className="campo h-11 rounded-xl px-3 text-sm" aria-label="Situação">
            <option value="">Todas as situações</option>
            {Object.entries(ROTULO_SITUACAO).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </form>
      </div>
      <div className="overflow-x-auto">
        <table className="tabela min-w-[860px]">
          <thead>
            <tr>
              <th>Endereço antigo</th>
              <th>Tipo</th>
              <th>Vai para</th>
              <th className="text-right">Acessos</th>
              <th>
                <span className="sr-only">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.caminho}>
                <td className="max-w-[300px] truncate font-medium" title={l.caminho}>
                  {l.caminho}
                </td>
                <td>{ROTULO_TIPO[l.tipo]}</td>
                <td className="max-w-[340px]">
                  {editando === l.caminho ? (
                    <form
                      className="flex items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        salvar(l.caminho, valor);
                      }}
                    >
                      <input value={valor} onChange={(e) => setValor(e.target.value)} placeholder="/c/pecas ou /p/slug" className="campo h-9 min-w-0 flex-1 rounded-lg px-2 text-sm" aria-label={`Destino de ${l.caminho}`} autoFocus maxLength={500} />
                      <Botao tamanho="card" disabled={ocupado}>
                        Salvar
                      </Botao>
                      <Botao tamanho="card" tom="ghost" type="button" onClick={() => setEditando(null)}>
                        Cancelar
                      </Botao>
                    </form>
                  ) : (
                    <span className="flex flex-wrap items-center gap-2">
                      <Chip tom={TOM[l.situacao]}>{ROTULO_SITUACAO[l.situacao]}</Chip>
                      {l.destino && (
                        <a href={l.destino} target="_blank" rel="noreferrer" className="truncate text-sm underline-offset-2 hover:underline" title={l.destino}>
                          {l.destino}
                        </a>
                      )}
                      <span className="w-full text-xs text-muted">{ROTULO_COMO[l.como] ?? l.como}</span>
                    </span>
                  )}
                </td>
                <td className="text-right tabular">{numero(l.acessos)}</td>
                <td className="whitespace-nowrap text-right">
                  {editando !== l.caminho && (
                    <>
                      <button
                        onClick={() => (setEditando(l.caminho), setValor(l.manual ? (l.destino ?? "") : ""))}
                        className="grid size-8 place-items-center rounded-full text-muted hover:bg-snow hover:text-ink"
                        aria-label={`Definir destino de ${l.caminho}`}
                        title="Definir destino manual"
                      >
                        <Icon name="edit" className="size-4" />
                      </button>
                      {l.manual && (
                        <button onClick={() => salvar(l.caminho, "")} disabled={ocupado} className="text-xs font-semibold text-muted hover:text-ink">
                          tirar manual
                        </button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!linhas.length && <p className="p-6 text-center text-sm text-muted">Nenhum endereço {filtro.q || filtro.tipo || filtro.situacao ? "com esses filtros" : "ainda: importe o sitemap da Climba"}.</p>}
      </div>
      {paginas > 1 && (
        <div className="flex items-center justify-between border-t border-line p-3 text-sm">
          <Botao tom="ghost" tamanho="card" disabled={pagina <= 1} onClick={() => router.push(urlDe(filtro, { pagina: pagina - 1 }))}>
            Anterior
          </Botao>
          <span className="text-muted tabular">
            Página {pagina} de {paginas}
          </span>
          <Botao tom="ghost" tamanho="card" disabled={pagina >= paginas} onClick={() => router.push(urlDe(filtro, { pagina: pagina + 1 }))}>
            Próxima
          </Botao>
        </div>
      )}
      {aviso}
    </Card>
  );
}

export function ImportarSitemap({ vazio }: { vazio: boolean }) {
  const router = useRouter();
  const arquivo = useRef<HTMLInputElement>(null);
  const [ocupado, iniciar] = useTransition();
  const { avisar, aviso } = useAviso();
  const fim = (r: { ok: true; lidos: number; novos: number } | { ok: false; erro: string }) => {
    if (!r.ok) return avisar(r.erro);
    avisar(`${numero(r.lidos)} endereços lidos · ${numero(r.novos)} novos`);
    router.refresh();
  };
  return (
    <Card titulo="Sitemap da Climba">
      <p className="text-sm text-muted">
        {vazio ? "Comece trazendo todos os endereços públicos da loja antiga." : "Rode de novo perto da virada: entram só os endereços novos; vínculos e destinos manuais ficam como estão."}
      </p>
      <div className="mt-3 grid gap-2">
        <Botao tamanho="card" disabled={ocupado} onClick={() => iniciar(async () => fim(await acoes.baixarSitemapAgora()))}>
          <Icon name="download" className="size-4" /> {ocupado ? "Importando…" : "Baixar de shopbike.com.br"}
        </Botao>
        <Botao tamanho="card" tom="ghost" disabled={ocupado} onClick={() => arquivo.current?.click()}>
          <Icon name="arrowUp" className="size-4" /> Enviar arquivo (.xml ou .gz)
        </Botao>
        <input
          ref={arquivo}
          type="file"
          accept=".xml,.gz,application/xml,application/gzip"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            const d = new FormData();
            d.set("arquivo", f);
            iniciar(async () => fim(await acoes.enviarSitemap(d)));
          }}
        />
      </div>
      {aviso}
    </Card>
  );
}
