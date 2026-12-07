import type { Metadata } from "next";
import { exigirUsuario } from "@/modules/auth";
import { PainelShell } from "@/ui/painel/shell";
import { PrototipoBadge } from "@/ui/prototipo-badge";

export const metadata: Metadata = { title: { default: "Painel", template: "%s · Painel ShopBike" } };

export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  // Todo o painel exige login (Passo 3). Sem sessão, volta para /admin/login.
  const u = await exigirUsuario();
  return (
    <>
      <PainelShell usuario={{ nome: u.nome, perfil: u.perfil }}>{children}</PainelShell>
      <div className="hidden md:block">
        <PrototipoBadge destino="loja" />
      </div>
    </>
  );
}
