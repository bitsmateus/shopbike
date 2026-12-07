import type { NextRequest } from "next/server";
import { z } from "zod";
import { COOKIE_DESAFIO, COOKIE_DISPOSITIVO, entrar } from "@/modules/auth/sessao";
import { contextoDe, destinoSeguro, gravarCookie, irPara, mesmaOrigem } from "@/modules/auth/http";

const Formulario = z.object({ email: z.string().trim().min(3).max(200), senha: z.string().min(1).max(200) });

/** 1ª etapa: senha. Depois vai para o código do autenticador (ou direto, se o computador é lembrado). */
export async function POST(req: NextRequest) {
  if (!mesmaOrigem(req)) return new Response("Origem não permitida", { status: 403 });
  const form = await req.formData();
  const proximo = destinoSeguro(form.get("proximo"));
  const volta = (erro: string, extra = "") => irPara(req, `/admin/login?erro=${erro}${extra}&proximo=${encodeURIComponent(proximo)}`);

  const dados = Formulario.safeParse({ email: form.get("email"), senha: form.get("senha") });
  if (!dados.success) return volta("credenciais");

  let r;
  try {
    r = await entrar(dados.data.email, dados.data.senha, contextoDe(req), req.cookies.get(COOKIE_DISPOSITIVO)?.value);
  } catch (e) {
    console.log(JSON.stringify({ nivel: "erro", evento: "auth.login_erro", motivo: e instanceof Error ? e.message : String(e) }));
    return volta("indisponivel");
  }
  if (!r.ok) return volta(r.motivo, r.minutos ? `&minutos=${r.minutos}` : "");

  if (r.etapa === "sessao") {
    const res = irPara(req, r.deveTrocarSenha ? "/admin/trocar-senha" : proximo);
    gravarCookie(res, req, r.sessao);
    return res;
  }
  const res = irPara(req, `${r.etapa === "verificar" ? "/admin/verificacao" : "/admin/configurar-autenticador"}?proximo=${encodeURIComponent(proximo)}`);
  gravarCookie(res, req, r.desafio, COOKIE_DESAFIO);
  return res;
}
