import type { NextRequest } from "next/server";
import { z } from "zod";
import { enviarEmail, moldeEmail } from "@/modules/email";
import { pedirRedefinicao } from "@/modules/auth/sessao";
import { contextoDe, irPara, mesmaOrigem, urlPublica } from "@/modules/auth/http";

/**
 * "Esqueci a senha". A resposta é sempre a mesma, com ou sem conta, para não revelar
 * quais e-mails têm acesso. O envio acontece depois da resposta (o tempo também não revela).
 */
export async function POST(req: NextRequest) {
  if (!mesmaOrigem(req)) return new Response("Origem não permitida", { status: 403 });
  const email = z.string().trim().email().max(200).safeParse((await req.formData()).get("email"));
  if (!email.success) return irPara(req, "/admin/esqueci-senha?erro=email");

  const pedido = await pedirRedefinicao(email.data, contextoDe(req)).catch((e) => {
    console.log(JSON.stringify({ nivel: "erro", evento: "auth.redefinicao_erro", motivo: e instanceof Error ? e.message : String(e) }));
    return null;
  });

  if (pedido) {
    const link = urlPublica(`/admin/redefinir-senha?token=${pedido.token}`);
    const { html, texto } = moldeEmail({
      titulo: "Redefinir a sua senha",
      paragrafos: [`Olá, ${pedido.nome}.`, "Recebemos um pedido para criar uma senha nova para o seu acesso ao painel da ShopBike.", "O link vale por 30 minutos e só pode ser usado uma vez."],
      botao: { texto: "Criar senha nova", url: link },
      rodape: "Se não foi você, ignore este e-mail: a sua senha continua a mesma.",
    });
    void enviarEmail({ para: pedido.email, assunto: "ShopBike · Redefinir senha do painel", html, texto })
      .then(() => console.log(JSON.stringify({ nivel: "info", evento: "email.enviado", tipo: "redefinicao" })))
      .catch((e) => console.log(JSON.stringify({ nivel: "erro", evento: "email.falhou", tipo: "redefinicao", motivo: e instanceof Error ? e.message : String(e) })));
  }
  return irPara(req, "/admin/esqueci-senha?enviado=1");
}
