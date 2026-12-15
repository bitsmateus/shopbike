import type { Metadata } from "next";
import { connection } from "next/server";
import { exigirUsuario } from "@/modules/auth";
import { moldeEmail, smtpConfigurado } from "@/modules/email";
import { EVENTOS, exemploDoEvento, INFO_EVENTO } from "@/modules/notificacoes";
import { logEnvios, obterConfigNotificacoes, resumoEnvios } from "@/modules/notificacoes/repositorio";
import { historicoAlertas, obterConfigAlertas } from "@/modules/alertas/repositorio";
import { Cabecalho } from "@/ui/painel/ui";
import { AlertasInternos } from "./alertas";
import { PainelNotificacoes } from "./painel";

export const metadata: Metadata = { title: "Notificações" };

/** Exemplo do campo com os marcadores no lugar dos dados fictícios da prévia. */
const marcadores = (t: string) => t.replace(/100123/g, "{numero}").replace(/\bAna\b/g, "{nome}");

/*
 * Notificações (Passo 24): avisos ao cliente por e-mail, ligados e desligados aqui, com a prévia do e-mail
 * e o log de envios lidos do banco. O WhatsApp da NX entra quando os templates forem aprovados na Meta.
 * Aba "Alertas internos": e-mail para a equipe por tipo de alerta, limite do estoque baixo e os últimos alertas.
 */
export default async function NotificacoesPage({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  await connection();
  await exigirUsuario();
  const [cfg, log, resumo, cfgAlertas, historico, { aba }] = await Promise.all([obterConfigNotificacoes(), logEnvios(100), resumoEnvios(), obterConfigAlertas(), historicoAlertas(100), searchParams]);
  const loja = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  const eventos = EVENTOS.map((e) => {
    const ex = exemploDoEvento(e, loja, cfg.textos[e]);
    const padrao = exemploDoEvento(e, loja);
    const { html } = moldeEmail({ titulo: ex.titulo, paragrafos: ex.paragrafos, botao: ex.botao, rodape: ex.rodape, painel: false });
    return {
      evento: e,
      ...INFO_EVENTO[e],
      ligado: cfg.email[e],
      assunto: ex.assunto,
      html,
      textos: cfg.textos[e] ?? {},
      padrao: { assunto: marcadores(padrao.assunto), titulo: marcadores(padrao.titulo), botao: padrao.botao?.texto ?? "" },
    };
  });
  return (
    <>
      <Cabecalho
        titulo="Notificações"
        kpis={[
          { icon: "mail", rotulo: "E-mails enviados (mês)", valor: resumo.enviados.toLocaleString("pt-BR") },
          { icon: "alert", rotulo: "Falharam (mês)", valor: resumo.falhas.toLocaleString("pt-BR") },
          { icon: "whatsapp", rotulo: "WhatsApp", valor: "Aguardando templates" },
        ]}
      />
      <PainelNotificacoes
        eventos={eventos}
        log={log}
        smtp={smtpConfigurado()}
        bloqueadosMes={resumo.bloqueados}
        abaInicial={aba === "alertas" ? "Alertas internos" : aba === "log" ? "Log de envios" : "Para o cliente"}
        alertas={<AlertasInternos email={cfgAlertas.email} estoqueLimite={cfgAlertas.estoqueLimite} historico={historico} smtp={smtpConfigurado()} />}
      />
    </>
  );
}
