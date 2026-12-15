"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { cn } from "@/lib/format";
import { LogoSistema } from "@/ui/brand";
import { Icon, type IconName } from "@/ui/icons";
import * as acoesAlertas from "@/modules/alertas/acoes";
import { buscarGlobal } from "@/modules/painel/acoes";
import type { ResultadoBusca } from "@/modules/painel/busca";
import type { AlertaSino } from "@/modules/alertas/repositorio";
import { INFO_ALERTA } from "@/modules/alertas/regras";
import { permissaoDaRota, pode } from "@/modules/auth/permissoes";
import { areas, type Area } from "./navegacao";

const casa = (path: string, href: string) => (href === "/admin" ? path === "/admin" : path === href || path.startsWith(href + "/"));
const areaDe = (lista: Area[], path: string) => lista.find((a) => casa(path, a.href) || a.subs?.some((s) => casa(path, s.href)));
const liberado = (permissoes: readonly string[], href: string) => href === "/" || pode(permissoes, permissaoDaRota(href));

/** Menu do perfil: tira as telas sem permissão; a área aponta para a primeira sub-aba liberada. */
function areasDoPerfil(permissoes: readonly string[]): Area[] {
  return areas.flatMap((a) => {
    if (!a.subs) return liberado(permissoes, a.href) ? [a] : [];
    const subs = a.subs.filter((s) => liberado(permissoes, s.href));
    return subs.length ? [{ ...a, href: subs[0].href, subs }] : [];
  });
}

/* Barra lateral = ações rápidas. Buscar e Relatórios já estão no menu de cima, então não se repetem aqui. */
/** Atalhos da busca global (sem texto digitado). Com texto, a busca acha pedidos, clientes e produtos. */
const atalhosBusca: { icon: IconName; rotulo: string; href: string }[] = [
  { icon: "doc", rotulo: "Pedidos", href: "/admin/pedidos" },
  { icon: "shield", rotulo: "Fila do antifraude", href: "/admin/antifraude" },
  { icon: "box", rotulo: "Catálogo", href: "/admin/catalogo" },
  { icon: "users", rotulo: "Clientes", href: "/admin/clientes" },
  { icon: "truck", rotulo: "Expedição", href: "/admin/expedicao" },
];

const dock: { icon: IconName; rotulo: string; href?: string }[] = [
  { icon: "link", rotulo: "Novo link de pagamento", href: "/admin/links" },
  { icon: "truck", rotulo: "Expedição", href: "/admin/expedicao" },
  { icon: "menu", rotulo: "Mapa do sistema", href: "/admin/mapa" },
  { icon: "store", rotulo: "Abrir a loja", href: "/" },
  { icon: "gear", rotulo: "Configurações", href: "/admin/configuracoes" },
];

export type Sino = { alertas: AlertaSino[]; novos: number };

/**
 * `contagens`: número no menu por área (href → quantidade), lido do banco no layout.
 * `sino`: alertas internos (Passo 24); atualiza a cada minuto com a aba visível e ao abrir.
 */
