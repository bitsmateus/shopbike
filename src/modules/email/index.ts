/*
 * Envio de e-mail por SMTP (nodemailer, JavaScript puro).
 * Configuração só por variáveis de ambiente (SMTP_*). Nunca loga o destinatário nem o conteúdo.
 */
import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { ambiente, emailLiberado } from "./regras";

let transporte: Transporter | null = null;

export function smtpConfigurado() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USUARIO && process.env.SMTP_SENHA);
}

function obterTransporte() {
  if (!transporte) {
    const porta = Number(process.env.SMTP_PORTA || 587);
    // 465 = TLS direto; 587 = começa aberto e sobe para TLS (STARTTLS), que aqui é obrigatório
    const seguro = process.env.SMTP_SEGURO ? process.env.SMTP_SEGURO === "true" : porta === 465;
    transporte = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: porta,
      secure: seguro,
      requireTLS: !seguro && process.env.SMTP_EXIGIR_TLS !== "false",
      auth: { user: process.env.SMTP_USUARIO, pass: process.env.SMTP_SENHA },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 20_000,
    });
  }
  return transporte;
}

export type Email = { para: string; assunto: string; texto: string; html: string };

export async function enviarEmail(e: Email) {
  if (!smtpConfigurado()) throw new Error("SMTP não configurado (SMTP_HOST, SMTP_USUARIO, SMTP_SENHA)");
  // fora da produção, só os endereços de EMAIL_PERMITIDOS (o destinatário não vai para o log)
  if (!emailLiberado(e.para, process.env)) {
    console.log(JSON.stringify({ nivel: "info", evento: "email.bloqueado", ambiente: ambiente(process.env), motivo: "fora de EMAIL_PERMITIDOS" }));
    return { id: null, bloqueado: true };
  }
  const endereco = process.env.SMTP_REMETENTE || process.env.SMTP_USUARIO!;
  const nome = process.env.SMTP_REMETENTE_NOME || "ShopBike";
  const r = await obterTransporte().sendMail({ from: { name: nome, address: endereco }, to: e.para, subject: e.assunto, text: e.texto, html: e.html });
  return { id: r.messageId as string | null, bloqueado: false };
}

/** Conecta e autentica no SMTP sem enviar nada (usado no teste de configuração). */
export async function testarSmtp() {
  await obterTransporte().verify();
}

/** Molde visual dos e-mails do painel: branco, preto e o vermelho da marca só no botão. */
export function moldeEmail({ titulo, paragrafos, botao, rodape, painel = true }: { titulo: string; paragrafos: string[]; botao?: { texto: string; url: string }; rodape?: string; painel?: boolean }) {
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f7f6f5;font-family:Arial,Helvetica,sans-serif;color:#1a1917">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:16px;padding:32px" cellspacing="0" cellpadding="0"><tr><td>
<p style="margin:0 0 24px;font-weight:bold;font-size:18px">Shop<span style="color:#e30618">Bike</span>${painel ? ' <span style="color:#8b8983;font-weight:normal;font-size:13px">· Painel</span>' : ""}</p>
<h1 style="margin:0 0 16px;font-size:22px">${esc(titulo)}</h1>
${paragrafos.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.5;color:#2b2a27">${esc(p)}</p>`).join("")}
${botao ? `<p style="margin:24px 0"><a href="${esc(botao.url)}" style="background:#e30618;color:#ffffff;text-decoration:none;padding:13px 22px;border-radius:999px;font-weight:bold;display:inline-block">${esc(botao.texto)}</a></p><p style="margin:0 0 14px;font-size:12px;color:#8b8983;word-break:break-all">Se o botão não abrir, copie este endereço: ${esc(botao.url)}</p>` : ""}
${rodape ? `<p style="margin:24px 0 0;font-size:12px;color:#8b8983">${esc(rodape)}</p>` : ""}
</td></tr></table></td></tr></table></body></html>`;
  const texto = [titulo, "", ...paragrafos, ...(botao ? ["", `${botao.texto}: ${botao.url}`] : []), ...(rodape ? ["", rodape] : [])].join("\n");
  return { html, texto };
}
