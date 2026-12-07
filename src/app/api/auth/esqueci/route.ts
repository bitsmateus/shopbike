import type { NextRequest } from "next/server";
import { z } from "zod";
import { enviarRedefinicao } from "@/modules/auth/emails";
import { pedirRedefinicao } from "@/modules/auth/sessao";
import { contextoDe, irPara, mesmaOrigem } from "@/modules/auth/http";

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
  if (pedido) void enviarRedefinicao(pedido);
  return irPara(req, "/admin/esqueci-senha?enviado=1");
}