export function PainelShell({
  children,
  usuario,
  contagens = {},
  sino: sinoInicial = { alertas: [], novos: 0 },
}: {
  children: React.ReactNode;
  usuario: { nome: string; perfil: string; permissoes: string[] };
  contagens?: Record<string, number>;
  sino?: Sino;
}) {
  const iniciais = usuario.nome.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";
  const path = usePathname();
  const [busca, setBusca] = useState(false);
  const [avisos, setAvisos] = useState(false);
  const minhasAreas = useMemo(() => areasDoPerfil(usuario.permissoes), [usuario.permissoes]);
  const meuDock = useMemo(() => dock.filter((d) => !d.href || liberado(usuario.permissoes, d.href)), [usuario.permissoes]);
  const area = areaDe(minhasAreas, path);
  const [sino, setSino] = useState<Sino>(sinoInicial);
  const atualizarSino = useCallback(() => {
    acoesAlertas.lerSino().then(setSino, () => {});
  }, []);
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") atualizarSino();
    }, 60_000);
    return () => clearInterval(t);
  }, [atualizarSino]);
  const novas = sino.novos;
  const meusAtalhos = useMemo(() => atalhosBusca.filter((a) => liberado(usuario.permissoes, a.href)), [usuario.permissoes]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setBusca((v) => !v);
      }
      if (e.key === "Escape") {
        setBusca(false);
        setAvisos(false);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  return (
    <div className="painel-bg">
      <a href="#painel" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-white">
        Pular para o conteúdo
      </a>
      <header className="topnav sticky top-0 z-40 px-[clamp(12px,1.6vw,28px)] py-2">
        <div className="mx-auto flex max-w-[1840px] flex-wrap items-center gap-3 xl:flex-nowrap">
          <Link href="/admin" className="glass flex h-12 shrink-0 items-center rounded-full px-4" aria-label="Painel ShopBike">
            <LogoSistema compact />
          </Link>
          <nav aria-label="Áreas do painel" className="glass scrollbar-none order-3 flex h-12 w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-full p-1 xl:order-none xl:mx-auto xl:w-auto">
            {minhasAreas
              .filter((a) => !a.noMenu)
              .map((a) => {
                const ativa = area === a;
                return (
                  <Link
                    key={a.href}
                    href={a.href}
                    aria-current={ativa ? "page" : undefined}
                    className={cn(
                      "relative inline-flex h-full shrink-0 items-center gap-2 rounded-full px-3.5 text-sm font-semibold transition",
                      ativa ? "bg-ink text-white shadow-[0_6px_16px_-8px_#1a191799]" : "text-ink-2 hover:bg-snow",
                    )}
                  >
                    {a.rotulo}
                    {contagens[a.href] ? <span className="grid min-w-5 place-items-center rounded-full bg-red px-1 text-xs font-bold text-white">{contagens[a.href]}</span> : null}
                  </Link>
                );
              })}
          </nav>
          <div className="relative ml-auto flex items-center gap-2 xl:ml-0">
            <button onClick={() => setBusca(true)} className="glass grid size-11 place-items-center rounded-full" aria-label="Buscar (Ctrl K)" title="Buscar (Ctrl K)">
              <Icon name="search" />
            </button>
            <button
              onClick={() => {
                if (!avisos) atualizarSino();
                setAvisos((v) => !v);
              }}
              aria-expanded={avisos} className="glass relative grid size-11 place-items-center rounded-full" aria-label={novas ? `Notificações, ${novas} ${novas === 1 ? "nova" : "novas"}` : "Notificações"}>
              <Icon name="bell" />
              {novas > 0 && <span className="absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-red px-1 text-[11px] font-bold text-white ring-2 ring-white">{novas > 9 ? "9+" : novas}</span>}
            </button>
            <Link href="/admin/conta" className="glass flex h-11 items-center gap-2 rounded-full pr-1.5 pl-1.5 2xl:pr-4" aria-label="Minha conta">
              <span className="grid size-9 place-items-center rounded-full bg-ink text-sm font-bold text-white">{iniciais}</span>
              <span className="hidden text-left text-sm leading-tight 2xl:block">
                <span className="block font-semibold">{usuario.nome}</span>
                <span className="text-xs text-muted">{usuario.perfil}</span>
              </span>
            </Link>
            <form action="/api/auth/sair" method="post">
              <button className="glass grid size-11 place-items-center rounded-full" aria-label="Sair do painel" title="Sair do painel">
                <Icon name="logout" />
              </button>
            </form>
            {avisos && (
              <CentralAvisos
                sino={sino}
                configurar={pode(usuario.permissoes, "usuarios")}
                fechar={() => setAvisos(false)}
                marcarLidas={() => {
                  setSino((s) => ({ novos: 0, alertas: s.alertas.map((a) => ({ ...a, novo: false })) }));
                  acoesAlertas.marcarSinoLido().catch(() => {});
                }}
              />
            )}
          </div>
        </div>
      </header>

      {/* Dock: vertical no desktop, rodapé no celular */}
      <nav
        aria-label="Atalhos"
        className="glass fixed inset-x-3 bottom-3 z-40 flex justify-around rounded-full p-1.5 md:inset-x-auto md:top-1/2 md:bottom-auto md:left-5 md:-translate-y-1/2 md:flex-col md:gap-1"
      >
        {meuDock.map((d) => {
          // A barra lateral não marca item ativo: aba (seção) e subaba (página) já dizem onde se está.
          const cls = "group relative grid size-11 place-items-center rounded-full text-ink-2 transition hover:bg-snow";
          const tip = (
            <span className="pointer-events-none absolute left-[calc(100%+12px)] hidden rounded-full bg-ink px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-white opacity-0 transition group-hover:opacity-100 md:block">
              {d.rotulo}
            </span>
          );
          return d.href ? (
            <Link key={d.rotulo} href={d.href} className={cls} aria-label={d.rotulo}>
              <Icon name={d.icon} />
              {tip}
            </Link>
          ) : (
            <button key={d.rotulo} className={cls} aria-label={d.rotulo} onClick={() => setBusca(true)}>
              <Icon name={d.icon} />
              {tip}
            </button>
          );
        })}
      </nav>

      <main id="painel" className="mx-auto max-w-[1840px] px-[clamp(12px,1.6vw,28px)] pt-3 pb-28 md:pl-[96px] md:pb-12">
        {area?.subs && (
          <nav aria-label={`Seções de ${area.rotulo}`} className="scrollbar-none -mx-1 mb-2 flex gap-1 overflow-x-auto px-1 py-1">
            {area.subs.map((s) => {
              const ativa = casa(path, s.href);
              return (
                <Link
                  key={s.href}
                  href={s.href}
                  aria-current={ativa ? "page" : undefined}
                  className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold transition", ativa ? "bg-white text-ink shadow-[var(--shadow-soft)] ring-1 ring-black/5" : "text-muted hover:text-ink")}
                >
                  {s.rotulo}
                </Link>
              );
            })}
          </nav>
        )}
        {children}
      </main>

      {busca && <BuscaGlobal atalhos={meusAtalhos} fechar={() => setBusca(false)} />}
    </div>
  );
}

