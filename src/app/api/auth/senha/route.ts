import type { NextRequest } from "next/server";
import { usuarioAtual } from "@/modules/auth";
import { trocarSenha } from "@/modules/auth/sessao";
import { contextoDe, irPara, mesmaOrigem } from "@/modules/auth/http";

/** Troca de senha. `origem` diz para qual tela voltar: a obrigatória do primeiro acesso ou Minha conta. */
export async function POST(req: NextRequest) {
  if (!mesmaOrigem(req)) return new Response("Origem não permitida", { status: 403 });
  const u = await usuarioAtual();
  if (!u) return irPara(req, "/admin/login");
  const form = await req.formData();
  const tela = form.get("origem") === "conta" ? "/admin/conta" : "/admin/trocar-senha";
  const texto = (k: string) => String(form.get(k) ?? "").slice(0, 300);
  const r = await trocarSenha(u, texto("atual"), texto("nova"), texto("confirmacao"), contextoDe(req));
  if (!r.ok) return irPara(req, `${tela}?erro=${encodeURIComponent(r.erro)}`);
  return irPara(req, tela === "/admin/conta" ? "/admin/conta?senha=ok" : "/admin?bemvindo=1");
}
