import type { Metadata } from "next";
import Link from "next/link";
import { exigirUsuario } from "@/modules/auth";
import { PERMISSOES } from "@/modules/auth/permissoes";
import { Icon } from "@/ui/icons";

export const metadata: Metadata = { title: "Sem permissão" };

/** Mostrada pelo proxy no lugar de uma tela que o perfil não pode abrir. */
export default async function SemPermissaoPage({ searchParams }: { searchParams: Promise<{ permissao?: string }> }) {
  const u = await exigirUsuario();
  const { permissao } = await searchParams;
  const rotulo = PERMISSOES.find((p) => p.chave === permissao)?.rotulo;
  return (
    <div className="glass rise mx-auto mt-10 max-w-lg rounded-[22px] p-8 text-center" data-sem-permissao>
      <span className="mx-auto grid size-14 place-items-center rounded-full bg-white ring-1 ring-black/5">
        <Icon name="lock" className="size-6 text-muted" />
      </span>
      <h1 className="mt-4 text-2xl font-bold tracking-tight">Sem permissão para esta tela</h1>
      <p className="mt-2 text-sm text-muted">
        O perfil <strong className="text-ink">{u.perfil}</strong> não tem a permissão{rotulo ? ` “${rotulo}”` : ""}. Se precisar, peça ao administrador.
      </p>
      <Link href="/admin" className="mt-5 inline-flex h-10 items-center rounded-full bg-ink px-5 text-sm font-semibold text-white">
        Ir para a visão geral
      </Link>
    </div>
  );
}
