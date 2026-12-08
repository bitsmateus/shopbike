/* Moldura da área do cliente: menu à esquerda (em cima no celular) e o conteúdo da aba. */
import Link from "next/link";
import { redirect } from "next/navigation";
import { cn } from "@/lib/format";
import { clienteLogado } from "@/modules/clientes/sessao";
import type { ClienteSessao } from "@/modules/clientes/repositorio";
import { BotaoSair } from "./sair";

const ABAS = [
  ["/conta", "Meus pedidos"],
  ["/conta/dados", "Meus dados"],
  ["/conta/enderecos", "Endereços"],
  ["/conta/trocas", "Trocas"],
  ["/conta/favoritos", "Favoritos"],
  ["/conta/privacidade", "Privacidade"],
] as const;

/** Página da área que exige login: sem sessão, vai para /conta e volta depois de entrar. */
export async function exigirCliente(caminho: string): Promise<ClienteSessao> {
  const c = await clienteLogado();
  if (!c) redirect(`/conta?voltar=${encodeURIComponent(caminho)}`);
  return c;
}

export function AreaCliente({ c, atual, titulo, children }: { c: ClienteSessao; atual: string; titulo: string; children: React.ReactNode }) {
  return (
    <div className="container-loja grid grid-cols-[minmax(0,1fr)] gap-8 pt-8 lg:grid-cols-[260px_minmax(0,1fr)]">
      <nav aria-label="Minha conta" className="min-w-0 lg:pt-1">
        <p className="text-sm text-muted">Olá,</p>
        <p className="truncate text-lg font-bold">{c.nome.split(" ")[0]}</p>
        <ul className="mt-4 flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:gap-1 lg:overflow-visible">
          {ABAS.map(([href, rotulo]) => (
            <li key={href}>
              <Link
                href={href}
                aria-current={atual === href ? "page" : undefined}
                className={cn("block whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold transition", atual === href ? "bg-ink text-white" : "ring-1 ring-line hover:ring-line-2 lg:ring-0 lg:hover:bg-snow")}
              >
                {rotulo}
              </Link>
            </li>
          ))}
          <li>
            <BotaoSair />
          </li>
        </ul>
      </nav>
      <section>
        <h1 className="text-2xl font-bold tracking-tight">{titulo}</h1>
        <div className="mt-5">{children}</div>
      </section>
    </div>
  );
}
