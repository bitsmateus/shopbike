import type { NextRequest } from "next/server";
import { z } from "zod";
import { entrar } from "@/modules/auth/sessao";
import { destinoSeguro, gravarCookie, ipDe, irPara, mesmaOrigem } from "@/modules/auth/http";

const Formulario = z.object({ email: z.string().trim().min(3).max(200), senha: z.string().min(1).max(200) });

export async function POST(req: NextRequest) {
  if (!mesmaOrigem(req)) return new Response("Origem não permitida", { status: 403 });
  const form = await req.formData();
  const proximo = destinoSeguro(form.get("proximo"));
  const volta = (erro: string, extra = "") => irPara(req, `/admin/login?erro=${erro}${extra}&proximo=${encodeURIComponent(proximo)}`);

  const dados = Formulario.safeParse({ email: form.get("email"), senha: form.get("senha") });
  if (!dados.success) return volta("credenciais");

  let r;
  try {
    r = await entrar(dados.data.email, dados.data.senha, { ip: ipDe(req), navegador: req.headers.get("user-agent") ?? undefined });
  } catch (e) {
    console.log(JSON.stringify({ nivel: "erro", evento: "auth.login_erro", motivo: e instanceof Error ? e.message : String(e) }));
    return volta("indisponivel");
  }
  if (!r.ok) return volta(r.motivo, r.minutos ? `&minutos=${r.minutos}` : "");

  const res = irPara(req, r.deveTrocarSenha ? "/admin/trocar-senha" : proximo);
  gravarCookie(res, req, r.token, r.expiraEm);
  return res;
}
