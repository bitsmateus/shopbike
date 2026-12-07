import type { Metadata } from "next";
import Link from "next/link";
import { cn } from "@/lib/format";
import { listarAuditoria, resumoAuditoria } from "@/modules/auditoria";
import { Icon } from "@/ui/icons";
import { Cabecalho, Card, Chip, type Tom } from "@/ui/painel/ui";

export const metadata: Metadata = { title: "Auditoria" };

type Props = { searchParams: Promise<{ aba?: string; q?: string; dias?: string }> };

const fmt = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });

function tom(acao: string, sucesso: boolean): Tom {
  if (!sucesso) return "red";
  if (/desativado|redefinido|bloque|perfil|estorn/.test(acao)) return "warn";
  if (/convidado|reativado|login$|aceito/.test(acao)) return "ok";
  return "neutro";
}

const rotuloAcao: Record<string, string> = {
  "auth.login": "Entrou",
  "auth.logout": "Saiu",
  "auth.senha_errada": "Senha errada",
  "auth.usuario_bloqueado": "Bloqueado",
  "auth.login_bloqueado": "Tentou bloqueado",
  "auth.login_inativo": "Acesso desativado",
  "auth.email_desconhecido": "E-mail sem acesso",
  "auth.codigo_errado": "Código errado",
  "auth.autenticador_ativado": "Autenticador ativado",
  "auth.dispositivo_lembrado": "Computador lembrado",
  "auth.dispositivos_esquecidos": "Computador esquecido",
  "auth.codigos_gerados": "Códigos de recuperação",
  "auth.senha_trocada": "Trocou a senha",
  "auth.troca_senha_falhou": "Troca de senha falhou",
  "auth.redefinicao_pedida": "Esqueci a senha",
  "auth.senha_redefinida": "Redefiniu a senha",
  "auth.convite_aceito": "Aceitou convite",
  "auth.sessao_encerrada": "Encerrou sessão",
  "usuario.convidado": "Convite",
  "usuario.convite_reenviado": "Convite reenviado",
  "usuario.perfil_alterado": "Perfil alterado",
  "usuario.nome_alterado": "Nome alterado",
  "usuario.desativado": "Desativação",
  "usuario.reativado": "Reativação",
  "usuario.autenticador_redefinido": "Autenticador redefinido",
  "usuario.link_senha_enviado": "Link de senha",
  "usuario.desbloqueado": "Desbloqueio",
  "perfil.alterado": "Permissões",
  "relatorio.exportado": "Exportação",
  "expedicao.etiquetas": "Etiquetas",
  "vitrine.publicada": "Vitrine publicada",
  "vitrine.rascunho_descartado": "Rascunho descartado",
};

export default async function AuditoriaPage({ searchParams }: Props) {
  const { aba = "acao", q = "", dias = "30" } = await searchParams;
  const categoria = aba === "acesso" ? "acesso" : "acao";
  const nDias = [1, 7, 30, 90, 365].includes(Number(dias)) ? Number(dias) : 30;
  const [linhas, resumo] = await Promise.all([listarAuditoria({ categoria, busca: q.trim().slice(0, 80) || undefined, dias: nDias, limite: 300 }), resumoAuditoria()]);
  const link = (p: Record<string, string>) => `/admin/auditoria?${new URLSearchParams({ aba: categoria, q, dias: String(nDias), ...p })}`;

  return (
    <>
      <Cabecalho
        titulo="Auditoria"
        kpis={[
          { icon: "doc", rotulo: "Ações registradas (7 dias)", valor: `${resumo.acoes7d}` },
          { icon: "alert", rotulo: "Acessos com falha (7 dias)", valor: `${resumo.falhasAcesso7d}` },
          { icon: "clock", rotulo: "Mostrando", valor: `${linhas.length}${linhas.length === 300 ? "+" : ""}` },
        ]}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <nav className="glass inline-flex rounded-full p-1.5" role="tablist">
          {[
            ["acao", "Ações sensíveis"],
            ["acesso", "Acessos ao painel"],
          ].map(([k, r]) => (
            <Link key={k} href={link({ aba: k })} role="tab" aria-selected={categoria === k} className={cn("rounded-full px-4 py-2 text-sm font-semibold transition", categoria === k ? "bg-ink text-white" : "text-ink-2 hover:bg-white/70")}>
              {r}
            </Link>
          ))}
        </nav>
        <span className="flex-1" />
        <form className="flex flex-wrap items-center gap-2" action="/admin/auditoria">
          <input type="hidden" name="aba" value={categoria} />
          <select name="dias" defaultValue={String(nDias)} className="glass h-11 rounded-full px-4 text-sm" aria-label="Período">
            {[
              [1, "Hoje"],
              [7, "7 dias"],
              [30, "30 dias"],
              [90, "90 dias"],
              [365, "12 meses"],
            ].map(([v, r]) => (
              <option key={v} value={v}>
                {r}
              </option>
            ))}
          </select>
          <label className="glass flex h-11 min-w-[260px] items-center gap-2 rounded-full px-4">
            <Icon name="search" className="size-4 text-faint" />
            <input name="q" defaultValue={q} placeholder="Pessoa, ação ou alvo" className="flex-1 bg-transparent text-sm outline-none" aria-label="Buscar na auditoria" />
          </label>
          <button className="h-11 rounded-full bg-ink px-4 text-sm font-semibold text-white">Filtrar</button>
        </form>
      </div>

      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="tabela min-w-[900px]">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Quem</th>
                <th>O quê</th>
                <th>Detalhe</th>
                <th>IP</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.id}>
                  <td className="text-sm whitespace-nowrap tabular">{fmt(l.quando)}</td>
                  <td className="font-semibold">{l.usuarioNome ?? <span className="font-normal text-muted">desconhecido</span>}</td>
                  <td>
                    <Chip tom={tom(l.acao, l.sucesso)}>{rotuloAcao[l.acao] ?? l.acao}</Chip>
                  </td>
                  <td className="max-w-[420px] text-sm">{l.descricao}</td>
                  <td className="text-xs text-muted">{l.ip ?? "—"}</td>
                </tr>
              ))}
              {linhas.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-muted">
                    Nada registrado {q ? "com essa busca " : ""}no período.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="border-t border-black/5 px-5 py-3 text-xs text-muted">Os registros não podem ser apagados pelo painel. Senhas, códigos e dados de cartão nunca são gravados aqui.</p>
      </Card>
    </>
  );
}
