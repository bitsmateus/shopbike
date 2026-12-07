import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { destinoSeguro } from "@/modules/auth/http";
import { COOKIE_DESAFIO, desafioValido } from "@/modules/auth/sessao";
import { botaoAcesso, TelaAcesso } from "@/ui/painel/tela-acesso";

export const metadata: Metadata = { title: "Verificação · Painel ShopBike", robots: { index: false } };

type Props = { searchParams: Promise<{ erro?: string; proximo?: string }> };

/** 2ª etapa do login: código de 6 dígitos do app autenticador (ou um código de recuperação). */
export default async function VerificacaoPage({ searchParams }: Props) {
  const { erro, proximo } = await searchParams;
  const d = await desafioValido((await cookies()).get(COOKIE_DESAFIO)?.value);
  if (!d) redirect("/admin/login?erro=verificacao");
  if (!d.totpAtivo) redirect(`/admin/configurar-autenticador?proximo=${encodeURIComponent(destinoSeguro(proximo))}`);

  return (
    <TelaAcesso titulo="Verificação em duas etapas" sub={<>Abra o Google Authenticator no celular e digite o código de 6 dígitos da <strong className="text-ink">ShopBike</strong>.</>} erro={erro}>
      <form action="/api/auth/verificar" method="post" className="space-y-4">
        <input type="hidden" name="proximo" value={destinoSeguro(proximo)} />
        <label className="block">
          <span className="sr-only">Código</span>
          <input
            name="codigo"
            required
            autoFocus
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={9}
            placeholder="000 000"
            className="h-16 w-full rounded-xl bg-white px-4 text-center text-3xl font-bold tracking-[0.3em] campo tabular"
          />
        </label>
        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" name="lembrar" className="size-4 accent-[var(--color-ink)]" />
          Lembrar este computador por 30 dias
        </label>
        <button className={botaoAcesso}>Entrar</button>
      </form>
      <details className="text-sm text-muted">
        <summary className="cursor-pointer font-semibold hover:text-ink">Perdi o celular</summary>
        <p className="mt-2">
          Digite no campo acima um dos <strong className="text-ink">códigos de recuperação</strong> (formato XXXX-XXXX) que você guardou ao configurar. Cada código funciona uma vez. Sem eles, peça ao administrador para
          redefinir o seu autenticador.
        </p>
      </details>
    </TelaAcesso>
  );
}
