import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { usuarioAtual } from "@/modules/auth";
import { destinoSeguro } from "@/modules/auth/http";
import { LogoSistema } from "@/ui/brand";
import { Icon } from "@/ui/icons";

export const metadata: Metadata = { title: "Entrar · Painel ShopBike", robots: { index: false } };

const mensagens: Record<string, string> = {
  credenciais: "E-mail ou senha incorretos.",
  inativo: "Este acesso está desativado. Fale com o administrador.",
  indisponivel: "Não foi possível entrar agora (banco indisponível). Tente de novo em instantes.",
};

type Props = { searchParams: Promise<{ erro?: string; minutos?: string; proximo?: string; saiu?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const { erro, minutos, proximo, saiu } = await searchParams;
  const destino = destinoSeguro(proximo);
  if (await usuarioAtual()) redirect(destino);

  const texto = erro === "bloqueado" ? `Muitas tentativas erradas. Acesso bloqueado por ${Number(minutos) || 15} minutos.` : erro ? mensagens[erro] ?? mensagens.credenciais : null;

  return (
    <div className="painel-bg grid min-h-dvh place-items-center p-4">
      <div className="glass-strong rise w-full max-w-md rounded-[28px] p-7 md:p-9">
        <LogoSistema />
        <form action="/api/auth/entrar" method="post" className="mt-8 space-y-3">
          <h1 className="text-2xl font-bold tracking-tight">Entrar no painel</h1>
          <p className="text-sm text-muted">Use o seu acesso da equipe ShopBike.</p>
          {texto && (
            <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger-50 p-3 text-sm font-medium text-danger">
              <Icon name="alert" className="mt-0.5 size-4 shrink-0" /> {texto}
            </p>
          )}
          {saiu && !texto && <p className="rounded-xl bg-ok-50 p-3 text-sm font-medium text-ok">Você saiu do painel.</p>}
          <input type="hidden" name="proximo" value={destino} />
          <label className="block">
            <span className="sr-only">E-mail</span>
            <input name="email" type="email" required autoComplete="username" placeholder="E-mail" autoFocus className="h-12 w-full rounded-xl bg-white px-4 campo" />
          </label>
          <label className="block">
            <span className="sr-only">Senha</span>
            <input name="senha" type="password" required autoComplete="current-password" placeholder="Senha" className="h-12 w-full rounded-xl bg-white px-4 campo" />
          </label>
          <button className="h-12 w-full rounded-full bg-ink font-semibold text-white">Entrar</button>
          <p className="pt-1 text-center text-xs text-muted">Esqueceu a senha? Peça ao administrador para redefinir.</p>
        </form>
      </div>
    </div>
  );
}
