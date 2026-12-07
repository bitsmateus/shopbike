import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { destinoSeguro } from "@/modules/auth/http";
import { COOKIE_DESAFIO, prepararAutenticador } from "@/modules/auth/sessao";
import { botaoAcesso, TelaAcesso } from "@/ui/painel/tela-acesso";

export const metadata: Metadata = { title: "Configurar autenticador · Painel ShopBike", robots: { index: false } };

type Props = { searchParams: Promise<{ erro?: string; proximo?: string }> };

/** Primeiro acesso: liga o app autenticador (obrigatório para todo usuário do painel). */
export default async function ConfigurarAutenticadorPage({ searchParams }: Props) {
  const { erro, proximo } = await searchParams;
  const p = await prepararAutenticador((await cookies()).get(COOKIE_DESAFIO)?.value);
  if (!p) redirect("/admin/login?erro=verificacao");
  const chaveLegivel = p.segredo.match(/.{1,4}/g)!.join(" ");

  return (
    <TelaAcesso titulo="Proteja o seu acesso" largura="max-w-lg" erro={erro} sub={<>Olá, {p.nome}. O painel pede um código do celular a cada entrada. Leva um minuto para configurar.</>}>
      <ol className="space-y-4 text-sm">
        <li>
          <p className="font-semibold">1. Instale o Google Authenticator no celular</p>
          <p className="text-muted">Na App Store ou no Google Play. Microsoft Authenticator e Authy também servem.</p>
        </li>
        <li>
          <p className="font-semibold">2. No app, toque em “+” e leia este QR Code</p>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <div className="size-44 shrink-0 rounded-2xl bg-white p-2 ring-1 ring-black/10 [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: p.qrSvg }} aria-label="QR Code para o app autenticador" role="img" />
            <div className="min-w-0 flex-1 text-muted">
              Não consegue ler? Escolha “Inserir chave de configuração” e digite:
              <code className="mt-2 block rounded-xl bg-white px-3 py-2 font-mono text-sm font-bold break-all text-ink ring-1 ring-black/10" data-chave>
                {chaveLegivel}
              </code>
              <span className="mt-1 block text-xs">Tipo: baseada em tempo.</span>
            </div>
          </div>
        </li>
        <li>
          <p className="font-semibold">3. Digite o código de 6 dígitos que apareceu no app</p>
          <form action="/api/auth/verificar" method="post" className="mt-3 space-y-3">
            <input type="hidden" name="modo" value="ativar" />
            <input type="hidden" name="proximo" value={destinoSeguro(proximo)} />
            <input
              name="codigo"
              required
              autoComplete="one-time-code"
              inputMode="numeric"
              maxLength={7}
              placeholder="000 000"
              aria-label="Código do app"
              className="h-16 w-full rounded-xl bg-white px-4 text-center text-3xl font-bold tracking-[0.3em] campo tabular"
            />
            <label className="flex items-center gap-2.5">
              <input type="checkbox" name="lembrar" className="size-4 accent-[var(--color-ink)]" />
              Lembrar este computador por 30 dias
            </label>
            <button className={botaoAcesso}>Ativar e entrar</button>
          </form>
        </li>
      </ol>
    </TelaAcesso>
  );
}