function CentralAvisos({ sino, configurar, fechar, marcarLidas }: { sino: Sino; configurar: boolean; fechar: () => void; marcarLidas: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) fechar();
    };
    setTimeout(() => document.addEventListener("mousedown", f));
    return () => document.removeEventListener("mousedown", f);
  }, [fechar]);
  return (
    <div ref={ref} className="glass-strong rise absolute top-[calc(100%+10px)] right-0 z-50 w-[min(380px,calc(100vw-24px))] rounded-[22px] p-2" role="dialog" aria-label="Notificações">
      <div className="flex items-center justify-between px-3 pt-2 pb-1">
        <p className="font-bold">Notificações</p>
        {sino.novos > 0 && (
          <button onClick={marcarLidas} className="text-xs font-semibold text-muted hover:text-ink">
            Marcar todas como lidas
          </button>
        )}
      </div>
      {sino.alertas.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted">Nenhum alerta nos últimos 7 dias.</p>}
      <ul className="max-h-[min(60vh,480px)] overflow-y-auto">
        {sino.alertas.map((n) => {
          const corpo = (
            <>
              <span className="relative grid size-9 shrink-0 place-items-center rounded-full bg-snow">
                <Icon name={INFO_ALERTA[n.tipo].icone} className="size-4" />
                {n.novo && <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-red ring-2 ring-white" />}
              </span>
              <span className="min-w-0 text-sm">
                <span className={cn("block", n.novo && "font-semibold")}>
                  {n.titulo}
                  {n.novo && <span className="sr-only"> (novo)</span>}
                </span>
                <span className="block text-xs text-ink-2">{n.texto}</span>
                <span className="block text-xs text-muted">{n.quando}</span>
              </span>
            </>
          );
          return (
            <li key={n.id}>
              {n.link ? (
                <Link href={n.link} onClick={fechar} className="flex gap-3 rounded-2xl px-3 py-2.5 hover:bg-snow">
                  {corpo}
                </Link>
              ) : (
                <div className="flex gap-3 rounded-2xl px-3 py-2.5">{corpo}</div>
              )}
            </li>
          );
        })}
      </ul>
      {configurar && (
        <Link href="/admin/notificacoes?aba=alertas" onClick={fechar} className="block rounded-2xl px-3 py-2.5 text-center text-sm font-semibold hover:bg-snow">
          Configurar alertas
        </Link>
      )}
    </div>
  );
}

function BuscaGlobal({ atalhos, fechar }: { atalhos: typeof atalhosBusca; fechar: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [res, setRes] = useState<{ q: string; itens: ResultadoBusca[] } | null>(null);
  const termo = q.trim();
  useEffect(() => {
    if (termo.length < 2) return;
    const t = setTimeout(() => {
      buscarGlobal(termo).then((itens) => setRes({ q: termo, itens }), () => setRes({ q: termo, itens: [] }));
    }, 250);
    return () => clearTimeout(t);
  }, [termo]);
  const atual = termo.length >= 2 && res?.q === termo ? res.itens : null;
  const buscando = termo.length >= 2 && res?.q !== termo;
  const grupos = atual ? (["Pedidos", "Clientes", "Produtos"] as const).map((g) => ({ g, itens: atual.filter((r) => r.grupo === g) })).filter((x) => x.itens.length) : [];
  const icone: Record<ResultadoBusca["grupo"], IconName> = { Pedidos: "doc", Clientes: "users", Produtos: "box" };
  return (
    <div className="fixed inset-0 z-50 grid place-items-start bg-ink/25 p-4 pt-[12vh] backdrop-blur-sm" role="dialog" aria-modal aria-label="Busca global">
      <button className="absolute inset-0" aria-label="Fechar busca" onClick={fechar} />
      <div className="glass-strong rise relative mx-auto w-full max-w-2xl rounded-[26px] p-2">
        <label className="flex h-14 items-center gap-3 px-4">
          <Icon name="search" className="size-5 shrink-0 text-faint" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && atual?.[0]) {
                e.preventDefault();
                fechar();
                router.push(atual[0].href);
              }
            }}
            placeholder="Buscar pedido, cliente, CPF, produto ou SKU…"
            aria-label="Buscar pedido, cliente, CPF, produto ou SKU"
            className="h-full flex-1 bg-transparent text-lg outline-none placeholder:text-faint"
          />
          <kbd className="rounded-md bg-snow px-2 py-1 text-xs text-muted">Esc</kbd>
        </label>
        <div className="max-h-[60vh] overflow-y-auto border-t border-line p-2" aria-live="polite">
          {termo.length < 2 && (
            <>
              <p className="px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-faint uppercase">Ir para</p>
              {atalhos.map((a) => (
                <Link key={a.href} href={a.href} onClick={fechar} className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-snow">
                  <span className="grid size-9 place-items-center rounded-full bg-snow">
                    <Icon name={a.icon} className="size-4" />
                  </span>
                  <span className="flex-1 font-medium">{a.rotulo}</span>
                </Link>
              ))}
            </>
          )}
          {buscando && <p className="px-3 py-6 text-center text-sm text-muted">Buscando…</p>}
          {atual && atual.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted">Nada encontrado para “{termo}”.</p>}
          {grupos.map(({ g, itens }) => (
            <div key={g}>
              <p className="px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-faint uppercase">{g}</p>
              {itens.map((r) => (
                <Link key={r.href} href={r.href} onClick={fechar} className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-snow">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-snow">
                    <Icon name={icone[g]} className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.titulo}</span>
                    {r.detalhe && <span className="block truncate text-xs text-muted">{r.detalhe}</span>}
                  </span>
                </Link>
              ))}
            </div>
          ))}
          {atual && atual.length > 0 && <p className="px-3 pt-2 pb-1 text-xs text-muted">Enter abre o primeiro. Até 5 por grupo; a lista completa fica na tela de cada um.</p>}
        </div>
      </div>
    </div>
  );
}
