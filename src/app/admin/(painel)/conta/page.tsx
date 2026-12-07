import type { Metadata } from "next";
import { exigirUsuario } from "@/modules/auth";
import { SENHA_MINIMO } from "@/modules/auth/senha";
import Link from "next/link";
import { codigosRestantes, dispositivosDoUsuario, sessoesDoUsuario } from "@/modules/auth/sessao";
import { CampoSenha } from "@/ui/campo-senha";
import { Icon } from "@/ui/icons";
import { InterruptorLocal } from "@/ui/painel/controles";
import { Botao, Cabecalho, CampoPainel, Card, Chip } from "@/ui/painel/ui";

export const metadata: Metadata = { title: "Minha conta" };

const quando = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function aparelho(ua: string | null) {
  if (!ua) return "Navegador desconhecido";
  const nav = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Navegador";
  const so = /iPhone|iPad/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  return so ? `${nav} · ${so}` : nav;
}

type Props = { searchParams: Promise<{ erro?: string; senha?: string; dispositivos?: string; codigos_restantes?: string }> };

export default async function ContaPage({ searchParams }: Props) {
  const u = await exigirUsuario();
  const { erro, senha, dispositivos: dispOk, codigos_restantes } = await searchParams;
  const [sessoes, dispositivos, restantes] = await Promise.all([sessoesDoUsuario(u.id), dispositivosDoUsuario(u.id), codigosRestantes(u.id)]);
  const iniciais = u.nome.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");

  return (
    <>
      <Cabecalho titulo="Minha conta" />
      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
        <Card titulo="Perfil">
          <div className="mb-4 flex items-center gap-3">
            <span className="grid size-14 place-items-center rounded-full bg-ink text-lg font-bold text-white">{iniciais}</span>
            <div>
              <p className="font-bold">{u.nome}</p>
              <Chip tom="ink">{u.perfil}</Chip>
            </div>
          </div>
          <div className="grid gap-3">
            <CampoPainel label="Nome" defaultValue={u.nome} readOnly />
            <CampoPainel label="E-mail" defaultValue={u.email} readOnly dica="Nome e e-mail são alterados pelo administrador em Usuários e perfis (Passo 5)." />
          </div>
        </Card>

        <Card titulo="Trocar senha">
          {senha === "ok" && <p className="mb-3 rounded-xl bg-ok-50 p-3 text-sm font-medium text-ok">Senha trocada. As outras sessões e os computadores lembrados foram encerrados.</p>}
          {erro && (
            <p role="alert" className="mb-3 flex items-start gap-2 rounded-xl bg-danger-50 p-3 text-sm font-medium text-danger">
              <Icon name="alert" className="mt-0.5 size-4 shrink-0" /> {erro}
            </p>
          )}
          <form action="/api/auth/senha" method="post" className="grid gap-3">
            <input type="hidden" name="origem" value="conta" />
            <input type="hidden" name="usuario" value={u.email} autoComplete="username" />
            <CampoSenha label="Senha atual" name="atual" required autoComplete="current-password" className="h-10 w-full rounded-xl bg-white px-3 text-sm campo transition" />
            <CampoSenha label="Senha nova" name="nova" required minLength={SENHA_MINIMO} autoComplete="new-password" dica={`Mínimo de ${SENHA_MINIMO} caracteres.`} className="h-10 w-full rounded-xl bg-white px-3 text-sm campo transition" />
            <CampoSenha label="Repita a senha nova" name="confirmacao" required minLength={SENHA_MINIMO} autoComplete="new-password" className="h-10 w-full rounded-xl bg-white px-3 text-sm campo transition" />
            <div>
              <Botao tom="ink">Trocar senha</Botao>
            </div>
          </form>
        </Card>

        <Card titulo="Verificação em duas etapas">
          {codigos_restantes !== undefined && (
            <p className="mb-3 rounded-xl bg-warn-50 p-3 text-sm font-medium text-warn">
              Você entrou com um código de recuperação. Restam {codigos_restantes}. Se o celular sumiu, gere códigos novos e guarde.
            </p>
          )}
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Icon name="shield" className="size-5 text-ok" /> Ativa com o app autenticador
          </p>
          <p className="mt-1 text-sm text-muted">Toda entrada pede o código de 6 dígitos do Google Authenticator, menos nos computadores lembrados.</p>
          <div className="mt-4 flex items-center justify-between rounded-xl bg-white/70 p-3 text-sm ring-1 ring-black/5">
            <span>
              Códigos de recuperação: <strong className={restantes <= 3 ? "text-danger" : ""}>{restantes} de 10</strong>
            </span>
            <Link href="/admin/codigos-recuperacao" className="font-semibold underline-offset-2 hover:underline">
              Gerar novos
            </Link>
          </div>
          <p className="mt-4 mb-2 text-sm font-semibold">Computadores lembrados (30 dias)</p>
          {dispOk && <p className="mb-2 text-xs font-medium text-ok">Pronto. O próximo login nesses computadores vai pedir o código.</p>}
          {dispositivos.length === 0 ? (
            <p className="text-sm text-muted">Nenhum. Marque “Lembrar este computador” ao digitar o código.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {dispositivos.map((d) => (
                <li key={d.id} className="tile flex items-center gap-3 p-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{aparelho(d.navegador)}</span>
                    <span className="text-xs text-muted">
                      desde {quando(d.criadoEm)} · até {quando(d.expiraEm)}
                    </span>
                  </span>
                  <form action="/api/auth/dispositivos" method="post">
                    <input type="hidden" name="dispositivo" value={d.id} />
                    <button className="text-xs font-semibold text-danger">Esquecer</button>
                  </form>
                </li>
              ))}
              {dispositivos.length > 1 && (
                <li>
                  <form action="/api/auth/dispositivos" method="post">
                    <input type="hidden" name="dispositivo" value="todos" />
                    <button className="text-xs font-semibold text-danger">Esquecer todos</button>
                  </form>
                </li>
              )}
            </ul>
          )}
        </Card>

        <div className="space-y-4">
          <Card titulo="Sessões abertas">
            <ul className="space-y-2 text-sm">
              {sessoes.map((s) => (
                <li key={s.id} className="tile flex items-center gap-3 p-3">
                  <Icon name={/iPhone|Android/.test(s.navegador ?? "") ? "device" : "store"} className="size-5 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{aparelho(s.navegador)}</span>
                    <span className="text-xs text-muted">
                      entrou {quando(s.criadaEm)} · usado {quando(s.ultimoUso)}
                    </span>
                  </span>
                  {s.id === u.sessaoId ? (
                    <Chip tom="ok">Esta</Chip>
                  ) : (
                    <form action="/api/auth/sessoes" method="post">
                      <input type="hidden" name="sessao" value={s.id} />
                      <button className="text-xs font-semibold text-danger">Encerrar</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
            <form action="/api/auth/sair" method="post" className="mt-3">
              <Botao tom="ghost">
                <Icon name="logout" className="size-4" /> Sair deste computador
              </Botao>
            </form>
          </Card>
          <Card titulo="Meus alertas">
            {[
              ["Pedido em análise no antifraude", true],
              ["Integração parada", true],
              ["Novo pedido pago", false],
              ["Resumo do dia às 18h", true],
            ].map(([t, on]) => (
              <label key={t as string} className="flex items-center justify-between border-b border-black/5 py-2.5 text-sm">
                {t} <InterruptorLocal inicial={on as boolean} rotulo={t as string} />
              </label>
            ))}
            <p className="mt-2 text-xs text-muted">Alertas ainda de exemplo: ligam junto com as notificações.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
