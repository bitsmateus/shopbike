import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { exigirUsuario } from "@/modules/auth";
import { SENHA_MINIMO } from "@/modules/auth/senha";
import { CampoSenha } from "@/ui/campo-senha";
import { LogoSistema } from "@/ui/brand";
import { Icon } from "@/ui/icons";

export const metadata: Metadata = { title: "Criar senha · Painel ShopBike", robots: { index: false } };

/** Troca obrigatória no primeiro acesso (senha inicial definida pelo administrador). */
export default async function TrocarSenhaPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const u = await exigirUsuario({ permitirTrocaPendente: true });
  if (!u.deveTrocarSenha) redirect("/admin/conta");
  const { erro } = await searchParams;
  return (
    <div className="painel-bg grid min-h-dvh place-items-center p-4">
      <div className="glass-strong rise w-full max-w-md rounded-[28px] p-7 md:p-9">
        <LogoSistema />
        <form action="/api/auth/senha" method="post" className="mt-8 space-y-3">
          <h1 className="text-2xl font-bold tracking-tight">Crie a sua senha</h1>
          <p className="text-sm text-muted">
            Olá, {u.nome}. Este é o primeiro acesso: troque a senha inicial por uma só sua, com pelo menos {SENHA_MINIMO} caracteres.
          </p>
          {erro && (
            <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger-50 p-3 text-sm font-medium text-danger">
              <Icon name="alert" className="mt-0.5 size-4 shrink-0" /> {erro}
            </p>
          )}
          <input type="hidden" name="origem" value="primeiro-acesso" />
          <input type="hidden" name="usuario" value={u.email} autoComplete="username" />
          <CampoSenha name="atual" required autoComplete="current-password" placeholder="Senha inicial" aria-label="Senha inicial" className="h-12 w-full rounded-xl bg-white px-4 campo" />
          <CampoSenha name="nova" required minLength={SENHA_MINIMO} autoComplete="new-password" placeholder="Senha nova" aria-label="Senha nova" className="h-12 w-full rounded-xl bg-white px-4 campo" />
          <CampoSenha name="confirmacao" required minLength={SENHA_MINIMO} autoComplete="new-password" placeholder="Repita a senha nova" aria-label="Repita a senha nova" className="h-12 w-full rounded-xl bg-white px-4 campo" />
          <button className="h-12 w-full rounded-full bg-ink font-semibold text-white">Salvar e entrar</button>
        </form>
        <form action="/api/auth/sair" method="post" className="mt-3 text-center">
          <button className="text-sm font-semibold text-muted hover:text-ink">Sair</button>
        </form>
      </div>
    </div>
  );
}
