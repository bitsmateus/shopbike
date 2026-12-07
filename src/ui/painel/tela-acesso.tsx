import { LogoSistema } from "@/ui/brand";
import { Icon } from "@/ui/icons";

/** Moldura das telas de acesso (login, código, esqueci a senha…): cartão de vidro centralizado. */
export function TelaAcesso({ titulo, sub, erro, aviso, children, largura = "max-w-md" }: { titulo: string; sub?: React.ReactNode; erro?: string | null; aviso?: string | null; children: React.ReactNode; largura?: string }) {
  return (
    <div className="painel-bg grid min-h-dvh place-items-center p-4">
      <div className={`glass-strong rise w-full ${largura} rounded-[28px] p-7 md:p-9`}>
        <LogoSistema />
        <div className="mt-8 space-y-3">
          <h1 className="text-2xl font-bold tracking-tight">{titulo}</h1>
          {sub && <div className="text-sm text-muted">{sub}</div>}
          {erro && (
            <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger-50 p-3 text-sm font-medium text-danger">
              <Icon name="alert" className="mt-0.5 size-4 shrink-0" /> {erro}
            </p>
          )}
          {aviso && !erro && (
            <p role="status" className="flex items-start gap-2 rounded-xl bg-ok-50 p-3 text-sm font-medium text-ok">
              <Icon name="check" className="mt-0.5 size-4 shrink-0" /> {aviso}
            </p>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}

export const campoAcesso = "h-12 w-full rounded-xl bg-white px-4 campo";
export const botaoAcesso = "h-12 w-full rounded-full bg-ink font-semibold text-white";
