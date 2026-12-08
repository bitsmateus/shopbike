"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cn } from "@/lib/format";
import { CAMPOS_POPUP, ORIGENS_LEAD, ROTULO_ORIGEM, type PopupConfig } from "@/modules/leads";
import * as acoes from "@/modules/leads/acoes-painel";
import type { LeadLinha } from "@/modules/leads/repositorio";
import { Icon } from "@/ui/icons";
import { Interruptor, useAviso } from "@/ui/painel/controles";
import { Botao, CampoPainel, Card, Chip, SelectPainel, plural } from "@/ui/painel/ui";

type Filtro = { q: string; origem: string; pagina: number };
type Lista = { linhas: LeadLinha[]; total: number; pagina: number };
const POR_PAGINA = 30;

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");

function urlDe(f: Filtro, mudar: Partial<Filtro>) {
  const n = { ...f, ...mudar };
  const sp = new URLSearchParams();
  if (n.q) sp.set("q", n.q);
  if (n.origem) sp.set("origem", n.origem);
  if (n.pagina > 1) sp.set("p", String(n.pagina));
  const s = sp.toString();
  return s ? `?${s}` : "?";
}

export function ListaLeads({ lista, filtro, total }: { lista: Lista; filtro: Filtro; total: number }) {
  const router = useRouter();
  const [q, setQ] = useState(filtro.q);
  const [revelados, setRevelados] = useState<Record<string, string>>({});
  const [ocupado, iniciar] = useTransition();
  const { avisar, aviso } = useAviso();
  const filtrando = !!(filtro.q || filtro.origem);
  const ir = (mudar: Partial<Filtro>) => router.push(`/admin/leads${urlDe(filtro, { pagina: 1, ...mudar })}`);

  const revelar = (l: LeadLinha) =>
    iniciar(async () => {
      const r = await acoes.revelarContatoLead(l.id);
      if (!r.ok) return avisar(r.erro);
      setRevelados((x) => ({ ...x, [l.id]: [r.whatsapp, r.email].filter(Boolean).join(" · ") }));
      avisar("Contato revelado · registrado na auditoria");
    });

  const excluir = (l: LeadLinha) => {
    if (!confirm(`Excluir o lead ${l.nome}? O contato sai da base e não recebe mais ofertas. Não dá para desfazer.`)) return;
    iniciar(async () => {
      const r = await acoes.excluirLead(l.id);
      avisar(r.ok ? "Lead excluído" : r.erro);
      if (r.ok) router.refresh();
    });
  };

  const ini = (lista.pagina - 1) * POR_PAGINA;
  const exportar = `/admin/leads/exportar${urlDe(filtro, { pagina: 1 }).replace(/^\?$/, "")}`;

  return (
    <Card className="overflow-hidden p-0">
      <div className="border-b border-line p-3 md:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto px-1 text-base font-bold">Captados no site</h2>
          {lista.total > 0 ? (
            <a href={exportar} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-black/10 hover:bg-snow" title="Contatos completos; fica registrado na auditoria">
              <Icon name="download" className="size-4" /> Exportar CSV
            </a>
          ) : (
            <Botao tom="ghost" disabled>
              <Icon name="download" className="size-4" /> Exportar CSV
            </Botao>
          )}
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
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, e-mail, WhatsApp ou interesse" className="flex-1 bg-transparent text-sm font-medium" aria-label="Buscar leads" maxLength={80} />
          </label>
          <select value={filtro.origem} onChange={(e) => ir({ origem: e.target.value })} className="campo h-11 rounded-xl px-3 text-sm" aria-label="Origem">
            <option value="">Todas as origens</option>
            {ORIGENS_LEAD.map((o) => (
              <option key={o} value={o}>
                {ROTULO_ORIGEM[o]}
              </option>
            ))}
          </select>
          {filtrando && (
            <Botao tom="ghost" type="button" onClick={() => (setQ(""), ir({ q: "", origem: "" }))}>
              Limpar
            </Botao>
          )}
        </form>
      </div>
      <div className="overflow-x-auto">
        <table className="tabela min-w-[860px]">
          <thead>
            <tr>
              <th>Nome</th>
              <th>Contato</th>
              <th>Origem</th>
              <th>Interesse</th>
              <th>Quando</th>
              <th>CRM NX</th>
              <th>
                <span className="sr-only">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lista.linhas.map((l) => {
              const completo = revelados[l.id];
              return (
                <tr key={l.id}>
                  <td className="font-semibold whitespace-nowrap">{l.nome}</td>
                  <td>
                    <span className="inline-flex items-center gap-1.5 tabular">
                      {completo ?? l.contato}
                      {!completo && (
                        <button onClick={() => revelar(l)} disabled={ocupado} className="grid size-7 place-items-center rounded-full text-muted hover:bg-snow hover:text-ink" aria-label={`Revelar contato de ${l.nome}`} title="Revelar (fica registrado na auditoria)">
                          <Icon name="eye" className="size-4" />
                        </button>
                      )}
                    </span>
                  </td>
                  <td>{l.origem}</td>
                  <td className="max-w-[220px] truncate" title={l.interesse}>
                    {l.interesse || "—"}
                  </td>
                  <td className="whitespace-nowrap tabular">{quando(l.criadoEm)}</td>
                  <td>
                    {/* TODO(Passo 26): envio ao CRM NX; até lá todo lead fica pendente */}
                    <Chip tom={l.crm === "Enviado" ? "ok" : "warn"}>{l.crm}</Chip>
                    {l.crmErro && <span className="mt-0.5 block text-xs text-muted">{l.crmErro}</span>}
                  </td>
                  <td className="text-right">
                    <button onClick={() => excluir(l)} disabled={ocupado} className="grid size-8 place-items-center rounded-full text-muted hover:bg-snow hover:text-danger" aria-label={`Excluir lead ${l.nome}`} title="Excluir (LGPD)">
                      <Icon name="close" className="size-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {lista.linhas.length === 0 && <p className="p-10 text-center text-sm text-muted">{filtrando ? "Nenhum lead com esses filtros." : "Nenhum lead captado ainda."}</p>}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-sm">
        <span className="text-muted tabular">
          {lista.linhas.length ? `${ini + 1}–${ini + lista.linhas.length}` : "0"} de {lista.total}
          {filtrando && ` (base: ${plural(total, "lead", "leads")})`}
        </span>
        <span className="flex gap-1.5">
          <Botao tom="ghost" tamanho="card" disabled={lista.pagina <= 1} onClick={() => ir({ pagina: lista.pagina - 1, q: filtro.q, origem: filtro.origem })} aria-label="Página anterior">
            <Icon name="chevronLeft" className="size-4" /> Anterior
          </Botao>
          <Botao tom="ghost" tamanho="card" disabled={ini + lista.linhas.length >= lista.total} onClick={() => ir({ pagina: lista.pagina + 1, q: filtro.q, origem: filtro.origem })} aria-label="Próxima página">
            Próxima <Icon name="chevronRight" className="size-4" />
          </Botao>
        </span>
      </div>
      {aviso}
    </Card>
  );
}

const ROTULO_CAMPO: Record<(typeof CAMPOS_POPUP)[number], string> = { email: "Só e-mail", whatsapp: "Só WhatsApp", ambos: "E-mail e WhatsApp" };

/** Pop-up de captação: prévia como o cliente vê e, para quem tem "marketing", a edição. */
export function CardPopup({ inicial, podeEditar, leadsPopup7d }: { inicial: PopupConfig; podeEditar: boolean; leadsPopup7d: number }) {
  const router = useRouter();
  const [f, setF] = useState(inicial);
  const [editando, setEditando] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, iniciar] = useTransition();
  const { avisar, aviso } = useAviso();
  const p = editando ? f : inicial;

  const salvar = () =>
    iniciar(async () => {
      setErro("");
      const r = await acoes.salvarPopup(f);
      if (!r.ok) return setErro(r.erro);
      setEditando(false);
      avisar("Pop-up salvo");
      router.refresh();
    });

  return (
    <Card
      titulo="Pop-up de captação"
      ferramentas={
        podeEditar && !editando ? (
          <Botao tom="ghost" tamanho="card" onClick={() => (setF(inicial), setEditando(true))}>
            Editar pop-up
          </Botao>
        ) : undefined
      }
    >
      <div className="rounded-[var(--radius-tile)] bg-white p-4 ring-1 ring-line">
        <p className="flex items-center justify-between text-xs font-semibold text-faint">
          Prévia <Chip tom={p.ativo ? "ok" : "neutro"}>{p.ativo ? "No ar" : "Desligado"}</Chip>
        </p>
        <p className="mt-2 text-lg leading-tight font-bold">{p.titulo}</p>
        {p.texto && <p className="mt-1 text-sm text-muted">{p.texto}</p>}
        {(p.campo === "email" ? ["Seu e-mail"] : p.campo === "whatsapp" ? ["Seu WhatsApp"] : ["Seu e-mail", "Seu WhatsApp"]).map((c) => (
          <div key={c} className="mt-2 flex h-10 items-center rounded-xl border border-borda-campo px-3 text-sm text-faint" aria-hidden>
            {c}
          </div>
        ))}
        {/* botão da loja: vermelho da marca é o CTA primário do site */}
        <div className="mt-2 grid h-10 place-items-center rounded-full bg-red text-sm font-semibold text-white" aria-hidden>
          {p.botao}
        </div>
      </div>

      {editando ? (
        <div className="mt-4 grid gap-3">
          <div className="flex items-center justify-between gap-3 text-sm font-medium">
            Mostrar na loja <Interruptor ligado={f.ativo} onChange={(v) => setF({ ...f, ativo: v })} rotulo="Mostrar o pop-up na loja" />
          </div>
          <CampoPainel label="Título" value={f.titulo} maxLength={60} onChange={(e) => setF({ ...f, titulo: e.target.value })} />
          <CampoPainel label="Texto" value={f.texto} maxLength={160} onChange={(e) => setF({ ...f, texto: e.target.value })} />
          <SelectPainel label="Pede" value={f.campo} onChange={(e) => setF({ ...f, campo: e.target.value as PopupConfig["campo"] })} opcoes={CAMPOS_POPUP.map((c) => ({ valor: c, rotulo: ROTULO_CAMPO[c] }))} />
          <CampoPainel label="Botão" value={f.botao} maxLength={30} onChange={(e) => setF({ ...f, botao: e.target.value })} />
          <CampoPainel label="Cupom mostrado depois do cadastro" dica="Vazio = sem cupom. Precisa existir em Cupons." value={f.cupom} maxLength={30} onChange={(e) => setF({ ...f, cupom: e.target.value.toUpperCase() })} />
          <div className="grid grid-cols-2 gap-3">
            <CampoPainel label="Aparece após (s)" type="number" min={0} max={300} value={f.atrasoSegundos} onChange={(e) => setF({ ...f, atrasoSegundos: Math.round(Number(e.target.value) || 0) })} />
            <CampoPainel label="Repete a cada (dias)" type="number" min={1} max={90} value={f.intervaloDias} onChange={(e) => setF({ ...f, intervaloDias: Math.round(Number(e.target.value) || 1) })} />
          </div>
          {erro && (
            <p role="alert" className="text-sm font-medium text-danger">
              {erro}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Botao tom="ghost" tamanho="card" onClick={() => (setEditando(false), setErro(""))} disabled={ocupado}>
              Cancelar
            </Botao>
            <Botao tamanho="card" onClick={salvar} disabled={ocupado}>
              {ocupado ? "Salvando…" : "Salvar"}
            </Botao>
          </div>
        </div>
      ) : (
        <dl className="mt-4 grid grid-cols-[140px_1fr] gap-x-3 gap-y-2 text-sm">
          {[
            ["Aparece após", `${inicial.atrasoSegundos} segundos`],
            ["Frequência", inicial.intervaloDias === 1 ? "1 vez por dia" : `1 vez a cada ${inicial.intervaloDias} dias`],
            ["Cupom", inicial.cupom || "—"],
            ["Leads (7 dias)", String(leadsPopup7d)],
          ].map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd className="font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {!podeEditar && <p className="mt-3 text-xs text-muted">Editar o pop-up pede a permissão &quot;Promoções, cupons e vitrine da loja&quot;.</p>}
      {aviso}
    </Card>
  );
}

/** "Avise-me quando chegar": quem está esperando, por produto. */
export function CardAvisos({ avisos }: { avisos: { pendentes: number; porProduto: { produto: string; n: number }[]; enviados30: number } }) {
  return (
    <Card titulo="Avise-me quando chegar">
      <p className="text-sm text-muted">
        {avisos.pendentes ? plural(avisos.pendentes, "pessoa esperando", "pessoas esperando") : "Ninguém esperando reposição."} · {plural(avisos.enviados30, "aviso enviado", "avisos enviados")} em 30 dias
      </p>
      {avisos.porProduto.length > 0 && (
        <ul className="mt-3 grid gap-1.5 text-sm">
          {avisos.porProduto.map((p) => (
            <li key={p.produto} className="flex items-center justify-between gap-3">
              <span className="truncate">{p.produto}</span>
              <span className={cn("font-semibold tabular")}>{p.n}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted">
        O e-mail sai sozinho quando o estoque volta (uma vez por pedido). Reposição pela <Link href="/admin/catalogo" className="underline">Bruning/catálogo</Link>.
      </p>
    </Card>
  );
}
