import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SENHA_MINIMO } from "@/modules/auth/senha";
import { redefinicaoValida } from "@/modules/auth/sessao";
import { CampoSenha } from "@/ui/campo-senha";
import { botaoAcesso, campoAcesso, TelaAcesso } from "@/ui/painel/tela-acesso";

export const metadata: Metadata = { title: "Senha nova · Painel ShopBike", robots: { index: false }, referrer: "same-origin" }; // o token do link não vaza para outros sites ("no-referrer" faria o formulário chegar com Origin: null e ser recusado)

/** Aberta pelo link do e-mail. O token vai no formulário e é conferido de novo ao salvar. */
export default async function RedefinirSenhaPage({ searchParams }: { searchParams: Promise<{ token?: string; erro?: string }> }) {
  const { token, erro } = await searchParams;
  const r = await redefinicaoValida(token);
  if (!r) redirect("/admin/esqueci-senha?erro=expirado");
  return (
    <TelaAcesso
      titulo={r.convite ? "Crie a sua senha de acesso" : "Crie uma senha nova"}
      sub={r.convite ? <>Bem-vindo, {r.nome}. Crie a senha do seu acesso ao painel da ShopBike, com pelo menos {SENHA_MINIMO} caracteres.</> : <>Olá, {r.nome}. Use pelo menos {SENHA_MINIMO} caracteres. Ao salvar, todos os aparelhos conectados saem do painel.</>}
      erro={erro}
    >
      <form action="/api/auth/redefinir" method="post" className="space-y-3">
        <input type="hidden" name="token" value={token} />
        <CampoSenha name="nova" required minLength={SENHA_MINIMO} autoFocus autoComplete="new-password" placeholder="Senha nova" aria-label="Senha nova" className={campoAcesso} />
        <CampoSenha name="confirmacao" required minLength={SENHA_MINIMO} autoComplete="new-password" placeholder="Repita a senha nova" aria-label="Repita a senha nova" className={campoAcesso} />
        <button className={botaoAcesso}>{r.convite ? "Criar senha" : "Salvar senha nova"}</button>
      </form>
    </TelaAcesso>
  );
}
