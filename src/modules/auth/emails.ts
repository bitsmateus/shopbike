/*
 * E-mails de acesso ao painel: convite, redefinição de senha e aviso de senha alterada.
 * O envio é feito depois da resposta (não atrasa a tela e não revela se o e-mail existe).
 */
import "server-only";
import { enviarEmail, moldeEmail } from "@/modules/email";
import { urlPublica } from "./http";

const logEnvio = (tipo: string, p: Promise<{ bloqueado: boolean }>) =>
  p
    // bloqueado fora da produção: o próprio enviarEmail já registrou "email.bloqueado"
    .then((r) => !r.bloqueado && console.log(JSON.stringify({ nivel: "info", evento: "email.enviado", tipo })))
    .catch((e) => console.log(JSON.stringify({ nivel: "erro", evento: "email.falhou", tipo, motivo: e instanceof Error ? e.message : String(e) })));

export function enviarConvite(p: { email: string; nome: string; token: string; convidadoPor: string }) {
  const { html, texto } = moldeEmail({
    titulo: "Você foi convidado para o painel da ShopBike",
    paragrafos: [
      `Olá, ${p.nome}.`,
      `${p.convidadoPor} criou o seu acesso ao painel da loja. Clique no botão para criar a sua senha.`,
      "Depois, no primeiro login, o painel pede para configurar o Google Authenticator no celular. O convite vale por 7 dias.",
    ],
    botao: { texto: "Criar minha senha", url: urlPublica(`/admin/redefinir-senha?token=${p.token}`) },
    rodape: "Se você não esperava este convite, ignore este e-mail.",
  });
  return logEnvio("convite", enviarEmail({ para: p.email, assunto: "ShopBike · Seu acesso ao painel", html, texto }));
}

export function enviarRedefinicao(p: { email: string; nome: string; token: string; peloAdministrador?: string }) {
  const { html, texto } = moldeEmail({
    titulo: "Redefinir a sua senha",
    paragrafos: [
      `Olá, ${p.nome}.`,
      p.peloAdministrador
        ? `${p.peloAdministrador} pediu um link para você criar uma senha nova no painel da ShopBike.`
        : "Recebemos um pedido para criar uma senha nova para o seu acesso ao painel da ShopBike.",
      "O link vale por 30 minutos e só pode ser usado uma vez.",
    ],
    botao: { texto: "Criar senha nova", url: urlPublica(`/admin/redefinir-senha?token=${p.token}`) },
    rodape: "Se não foi você, ignore este e-mail: a sua senha continua a mesma.",
  });
  return logEnvio("redefinicao", enviarEmail({ para: p.email, assunto: "ShopBike · Redefinir senha do painel", html, texto }));
}

export function enviarAvisoSenhaAlterada(p: { email: string; nome: string }) {
  const { html, texto } = moldeEmail({
    titulo: "Sua senha foi alterada",
    paragrafos: [`Olá, ${p.nome}.`, "A senha do seu acesso ao painel da ShopBike acabou de ser criada ou trocada pelo link enviado por e-mail. Todos os aparelhos conectados foram desconectados."],
    botao: { texto: "Entrar no painel", url: urlPublica("/admin/login") },
    rodape: "Se não foi você, avise o administrador da loja imediatamente.",
  });
  return logEnvio("senha_alterada", enviarEmail({ para: p.email, assunto: "ShopBike · Sua senha foi alterada", html, texto }));
}
