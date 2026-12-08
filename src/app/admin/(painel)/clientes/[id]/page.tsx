import Link from "next/link";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { exigirUsuario, pode } from "@/modules/auth";
import { listarGrupos, perfilCliente } from "@/modules/clientes/painel";
import { ROTULO_CONSENTIMENTO, type TipoConsentimento } from "@/modules/clientes/regras";
import { ROTULO_STATUS } from "@/modules/pedidos";
import type { StatusPedido as RotuloStatus } from "@/mock/operacao";
import { cn, iniciaisDe, reais, reaisCurto } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { mascaraDoc, mascaraFone } from "@/ui/loja/mascaras";
import { Card, Chip, StatusChip } from "@/ui/painel/ui";
import { AcoesLgpd, EditarCliente, ObservacoesEquipe } from "./acoes";

type Props = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: "Cliente" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const data = (d: Date | null) => (d ? d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");
const dataHora = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const ORIGEM: Record<string, string> = { checkout: "no checkout", cadastro: "no cadastro", area: "na área do cliente", painel: "pela equipe" };
const CANAL: Record<string, string> = { site: "Site", link: "Link do vendedor", ia: "IA no WhatsApp" };

export default async function PerfilCliente({ params }: Props) {
  await connection();
  const u = await exigirUsuario();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || undefined;
  const [c, grupos] = await Promise.all([perfilCliente(id, { id: u.id, nome: u.nome }, { ip }), listarGrupos()]);
  if (!c) notFound();
  const admin = pode(u.permissoes, "usuarios");
  const removido = !!c.anonimizadoEm;
  const exclusao = c.solicitacoes.find((s) => s.tipo === "excluir" && s.status === "aberta");
  const nascimento = c.nascimento ? c.nascimento.split("-").reverse().join("/") : "—";

  return (
    <>
      <Link href="/admin/clientes" className="mb-3 inline-flex min-h-8 items-center gap-1 rounded-full pr-2 text-sm font-semibold text-muted hover:text-ink">
        <Icon name="chevronLeft" className="size-4" /> Clientes
      </Link>

      {removido && (
        <p className="mb-4 flex items-center gap-2 rounded-[var(--radius-tile)] bg-cloud px-4 py-3 text-sm">
          <Icon name="shield" className="size-4" /> Dados pessoais removidos em {data(c.anonimizadoEm)} (LGPD). Ficam só os pedidos, pelo prazo da lei.
        </p>
      )}

      <div className="grid gap-4 xl:grid-cols-[360px_1fr]">
        {/* Identidade */}
        <div className="space-y-4">
          <Card>
            <div className="flex items-center gap-4">
              <span className="grid size-16 shrink-0 place-items-center rounded-full bg-cloud text-xl font-bold text-ink" aria-hidden>
                {iniciaisDe(c.nome)}
              </span>
              <div className="min-w-0">
                <h1 className="text-xl leading-tight font-bold tracking-tight">{c.nome}</h1>
                <p className="text-sm text-muted">
                  Cliente desde {data(c.criadoEm)} · {c.criadoPor ? `cadastrado por ${c.criadoPor}` : c.conta ? "criou conta na loja" : "comprou sem cadastro"}
                </p>
              </div>
            </div>
            {!removido && (
              <>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  <Chip>{c.grupo ?? "Varejo"}</Chip>
                  {c.conta && <Chip tom="info">Tem conta na loja</Chip>}
                  {c.favoritos > 0 && <Chip>{c.favoritos} favoritos</Chip>}
                </div>
                <dl className="mt-5 space-y-3 text-sm">
                  {[
                    ["user", c.tipo === "pf" ? "CPF" : "CNPJ", mascaraDoc(c.documento)],
                    ["mail", "E-mail", c.email + (c.emailsConfirmados.includes(c.email) ? " (confirmado)" : "")],
                    ["whatsapp", "WhatsApp", mascaraFone(c.whatsapp)],
                    ["star", "Nascimento", nascimento],
                  ].map(([i, k, v]) => (
                    <div key={k} className="flex items-center gap-3">
                      <span className="grid size-8 place-items-center rounded-full bg-snow ring-1 ring-line">
                        <Icon name={i as "user"} className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <dt className="text-xs text-muted">{k}</dt>
                        <dd className="font-medium break-words">{v}</dd>
                      </span>
                    </div>
                  ))}
                </dl>
                <div className="mt-5 flex flex-wrap gap-2">
                  <EditarCliente cliente={{ id: c.id, nome: c.nome, documento: c.documento, email: c.email, whatsapp: c.whatsapp, nascimento: c.nascimento ?? "", grupoId: c.grupoId, conta: c.conta }} grupos={grupos.map((g) => ({ id: g.id, nome: g.nome, descricao: g.descricao }))} />
                  <a href={`https://wa.me/55${c.whatsapp}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-2 rounded-full bg-white px-3.5 text-sm font-semibold ring-1 ring-black/10 hover:bg-snow">
                    <Icon name="whatsapp" className="size-4" /> WhatsApp
                  </a>
                  <Link href="/admin/links" className="inline-flex h-9 items-center gap-2 rounded-full bg-white px-3.5 text-sm font-semibold ring-1 ring-black/10 hover:bg-snow">
                    <Icon name="link" className="size-4" /> Gerar link
                  </Link>
                </div>
              </>
            )}
          </Card>

          {!removido && (
            <Card titulo="Endereços">
              {c.enderecos.length ? (
                <ul className="space-y-2 text-sm">
                  {c.enderecos.map((e) => (
                    <li key={e.id} className="tile p-3">
                      <span className="flex items-center gap-2 font-semibold">
                        {e.apelido || "Endereço"} {e.principal && <Chip>Principal</Chip>}
                      </span>
                      <span className="mt-1 block text-muted">
                        {e.logradouro}, {e.numero}
                        {e.complemento && ` (${e.complemento})`} · {e.bairro} · {e.cidade}/{e.uf} · {e.cep.replace(/^(\d{5})(\d{3})$/, "$1-$2")}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">Nenhum endereço salvo. Os de entrega ficam em cada pedido.</p>
              )}
            </Card>
          )}

          <Card titulo="Privacidade (LGPD)">
            {!removido && (
              <ul className="space-y-2 text-sm">
                {(
                  [
                    ["Ofertas por e-mail", c.marketingEmail],
                    ["Ofertas por WhatsApp", c.marketingWhatsapp],
                  ] as const
                ).map(([k, ok]) => (
                  <li key={k} className="flex items-center gap-2">
                    <Icon name={ok ? "check" : "close"} className={cn("size-4", ok ? "text-ok" : "text-faint")} />
                    <span className="flex-1">{k}</span>
                    <span className="text-xs text-muted">{ok ? "aceito" : "não aceito"}</span>
                  </li>
                ))}
              </ul>
            )}
            {c.consentimentos.length > 0 && (
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer font-semibold">Histórico de consentimento</summary>
                <ul className="mt-2 space-y-1 text-xs text-muted">
                  {c.consentimentos.map((h, i) => (
                    <li key={i}>
                      {dataHora(h.em)} · {ROTULO_CONSENTIMENTO[h.tipo as TipoConsentimento] ?? h.tipo}: {h.aceito ? "aceitou" : "recusou"} {ORIGEM[h.origem] ?? ""}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {c.solicitacoes.length > 0 && (
              <ul className="mt-3 space-y-1.5 text-xs">
                {c.solicitacoes.map((s) => (
                  <li key={s.id} className={cn("rounded-lg px-2.5 py-1.5", s.status === "aberta" ? "bg-warn-50 text-warn" : "bg-snow text-muted")}>
                    {s.tipo === "excluir" ? "Exclusão" : "Exportação"} · {data(s.criadoEm)} · {s.status === "aberta" ? "aguardando a equipe" : s.status === "concluida" ? `concluída${s.concluidoPor ? ` por ${s.concluidoPor}` : ""}` : `recusada: ${s.observacao}`}
                  </li>
                ))}
              </ul>
            )}
            {!removido && admin && <AcoesLgpd id={c.id} nome={c.nome} exclusao={exclusao ? { id: exclusao.id, criadoEm: exclusao.criadoEm.toISOString() } : null} />}
            {!removido && !admin && <p className="mt-3 text-xs text-muted">Exportar e excluir dados ficam com a administração.</p>}
            <p className="mt-2 text-xs text-muted">Cada abertura deste perfil fica registrada na auditoria.</p>
          </Card>
        </div>

        {/* Atividade */}
        <div className="min-w-0 space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ["Total gasto", reaisCurto(c.numeros.totalGasto), "pedidos pagos"],
              ["Pedidos", String(c.pedidos.length), `${c.numeros.pagos} pagos`],
              ["Ticket médio", reaisCurto(c.numeros.ticket), "por pedido pago"],
              ["Última compra", data(c.numeros.ultimaCompra), ""],
            ].map(([k, v, sub]) => (
              <div key={k} className="glass rounded-[var(--radius-tile)] px-4 py-3">
                <p className="text-[13px] font-medium text-muted">{k}</p>
                <p className="mt-0.5 text-xl font-bold tabular">{v}</p>
                {sub && <p className="text-xs text-muted">{sub}</p>}
              </div>
            ))}
          </div>

          <Card titulo="Pedidos">
            {c.pedidos.length === 0 && <p className="text-sm text-muted">Nenhum pedido ainda.</p>}
            <ul className="space-y-2">
              {c.pedidos.map((p) => (
                <li key={p.id}>
                  <Link href={`/admin/pedidos?pedido=${p.numero}`} className="tile flex flex-wrap items-center gap-3 p-3">
                    <span className="w-20 font-semibold tabular">#{p.numero}</span>
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {p.itens} <span className="text-muted">· {data(p.criadoEm)}</span>
                    </span>
                    <span className="text-sm text-muted">{CANAL[p.canal] ?? p.canal}</span>
                    <span className="w-24 text-right font-semibold tabular">{reais(p.totalCentavos)}</span>
                    <StatusChip status={ROTULO_STATUS[p.status] as RotuloStatus} />
                  </Link>
                </li>
              ))}
            </ul>
            {c.pedidos.length === 50 && <p className="mt-2 text-xs text-muted">Mostrando os 50 mais recentes.</p>}
          </Card>

          {!removido && (
            <Card titulo="Observações da equipe">
              <p className="mb-2 text-xs text-muted">Só a equipe vê. Não escreva dados de cartão, senha nem documento.</p>
              <ObservacoesEquipe id={c.id} inicial={c.observacoes} autor={c.observacoesPor ?? ""} data={c.observacoesEm ? dataHora(c.observacoesEm) : ""} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
