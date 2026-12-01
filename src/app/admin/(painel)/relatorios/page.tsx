import Link from "next/link";
import type { Metadata } from "next";
import { GRUPOS_RELATORIO, RELATORIOS } from "@/modules/relatorios";
import { Icon, type IconName } from "@/ui/icons";
import { Cabecalho, Card } from "@/ui/painel/ui";

export const metadata: Metadata = { title: "Relatórios" };

const icones: Record<string, IconName> = { Vendas: "chart", "Curva ABC": "tag", Comportamento: "users", Cadastros: "box", Clientes: "user" };

export default function RelatoriosPage() {
  const comPeriodo = RELATORIOS.filter((r) => !r.semPeriodo && r.grupo !== "Logs").length;
  return (
    <>
      <Cabecalho
        titulo="Relatórios"
        kpis={[
          { icon: "chart", rotulo: "Relatórios", valor: `${RELATORIOS.length}` },
          { icon: "clock", rotulo: "Com comparação de período", valor: `${comPeriodo}` },
          { icon: "arrowDown", rotulo: "Exportação", valor: "XLSX e CSV" },
        ]}
      />
      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {GRUPOS_RELATORIO.map((g) => (
          <Card key={g}>
            <div className="mb-3 flex items-center gap-2.5">
              <span className="grid size-10 place-items-center rounded-full bg-white ring-1 ring-black/5">
                <Icon name={icones[g] ?? "doc"} className="size-[18px]" />
              </span>
              <h2 className="text-base font-bold">{g}</h2>
            </div>
            <ul className="space-y-1">
              {RELATORIOS.filter((r) => r.grupo === g).map((r) => (
                <li key={r.slug}>
                  <Link href={`/admin/relatorios/${r.slug}`} className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm hover:bg-white" title={r.descricao}>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{r.titulo}</span>
                      <span className="block truncate text-xs text-muted">{r.descricao}</span>
                    </span>
                    <Icon name="chevronRight" className="size-4 shrink-0 text-faint" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ))}
        <Card titulo="Logs">
          <ul className="space-y-1 text-sm">
            {[
              ["Pesquisas na loja e termos sem resultado", "/admin/relatorios/pesquisas"],
              ["Integração (Bruning, Rede, Pix, Correios, NX)", "/admin/integracoes"],
              ["Cálculo de frete", "/admin/integracoes"],
              ["E-mails e WhatsApp enviados", "/admin/notificacoes"],
              ["Acessos de clientes e da administração", "/admin/auditoria"],
            ].map(([t, href]) => (
              <li key={t}>
                <Link href={href} className="flex items-center gap-2 rounded-xl px-3 py-2.5 font-medium hover:bg-white">
                  <span className="flex-1">{t}</span>
                  <Icon name="chevronRight" className="size-4 text-faint" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
