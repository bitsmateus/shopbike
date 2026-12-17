import type { Metadata } from "next";
import { connection } from "next/server";
import { bancoConfigurado } from "@/db";
import { exigirUsuario } from "@/modules/auth";
import { painelBruning } from "@/modules/erp-bruning/repositorio";
import { numero } from "@/lib/format";
import { listarTokens, resumoApi } from "@/modules/api/repositorio";
import { painelCrm } from "@/modules/crm-nx/repositorio";
import { obterDadosLoja } from "@/modules/loja/dados-repositorio";
import { painelRastreio, type PainelRastreio } from "@/modules/rastreio/repositorio";
import { cn } from "@/lib/format";
import { Icon, type IconName } from "@/ui/icons";
import { Cabecalho, Card } from "@/ui/painel/ui";
import { LogBruning, SaudeBruning, VendasComErro } from "./bruning";
import { CrmNx } from "./crm";
import { TokensApi } from "./tokens";
import { VendaTeste } from "./venda-teste";

export const metadata: Metadata = { title: "Integrações" };

// TODO(passos 17, 18, 22 e 24): status das outras integrações lido da configuração e do log reais.
const servicos: { nome: string; uso: string; status: "ok" | "aviso" | "pendente"; detalhe: string; icon: IconName }[] = [
  { nome: "e.Rede", uso: "Cartão até 21x, 3DS", status: "pendente", detalhe: "Aguardando PV e token", icon: "card" },
  { nome: "Pix", uso: "QR dinâmico e baixa automática", status: "pendente", detalhe: "Provedor a definir", icon: "pix" },
  { nome: "Correios", uso: "Preço, prazo, etiqueta e rastreio", status: "pendente", detalhe: "Aguardando credenciais do contrato", icon: "truck" },
  { nome: "NX · WhatsApp oficial", uso: "Notificações e recuperação", status: "pendente", detalhe: "Aguardando templates aprovados na Meta", icon: "whatsapp" },
];

const tom = { ok: "bg-ok", aviso: "bg-[#e7a33e]", pendente: "bg-line-2" } as const;

const dataHora = (d: string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

type Servico = (typeof servicos)[number];

/** GA4 e Meta (Passo 26): navegador (com o consentimento) e compra pelo servidor. */
function cardsRastreio(r: PainelRastreio): Servico[] {
  const card = (nome: string, icon: IconName, d: PainelRastreio["ga4"], faltaNav: string, faltaServ: string, extra = ""): Servico => {
    const erros = d.fila.erro ?? 0;
    const enviados = d.fila.enviado ?? 0;
    const status = !d.navegador ? "pendente" : erros || d.ultimo?.resultado === "erro" ? "aviso" : "ok";
    const partes = [
      d.navegador ? "Navegador ligado" : faltaNav,
      d.servidor ? `compra pelo servidor: ${enviados} enviadas${erros ? `, ${erros} com erro` : ""}` : faltaServ,
    ];
    return { nome, uso: "Visitas, produtos vistos, carrinho, checkout e compra (com o consentimento)", status, detalhe: partes.join(" · ") + extra, icon };
  };
  return [
    card("Google Analytics 4", "chart", r.ga4, "Falta o GA4_ID", "compra não medida (falta GA4_API_SECRET)"),
    card("Meta Pixel + API de Conversões", "users", r.meta, "Falta o META_PIXEL_ID", "compra não medida (falta META_CAPI_TOKEN)", r.meta.teste ? " · modo teste (META_CAPI_TESTE)" : ""),
  ];
}

/* Integrações: a Bruning lê o banco (Passo 11); as demais entram nos passos delas. */
export default async function IntegracoesPage() {
  await connection();
  await exigirUsuario();
  const banco = bancoConfigurado();
  const [b, tokens, api, crm, rastreio] = banco ? await Promise.all([painelBruning(), listarTokens(), resumoApi(), painelCrm(), painelRastreio()]) : [null, [], { ativos: 0, ultimoUso: null }, null, null];
  const ia = {
    nome: "Agente de IA (n8n)",
    uso: "Catálogo e status de pedido",
    status: api.ultimoUso ? ("ok" as const) : ("pendente" as const),
    detalhe: api.ultimoUso ? `Última chamada ${dataHora(api.ultimoUso.toISOString())}` : api.ativos ? "Token criado, ainda sem chamadas" : "Crie um token abaixo",
    icon: "ia" as IconName,
  };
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
      {b && <VendaTeste configurado={b.config.configurado} cnpjLoja={(await obterDadosLoja()).cnpj} />}
      <div className="mt-4" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {[...servicos, ia, ...(rastreio ? cardsRastreio(rastreio) : [])].map((s) => (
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
      {crm && (
        <div className="mt-4">
          <CrmNx p={crm} />
        </div>
      )}
      <div className="mt-4 grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <TokensApi tokens={tokens.map((t) => ({ ...t, criadoEm: t.criadoEm.toISOString(), ultimoUsoEm: t.ultimoUsoEm?.toISOString() ?? null }))} />
        <Card titulo="API para a IA de vendas">
          <ul className="space-y-2 font-mono text-xs">
            {[
              ["GET", "/api/ia/catalogo (sincronização)"],
              ["GET", "/api/ia/produtos?q=mtb aro 29&max=5000"],
              ["GET", "/api/ia/produtos/{id}"],
              ["GET", "/api/ia/categorias"],
              ["POST", "/api/ia/frete"],
              ["POST", "/api/ia/pedidos/status (número + CPF)"],
            ].map(([m, r]) => (
              <li key={r} className="tile flex items-center gap-2 p-2.5">
                <span className={cn("rounded-md px-1.5 py-0.5 font-bold", m === "GET" ? "bg-ok-50 text-ok" : "bg-info-50 text-info")}>{m}</span>
                {r}
              </li>
            ))}
          </ul>
          <a href="/api/ia/openapi.json" target="_blank" rel="noopener" className="mt-3 inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-line hover:bg-snow">
            <Icon name="doc" className="size-4" /> Documentação (OpenAPI)
          </a>
        </Card>
      </div>
    </>
  );
}
