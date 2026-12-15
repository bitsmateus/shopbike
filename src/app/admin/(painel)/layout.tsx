import type { Metadata } from "next";
import { exigirUsuario, pode } from "@/modules/auth";
import { alertasDoUsuario } from "@/modules/alertas/repositorio";
import { resumoAntifraude } from "@/modules/antifraude/repositorio";
import { PainelShell } from "@/ui/painel/shell";
import { PrototipoBadge } from "@/ui/prototipo-badge";

export const metadata: Metadata = { title: { default: "Painel", template: "%s · Painel ShopBike" } };

export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  // Login (Passo 3). A permissão de cada tela é conferida no template.tsx (Passo 5).
  const u = await exigirUsuario();
  // número no menu: pedidos esperando revisão (só para quem vê a fila). Atualiza ao recarregar a página.
  const contagens: Record<string, number> = {};
  if (pode(u.permissoes, "antifraude.fila")) contagens["/admin/antifraude"] = (await resumoAntifraude().catch(() => null))?.emAnalise ?? 0;
  // sino: alertas internos que a permissão libera (Passo 24); o próprio sino atualiza a cada minuto
  const sino = await alertasDoUsuario(u).catch(() => undefined);
  return (
    <>
      <PainelShell usuario={{ nome: u.nome, perfil: u.perfil, permissoes: u.permissoes }} contagens={contagens} sino={sino}>
        {children}
      </PainelShell>
      <div className="hidden md:block">
        {(process.env.APP_AMBIENTE || "local") === "local" && <PrototipoBadge destino="loja" />}
      </div>
    </>
  );
}
