import type { Metadata } from "next";
import { connection } from "next/server";
import { exigirUsuario } from "@/modules/auth";
import { moldeEmail, smtpConfigurado } from "@/modules/email";
import { EVENTOS, exemploDoEvento, INFO_EVENTO } from "@/modules/notificacoes";
import { logEnvios, obterConfigNotificacoes, resumoEnvios } from "@/modules/notificacoes/repositorio";
import { Cabecalho } from "@/ui/painel/ui";
import { PainelNotificacoes } from "./painel";

export const metadata: Metadata = { title: "Notificações" };

/*
 * Notificações (Passo 24): avisos ao cliente por e-mail, ligados e desligados aqui, com a prévia do e-mail
 * e o log de envios lidos do banco. O WhatsApp da NX entra quando os templates forem aprovados na Meta.
 */
export default async function NotificacoesPage() {
  await connection();
  await exigirUsuario();
  const [cfg, log, resumo] = await Promise.all([obterConfigNotificacoes(), logEnvios(100), resumoEnvios()]);
  const loja = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  const eventos = EVENTOS.map((e) => {
    const ex = exemploDoEvento(e, loja);
    const { html } = moldeEmail({ titulo: ex.titulo, paragrafos: ex.paragrafos, botao: ex.botao, rodape: ex.rodape, painel: false });
    return { evento: e, ...INFO_EVENTO[e], ligado: cfg.email[e], assunto: ex.assunto, html };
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
      <PainelNotificacoes eventos={eventos} log={log} smtp={smtpConfigurado()} bloqueadosMes={resumo.bloqueados} />
    </>
  );
}
