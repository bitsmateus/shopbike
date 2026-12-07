import type { NextRequest } from "next/server";
import { enviarAvisoSenhaAlterada } from "@/modules/auth/emails";
import { redefinirSenha } from "@/modules/auth/sessao";
import { contextoDe, irPara, mesmaOrigem } from "@/modules/auth/http";

/** Senha pelo link do e-mail (esqueci a senha ou convite). Depois avisa por e-mail. */
export async function POST(req: NextRequest) {
  if (!mesmaOrigem(req)) return new Response("Origem não permitida", { status: 403 });
  const form = await req.formData();
  const token = String(form.get("token") ?? "").slice(0, 100);
  const texto = (k: string) => String(form.get(k) ?? "").slice(0, 300);
  const r = await redefinirSenha(token, texto("nova"), texto("confirmacao"), contextoDe(req));

  if (!r.ok) {
    if (r.expirado) return irPara(req, "/admin/esqueci-senha?erro=expirado");
    return irPara(req, `/admin/redefinir-senha?token=${encodeURIComponent(token)}&erro=${encodeURIComponent(r.erro)}`);
  }
  // no convite não manda o aviso: a pessoa acabou de criar a primeira senha
  if (!r.convite) void enviarAvisoSenhaAlterada(r);
  return irPara(req, r.convite ? "/admin/login?convite=1" : "/admin/login?redefinida=1");
}
