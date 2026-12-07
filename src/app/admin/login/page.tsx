import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { usuarioAtual } from "@/modules/auth";
import { destinoSeguro } from "@/modules/auth/http";
import { CampoSenha } from "@/ui/campo-senha";
import { botaoAcesso, campoAcesso, TelaAcesso } from "@/ui/painel/tela-acesso";

export const metadata: Metadata = { title: "Entrar · Painel ShopBike", robots: { index: false } };

const mensagens: Record<string, string> = {
  credenciais: "E-mail ou senha incorretos.",
  inativo: "Este acesso está desativado. Fale com o administrador.",
  indisponivel: "Não foi possível entrar agora (banco indisponível). Tente de novo em instantes.",
  verificacao: "A verificação expirou ou teve códigos errados demais. Entre com a senha de novo.",
};

type Props = { searchParams: Promise<{ erro?: string; minutos?: string; proximo?: string; saiu?: string; redefinida?: string; convite?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const { erro, minutos, proximo, saiu, redefinida, convite } = await searchParams;
  const destino = destinoSeguro(proximo);
  if (await usuarioAtual()) redirect(destino);

  const texto = erro === "bloqueado" ? `Muitas tentativas erradas. Acesso bloqueado por ${Number(minutos) || 15} minutos.` : erro ? (mensagens[erro] ?? mensagens.credenciais) : null;
  const aviso = convite ? "Senha criada. Entre com ela: em seguida o painel pede para configurar o Google Authenticator." : redefinida ? "Senha nova criada. Entre com ela." : saiu ? "Você saiu do painel." : null;

  return (
    <TelaAcesso titulo="Entrar no painel" sub="Use o seu acesso da equipe ShopBike." erro={texto} aviso={aviso}>
      <form action="/api/auth/entrar" method="post" className="space-y-3">
        <input type="hidden" name="proximo" value={destino} />
        <label className="block">
          <span className="sr-only">E-mail</span>
          <input name="email" type="email" required autoComplete="username" placeholder="E-mail" autoFocus className={campoAcesso} />
        </label>
        <label className="block">
          <span className="sr-only">Senha</span>
          <CampoSenha name="senha" required autoComplete="current-password" placeholder="Senha" className={campoAcesso} />
        </label>
        <button className={botaoAcesso}>Entrar</button>
      </form>
      <p className="pt-1 text-center text-sm">
        <Link href="/admin/esqueci-senha" className="font-semibold text-muted hover:text-ink">
          Esqueci a senha
        </Link>
      </p>
    </TelaAcesso>
  );
}
