import type { NextRequest } from "next/server";
import { ativarAutenticador, COOKIE_DESAFIO, COOKIE_DISPOSITIVO, verificarCodigo } from "@/modules/auth/sessao";
import { apagarCookie, contextoDe, destinoSeguro, gravarCookie, irPara, mesmaOrigem } from "@/modules/auth/http";

/**
 * 2ª etapa. `modo=ativar` no primeiro acesso (confere o primeiro código e liga o autenticador);
 * sem modo, confere o código do app ou um código de recuperação.
 */
export async function POST(req: NextRequest) {
  if (!mesmaOrigem(req)) return new Response("Origem não permitida", { status: 403 });
  const form = await req.formData();
  const proximo = destinoSeguro(form.get("proximo"));
  const ativar = form.get("modo") === "ativar";
  const codigo = String(form.get("codigo") ?? "").slice(0, 20);
  const lembrar = form.get("lembrar") === "on";
  const desafio = req.cookies.get(COOKIE_DESAFIO)?.value;

  const r = ativar ? await ativarAutenticador(desafio, codigo, lembrar, contextoDe(req)) : await verificarCodigo(desafio, codigo, lembrar, contextoDe(req));

  if (!r.ok) {
    if (r.recomecar) {
      const res = irPara(req, `/admin/login?erro=verificacao&proximo=${encodeURIComponent(proximo)}`);
      apagarCookie(res, req, COOKIE_DESAFIO);
      return res;
    }
    return irPara(req, `${ativar ? "/admin/configurar-autenticador" : "/admin/verificacao"}?erro=${encodeURIComponent(r.erro)}&proximo=${encodeURIComponent(proximo)}`);
  }

  // primeiro acesso: mostra os códigos de recuperação antes de seguir
  const destino = ativar
    ? `/admin/codigos-recuperacao?primeira=1&proximo=${encodeURIComponent(proximo)}`
    : r.deveTrocarSenha
      ? "/admin/trocar-senha"
      : r.codigosRestantes !== undefined
        ? `/admin/conta?codigos_restantes=${r.codigosRestantes}`
        : proximo;
  const res = irPara(req, destino);
  gravarCookie(res, req, r.sessao);
  if (r.dispositivo) gravarCookie(res, req, r.dispositivo, COOKIE_DISPOSITIVO);
  apagarCookie(res, req, COOKIE_DESAFIO);
  return res;
}
