import type { NextRequest } from "next/server";
import { enviarEmail, moldeEmail } from "@/modules/email";
import { redefinirSenha } from "@/modules/auth/sessao";
import { irPara, mesmaOrigem, urlPublica } from "@/modules/auth/http";

/** Senha nova pelo link do e-mail. Depois avisa por e-mail que a senha mudou. */
export async function POST(req: NextRequest) {
  if (!mesmaOrigem(req)) return new Response("Origem não permitida", { status: 403 });
  const form = await req.formData();
  const token = String(form.get("token") ?? "").slice(0, 100);
  const texto = (k: string) => String(form.get(k) ?? "").slice(0, 300);
  const r = await redefinirSenha(token, texto("nova"), texto("confirmacao"));

  if (!r.ok) {
    if (r.expirado) return irPara(req, "/admin/esqueci-senha?erro=expirado");
    return irPara(req, `/admin/redefinir-senha?token=${encodeURIComponent(token)}&erro=${encodeURIComponent(r.erro)}`);
  }

  const { html, texto: txt } = moldeEmail({
    titulo: "Sua senha foi alterada",
    paragrafos: [`Olá, ${r.nome}.`, "A senha do seu acesso ao painel da ShopBike acabou de ser trocada pelo link de redefinição. Todos os aparelhos conectados foram desconectados."],
    botao: { texto: "Entrar no painel", url: urlPublica("/admin/login") },
    rodape: "Se não foi você, avise o administrador da loja imediatamente.",
  });
  void enviarEmail({ para: r.email, assunto: "ShopBike · Sua senha foi alterada", html, texto: txt }).catch((e) =>
    console.log(JSON.stringify({ nivel: "erro", evento: "email.falhou", tipo: "senha_alterada", motivo: e instanceof Error ? e.message : String(e) })),
  );
  return irPara(req, "/admin/login?redefinida=1");
}
