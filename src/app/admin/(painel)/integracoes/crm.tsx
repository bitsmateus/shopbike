"use client";

/* CRM NX (Passo 26): leads e vendas enviados como oportunidades, com o log das últimas chamadas. */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { numero } from "@/lib/format";
import * as acoes from "@/modules/crm-nx/acoes-painel";
import type { PainelCrm } from "@/modules/crm-nx/repositorio";
import { Icon } from "@/ui/icons";
import { useAviso } from "@/ui/painel/controles";
import { Botao, Card, Chip, type Tom } from "@/ui/painel/ui";

const dataHora = (d: string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const RESULTADO: Record<string, Tom> = { ok: "ok", aviso: "warn", erro: "red" };

function Contagem({ titulo, c }: { titulo: string; c: Record<string, number> }) {
  return (
    <div className="tile p-3">
      <dt className="text-xs text-muted">{titulo}</dt>
      <dd className="mt-0.5 flex flex-wrap gap-x-3 text-sm font-semibold">
        <span>{numero(c.enviado ?? 0)} enviados</span>
        <span>{numero(c.pendente ?? 0)} na fila</span>
        <span className={c.erro ? "text-danger" : undefined}>{numero(c.erro ?? 0)} com erro</span>
        {c.ignorado ? <span className="text-muted">{numero(c.ignorado)} sem WhatsApp</span> : null}
      </dd>
    </div>
  );
}

export function CrmNx({ p }: { p: PainelCrm }) {
  const router = useRouter();
  const [ocupado, comecar] = useTransition();
  const { avisar, aviso } = useAviso();
  const [erro, setErro] = useState("");

  const enviar = () =>
    comecar(async () => {
      setErro("");
      const r = await acoes.enviarCrmAgora();
      if (!r.ok) return setErro(r.erro);
      avisar(`CRM NX: ${r.leads.enviados + r.vendas.enviados} enviados, ${r.leads.erros + r.vendas.erros} com erro`);
      router.refresh();
    });

  const situacao: { tom: Tom; texto: string; detalhe: string } = !p.ligado
    ? p.falta.length
      ? { tom: "apagado", texto: "Não configurado", detalhe: `Falta no servidor: ${p.falta.join(", ")}.` }
      : { tom: "apagado", texto: "Desligado", detalhe: "Configurado, mas o envio está desligado (NX_CRM_LIGADO=1 para ligar)." }
    : p.erros24h
      ? { tom: "red", texto: `${p.erros24h} erros em 24 h`, detalhe: p.log.find((l) => l.resultado === "erro")?.mensagem ?? "" }
      : { tom: "ok", texto: "Enviando", detalhe: p.ultimoEnvio ? `Último envio em ${dataHora(p.ultimoEnvio)}.` : "Ainda sem envios." };

  return (
    <Card
      titulo="CRM NX"
      ferramentas={
        <div className="flex items-center gap-2">
          <Chip tom={situacao.tom}>{situacao.texto}</Chip>
          {p.ligado && (
            <Botao tom="ghost" tamanho="card" disabled={ocupado} onClick={enviar}>
              <Icon name="send" className="size-4" /> Enviar agora
            </Botao>
          )}
        </div>
      }
    >
      {aviso}
      <p className="text-sm text-ink-2">{situacao.detalhe}</p>
      {erro && (
        <p role="alert" className="mt-2 text-sm font-semibold text-danger">
          {erro}
        </p>
      )}
      <p className="mt-2 text-xs text-muted">
        Lead do site vira oportunidade aberta e pedido pago vira oportunidade ganha, com a tag do site. Sem WhatsApp não vai: o CRM identifica o contato pelo número.
        {p.funil ? ` Funil ${p.funil}, etapa do lead ${p.etapaLead ?? "—"}, etapa da venda ${p.etapaVenda ?? "—"}, tag ${p.tagSite ?? "—"}.` : ""}
      </p>
      <dl className="mt-3 grid gap-3 sm:grid-cols-2">
        <Contagem titulo="Leads" c={p.leads} />
        <Contagem titulo="Vendas (pagas nos últimos 30 dias)" c={p.vendas} />
      </dl>
      {p.log.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-sm">
          {p.log.map((l) => (
            <li key={l.criadoEm + l.mensagem} className="flex items-start gap-2">
              <Chip tom={RESULTADO[l.resultado] ?? "neutro"}>{l.operacao === "lead" ? "Lead" : "Venda"}</Chip>
              <span className="text-xs text-muted tabular-nums">{dataHora(l.criadoEm)}</span>
              <span className="min-w-0 flex-1 text-ink-2">{l.mensagem}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
