import type { Metadata } from "next";
import Link from "next/link";
import { botaoAcesso, campoAcesso, TelaAcesso } from "@/ui/painel/tela-acesso";

export const metadata: Metadata = { title: "Esqueci a senha · Painel ShopBike", robots: { index: false } };

const erros: Record<string, string> = {
  email: "Digite um e-mail válido.",
  expirado: "Este link expirou ou já foi usado. Peça um novo abaixo.",
};

export default async function EsqueciSenhaPage({ searchParams }: { searchParams: Promise<{ enviado?: string; erro?: string }> }) {
  const { enviado, erro } = await searchParams;
  return (
    <TelaAcesso
      titulo="Esqueci a senha"
      sub="Digite o e-mail do seu acesso. Se ele estiver cadastrado, enviamos um link para criar uma senha nova."
      erro={erro ? (erros[erro] ?? erros.email) : null}
      aviso={enviado ? "Se o e-mail tiver acesso ao painel, o link chega em alguns minutos. Confira também o spam. O link vale 30 minutos." : null}
    >
      {!enviado && (
        <form action="/api/auth/esqueci" method="post" className="space-y-3">
          <label className="block">
            <span className="sr-only">E-mail</span>
            <input name="email" type="email" required autoFocus autoComplete="username" placeholder="E-mail" className={campoAcesso} />
          </label>
          <button className={botaoAcesso}>Enviar link</button>
        </form>
      )}
      <p className="pt-1 text-center text-sm">
        <Link href="/admin/login" className="font-semibold text-muted hover:text-ink">
          Voltar para o login
        </Link>
      </p>
    </TelaAcesso>
  );
}
