import type { Metadata } from "next";
import { connection } from "next/server";
import { bancoConfigurado } from "@/db";
import { exigirUsuario } from "@/modules/auth";
import { painelBruning } from "@/modules/erp-bruning/repositorio";
import { numero } from "@/lib/format";
import { tokensApi } from "@/mock/painel";
import { cn } from "@/lib/format";
import { Icon, type IconName } from "@/ui/icons";
import { Botao, Cabecalho, Card, Chip, Vazio } from "@/ui/painel/ui";
import { LogBruning, SaudeBruning, VendasComErro } from "./bruning";

export const metadata: Metadata = { title: "Integrações" };

// TODO(passos 17, 18, 22 e 26): status das outras integrações lido da configuração e do log reais.
const servicos: { nome: string; uso: string; status: "ok" | "aviso" | "pendente"; detalhe: string; icon: IconName }[] = [
  { nome: "e.Rede", uso: "Cartão até 21x, 3DS", status: "pendente", detalhe: "Aguardando PV e token", icon: "card" },
  { nome: "Pix", uso: "QR dinâmico e baixa automática", status: "pendente", detalhe: "Provedor a definir", icon: "pix" },
  { nome: "Correios", uso: "Preço, prazo, etiqueta e rastreio", status: "pendente", detalhe: "Aguardando credenciais do contrato", icon: "truck" },
  { nome: "NX · WhatsApp oficial", uso: "Notificações e recuperação", status: "pendente", detalhe: "Aguardando templates aprovados na Meta", icon: "whatsapp" },
  { nome: "Agente de IA (n8n)", uso: "Catálogo e status de pedido", status: "pendente", detalhe: "Não conectado", icon: "users" },
];

const tom = { ok: "bg-ok", aviso: "bg-[#e7a33e]", pendente: "bg-line-2" } as const;

const dataHora = (d: string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/* Integrações: a Bruning lê o banco (Passo 11); as demais entram nos passos delas. */
export default async function IntegracoesPage() {
  await connection();
  await exigirUsuario();
  const b = bancoConfigurado() ? await painelBruning() : null;
  return (
    <>
      <Cabecalho
        titulo="Integrações"
        kpis={[
          { icon: "sync", rotulo: "Última sincronização", valor: b?.ultimaOk ? dataHora(b.ultimaOk) : "—" },
          { icon: "box", rotulo: "SKUs atualizados hoje", valor: numero(b?.atualizadosHoje ?? 0) },
          { icon: "alert", rotulo: "Erros (24 h)", valor: numero(b?.erros24h ?? 0) },
        ]}
      />
      {b && <SaudeBruning p={b} />}
      <div className="mt-4" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {servicos.map((s) => (
          <Card key={s.nome} className="p-4">
            <div className="flex items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white ring-1 ring-black/5">
                <Icon name={s.icon} />
              </span>
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-bold">{s.nome}</span>
                  <span className={cn("size-2 rounded-full", tom[s.status])} />
                </div>
                <p className="text-sm text-muted">{s.uso}</p>
                <p className="mt-1.5 text-xs font-semibold">{s.detalhe}</p>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <VendasComErro itens={b?.comErro ?? []} />
      {b && <LogBruning log={b.log} />}
      <div className="mt-4 grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card titulo="Tokens de API" ferramentas={<Botao tom="ink"><Icon name="plus" className="size-4" /> Novo token</Botao>} className="overflow-hidden">
          {tokensApi.length === 0 ? (
            <Vazio icone="lock" titulo="Nenhum token criado" texto="Crie um token para cada integração que chama a loja (IA, CRM)." />
          ) : (
          <div className="-mx-5 overflow-x-auto">
            <table className="tabela min-w-[720px]">
              <thead>
                <tr>
                  <th>Integração</th>
                  <th>Pode acessar</th>
                  <th>Limite</th>
                  <th>Último uso</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {tokensApi.map((t) => (
                  <tr key={t.nome}>
                    <td>
                      <span className="block font-semibold">{t.nome}</span>
                      <span className="font-mono text-xs text-muted">sb_live_••••••••{t.nome.length}f2</span>
                    </td>
                    <td className="max-w-[260px] text-sm">{t.escopo}</td>
                    <td>
                      <Chip>{t.limite}</Chip>
                    </td>
                    <td className="text-sm">{t.ultimoUso}</td>
                    <td className="text-right">
                      <button className="text-sm font-semibold text-danger">Revogar</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
          <p className="mt-3 text-xs text-muted">O token aparece uma única vez, na criação. Cada chamada fica no log com data, rota e resultado.</p>
        </Card>
        <Card titulo="API para a IA de vendas">
          <ul className="space-y-2 font-mono text-xs">
            {[
              ["GET", "/api/ia/produtos?q=mtb aro 29&max=5000"],
              ["GET", "/api/ia/produtos/{slug}"],
              ["GET", "/api/ia/pedidos/{numero}?cpf=…"],
              ["POST", "/api/ia/links (com aprovação do vendedor)"],
            ].map(([m, r]) => (
              <li key={r} className="tile flex items-center gap-2 p-2.5">
                <span className={cn("rounded-md px-1.5 py-0.5 font-bold", m === "GET" ? "bg-ok-50 text-ok" : "bg-info-50 text-info")}>{m}</span>
                {r}
              </li>
            ))}
          </ul>
          <Botao tom="ghost" className="mt-3">
            <Icon name="doc" className="size-4" /> Documentação (OpenAPI)
          </Botao>
        </Card>
      </div>
    </>
  );
}
