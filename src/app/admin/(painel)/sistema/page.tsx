import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { banco, schema } from "@/db";
import { cn } from "@/lib/format";
import { chaveConfigurada } from "@/modules/auth/cripto";
import { smtpConfigurado } from "@/modules/email";
import { conferirConfiguracao } from "@/modules/sistema/configuracao";
import { backupConfigurado, lerUltimoBackup, listarBackups, situacaoDaCopia, situacaoDoBackup } from "@/modules/sistema/backup";
import { Icon } from "@/ui/icons";
import { Cabecalho, Card, Chip } from "@/ui/painel/ui";
import { BotaoResolvido } from "./resolver";

export const metadata: Metadata = { title: "Sistema" };

const fmt = (d: Date | string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const mb = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
const dataDoBackup = (t: string) => `${t.slice(6, 8)}/${t.slice(4, 6)} ${t.slice(9, 11)}:${t.slice(11, 13)}`;

const textoBackup = {
  ok: { tom: "ok" as const, texto: "Em dia" },
  atrasado: { tom: "red" as const, texto: "Atrasado" },
  nao_conferido: { tom: "red" as const, texto: "Não passou na conferência" },
  sem_backup: { tom: "warn" as const, texto: "Nenhum backup ainda" },
};

export default async function SistemaPage({ searchParams }: { searchParams: Promise<{ todos?: string }> }) {
  const { todos } = await searchParams;
  const b = banco();
  let bancoOk = false;
  let migracoes = 0;
  let erros: (typeof schema.erroSistema.$inferSelect)[] = [];
  if (b) {
    try {
      [{ migracoes }] = await b.sql<{ migracoes: number }[]>`select count(*)::int as migracoes from drizzle.__drizzle_migrations`;
      bancoOk = true;
      erros = await b.db
        .select()
        .from(schema.erroSistema)
        .where(todos ? undefined : eq(schema.erroSistema.resolvido, false))
        .orderBy(desc(schema.erroSistema.ultimaVez))
        .limit(100);
    } catch {
      bancoOk = false;
    }
  }
  const [ultimo, backups] = await Promise.all([lerUltimoBackup(), listarBackups()]);
  const sit = situacaoDoBackup(ultimo);
  const config = conferirConfiguracao(process.env);
  const abertos = erros.filter((e) => !e.resolvido).length;

  return (
    <>
      <Cabecalho
        titulo="Sistema"
        kpis={[
          { icon: "shield", rotulo: "Banco", valor: bancoOk ? "No ar" : "Fora" },
          { icon: "box", rotulo: "Último backup", valor: ultimo ? fmt(ultimo.quando) : "—" },
          { icon: "alert", rotulo: "Erros em aberto", valor: `${abertos}` },
        ]}
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_1.4fr]">
        <div className="space-y-4">
          <Card titulo="Saúde">
            <ul className="space-y-2 text-sm">
              {[
                ["Banco de dados", bancoOk, bancoOk ? `${migracoes} migrações aplicadas` : "sem conexão"],
                ["Chave do autenticador", chaveConfigurada(), chaveConfigurada() ? "configurada" : "TOTP_CHAVE ausente"],
                ["E-mail (SMTP)", smtpConfigurado(), smtpConfigurado() ? "configurado" : "esqueci a senha não envia"],
                ["Backup", sit.estado === "ok", backupConfigurado() ? textoBackup[sit.estado].texto : "serviço de backup não ligado"],
              ].map(([nome, ok, texto]) => (
                <li key={nome as string} className="tile flex items-center gap-3 p-3">
                  <span className={cn("size-2.5 shrink-0 rounded-full", ok ? "bg-ok" : "bg-danger")} />
                  <span className="flex-1 font-medium">{nome}</span>
                  <span className="text-muted">{texto}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted">
              Versão {process.env.APP_VERSAO || "dev"} · ambiente {process.env.APP_AMBIENTE || "local"} · o monitor externo lê <code>/api/saude</code>.
            </p>
          </Card>

          <Card titulo="Configuração do servidor" ferramentas={<Chip tom={config.some((c) => c.nivel === "erro") ? "red" : config.length ? "warn" : "ok"}>{config.length ? `${config.length} ${config.length === 1 ? "ponto" : "pontos"}` : "Em ordem"}</Chip>}>
            {config.length === 0 ? (
              <p className="text-sm text-muted">Nada a corrigir nas variáveis deste ambiente.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {config.map((c) => (
                  <li key={c.texto} className="tile flex items-start gap-3 p-3">
                    <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", c.nivel === "erro" ? "bg-danger" : "bg-warn")} />
                    <span>{c.texto}</span>
                  </li>
                ))}
              </ul>
            )}
            {(process.env.APP_AMBIENTE || "local") !== "producao" && (
              <p className="mt-3 text-xs text-muted">Fora da produção, e-mail só sai para os endereços de EMAIL_PERMITIDOS.</p>
            )}
          </Card>

          <Card titulo="Backup" ferramentas={backupConfigurado() && <Chip tom={textoBackup[sit.estado].tom}>{textoBackup[sit.estado].texto}</Chip>}>
            {!backupConfigurado() ? (
              <p className="text-sm text-muted">O serviço de backup não está ligado neste ambiente.</p>
            ) : ultimo ? (
              <>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  {[
                    ["Último", `${fmt(ultimo.quando)} (há ${sit.horas ?? 0} h)`],
                    ["Conferido", ultimo.conferido ? `sim: ${ultimo.tabelas} tabelas, ${ultimo.linhas} linhas restauradas` : `não: ${ultimo.erro ?? "falhou"}`],
                    ["Banco", mb(ultimo.tamanhoBanco)],
                    ["Arquivos da vitrine", mb(ultimo.tamanhoDados)],
                    [
                      "Cópia fora do servidor (R2)",
                      { ok: `enviada e conferida (guarda ${ultimo.fora?.diasGuardados ?? 30} dias)`, falhou: `falhou: ${ultimo.fora?.erro ?? "erro"}`, desligada: "desligada: o backup fica só neste servidor", "": "—" }[situacaoDaCopia(ultimo) ?? ""],
                    ],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-xs text-muted">{k}</dt>
                      <dd className="font-medium">{v}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-4 mb-2 text-sm font-semibold">Guardados ({backups.length})</p>
                <ul className="max-h-56 space-y-1 overflow-y-auto text-sm">
                  {backups.map((x) => (
                    <li key={x.backup} className="flex justify-between rounded-lg px-2 py-1.5 hover:bg-white/70">
                      <span className="tabular">{dataDoBackup(x.backup)}</span>
                      <span className="text-muted tabular">
                        {mb(x.tamanhoBanco)} + {mb(x.tamanhoDados)}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-sm text-muted">Ainda não houve backup. O primeiro sai assim que o serviço sobe.</p>
            )}
            <p className="mt-3 text-xs text-muted">Diário, guardado por {process.env.BACKUP_DIAS || 14} dias. Cada cópia é restaurada num banco temporário para conferir. Restaurar: ver docs/OPERACAO.md.</p>
          </Card>
        </div>

        <Card
          titulo="Erros do sistema"
          ferramentas={
            <a href={todos ? "/admin/sistema" : "/admin/sistema?todos=1"} className="text-sm font-semibold text-muted hover:text-ink">
              {todos ? "Só em aberto" : "Ver resolvidos também"}
            </a>
          }
        >
          {erros.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted">
              <Icon name="check" className="mx-auto mb-2 size-8 text-ok" />
              Nenhum erro {todos ? "registrado" : "em aberto"}.
            </div>
          ) : (
            <ul className="space-y-2">
              {erros.map((e) => (
                <li key={e.id} className={cn("tile p-3", e.resolvido && "opacity-60")} data-erro>
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip tom={e.resolvido ? "apagado" : "red"}>{e.ocorrencias}×</Chip>
                    <code className="text-xs font-semibold">{e.rota}</code>
                    <span className="text-xs text-muted">
                      {e.tipo} · última {fmt(e.ultimaVez)} · primeira {fmt(e.primeiraVez)}
                    </span>
                    <span className="flex-1" />
                    {!e.resolvido && <BotaoResolvido id={e.id} />}
                  </div>
                  <p className="mt-2 text-sm font-medium">{e.mensagem}</p>
                  {e.pilha && (
                    <details className="mt-1">
                      <summary className="cursor-pointer text-xs font-semibold text-muted">Detalhe técnico</summary>
                      <pre className="mt-2 max-h-56 overflow-auto rounded-xl bg-white p-3 text-[11px] leading-relaxed whitespace-pre-wrap ring-1 ring-black/5">{e.pilha}</pre>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-muted">O mesmo erro no mesmo lugar vira uma linha, com o número de vezes. E-mails, números longos e tokens são apagados antes de gravar.</p>
        </Card>
      </div>
    </>
  );
}
