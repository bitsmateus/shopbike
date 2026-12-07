import Link from "next/link";
import { caminhoAtual, exigirUsuario } from "@/modules/auth";
import { PERMISSOES, permissaoDaRota, pode } from "@/modules/auth/permissoes";
import { Icon } from "@/ui/icons";

/*
 * Confere a permissão do perfil para a tela pedida.
 * Fica no template (e não no layout) porque o layout não é recalculado ao navegar por links
 * dentro do painel; o template é, a cada tela.
 */
export default async function PainelTemplate({ children }: { children: React.ReactNode }) {
  const u = await exigirUsuario();
  const exigida = permissaoDaRota(await caminhoAtual());
  if (pode(u.permissoes, exigida)) return children;
  return <SemPermissao perfil={u.perfil} permissao={PERMISSOES.find((p) => p.chave === exigida)?.rotulo ?? ""} />;
}

function SemPermissao({ perfil, permissao }: { perfil: string; permissao: string }) {
  return (
    <div className="glass rise mx-auto mt-10 max-w-lg rounded-[22px] p-8 text-center" data-sem-permissao>
      <span className="mx-auto grid size-14 place-items-center rounded-full bg-white ring-1 ring-black/5">
        <Icon name="lock" className="size-6 text-muted" />
      </span>
      <h1 className="mt-4 text-2xl font-bold tracking-tight">Sem permissão para esta tela</h1>
      <p className="mt-2 text-sm text-muted">
        O perfil <strong className="text-ink">{perfil}</strong> não tem a permissão “{permissao}”. Se precisar, peça ao administrador.
      </p>
      <Link href="/admin" className="mt-5 inline-flex h-10 items-center rounded-full bg-ink px-5 text-sm font-semibold text-white">
        Ir para a visão geral
      </Link>
    </div>
  );
}
