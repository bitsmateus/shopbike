"use client";

import { useState, useTransition } from "react";
import { cn } from "@/lib/format";
import type { Evento, TextosAviso } from "@/modules/notificacoes";
import { ligarAvisoEmail } from "@/modules/notificacoes/acoes";
import type { LinhaEnvio } from "@/modules/notificacoes/repositorio";
import { Icon } from "@/ui/icons";
import { Abas, Interruptor, useAviso } from "@/ui/painel/controles";
import { Card, Chip, Vazio, type Tom } from "@/ui/painel/ui";
import { TextosDoAviso } from "./textos";

type EventoTela = { evento: Evento; rotulo: string; quando: string; ligado: boolean; assunto: string; html: string; textos: TextosAviso; padrao: { assunto: string; titulo: string; botao: string } };

const abas = ["Para o cliente", "Log de envios", "Alertas internos"] as const;
export type AbaNotificacoes = (typeof abas)[number];
const dataHora = (d: string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const STATUS: Record<string, { texto: string; tom: Tom }> = {
  enviado: { texto: "Enviado", tom: "ok" },
  bloqueado: { texto: "Retido (homologação)", tom: "neutro" },
  erro: { texto: "Falhou", tom: "red" },
  enviando: { texto: "Enviando", tom: "info" },
};

export function PainelNotificacoes({
  eventos,
  log,
  smtp,
  bloqueadosMes,
  abaInicial = "Para o cliente",
  alertas,
}: {
  eventos: EventoTela[];
  log: LinhaEnvio[];
  smtp: boolean;
  bloqueadosMes: number;
  abaInicial?: AbaNotificacoes;
  alertas: React.ReactNode;
}) {
  const [aba, setAba] = useState<AbaNotificacoes>(abaInicial);
  const [sel, setSel] = useState<Evento>(eventos[0]?.evento ?? "pagamento_aprovado");
  const [ligados, setLigados] = useState(() => Object.fromEntries(eventos.map((e) => [e.evento, e.ligado])) as Record<Evento, boolean>);
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const { avisar, aviso } = useAviso();
  const atual = eventos.find((e) => e.evento === sel) ?? eventos[0];
  const rotuloDe = (ev: string) => eventos.find((e) => e.evento === ev)?.rotulo ?? ev;

  function alternar(e: EventoTela, v: boolean) {
    setErro("");
    setLigados((l) => ({ ...l, [e.evento]: v }));
    iniciar(async () => {
      const r = await ligarAvisoEmail(e.evento, v);
      if (!r.ok) {
        setLigados((l) => ({ ...l, [e.evento]: !v }));
        setErro(r.erro);
        return;
      }
      avisar(`E-mail "${e.rotulo}" ${v ? "ligado" : "desligado"}`);
    });
  }

  return (
    <>
      {!smtp && aba !== "Alertas internos" && (
        <p role="alert" className="mb-4 rounded-[var(--radius-tile)] bg-warn-50 px-4 py-3 text-sm font-semibold text-warn">
          O e-mail do servidor não está configurado (SMTP_*). Nenhum aviso sai até configurar.
        </p>
      )}
      <div className="mb-4">
        <Abas abas={abas} ativa={aba} onChange={setAba} contagem={{ "Log de envios": log.length }} />
      </div>

      {aba === "Para o cliente" && (
        <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
          <Card className="overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Aviso e quando sai</th>
                    <th>E-mail</th>
                    <th className="hidden sm:table-cell">WhatsApp</th>
                  </tr>
                </thead>
                <tbody>
                  {eventos.map((e) => (
                    <tr key={e.evento} className={cn(sel === e.evento && "bg-white")}>
                      <td>
                        <button type="button" onClick={() => setSel(e.evento)} className="text-left font-semibold underline-offset-2 hover:underline" aria-pressed={sel === e.evento}>
                          {e.rotulo}
                        </button>
                        <p className="mt-0.5 max-w-[440px] text-xs text-muted">{e.quando}</p>
                      </td>
                      <td>
                        <Interruptor ligado={ligados[e.evento]} onChange={(v) => !pendente && alternar(e, v)} rotulo={`E-mail: ${e.rotulo}`} />
                      </td>
                      <td className="hidden sm:table-cell">
                        <Chip tom="apagado">Em breve</Chip>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {erro && (
              <p role="alert" className="mx-5 my-3 rounded-[var(--radius-tile)] bg-danger-50 px-3 py-2.5 text-sm font-semibold text-danger">
                {erro}
              </p>
            )}
            <p className="border-t border-black/5 px-5 py-3 text-xs text-muted">
              Cada aviso sai uma vez por pedido e só para o que aconteceu nas últimas 24 horas. Na homologação, só recebem os endereços liberados (EMAIL_PERMITIDOS)
              {bloqueadosMes ? `; ${bloqueadosMes} ${bloqueadosMes === 1 ? "aviso ficou retido" : "avisos ficaram retidos"} este mês` : ""}.
            </p>
          </Card>
          {atual && (
            <Card titulo="Prévia do e-mail">
              <p className="mb-2 text-xs text-muted">
                Assunto: <strong className="text-ink">{atual.assunto}</strong>
              </p>
              <iframe title={`Prévia: ${atual.rotulo}`} srcDoc={atual.html} sandbox="" className="h-[520px] w-full rounded-[18px] border border-black/5 bg-white" />
              <p className="mt-3 text-xs text-muted">Exemplo com dados fictícios.</p>
              <TextosDoAviso key={atual.evento} evento={atual.evento} rotulo={atual.rotulo} textos={atual.textos} padrao={atual.padrao} />
            </Card>
          )}
        </div>
      )}

      {aba === "Log de envios" && log.length === 0 && (
        <Card>
          <Vazio icone="send" titulo="Nenhum envio ainda" texto="Os e-mails mandados aos clientes aparecem aqui (sem o endereço)." />
        </Card>
      )}

      {aba === "Log de envios" && log.length > 0 && (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="tabela min-w-[720px]">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Aviso</th>
                  <th>Canal</th>
                  <th>Pedido</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {log.map((l) => (
                  <tr key={l.id}>
                    <td className="tabular">{dataHora(l.quando)}</td>
                    <td className="font-medium">{rotuloDe(l.evento)}</td>
                    <td>
                      <span className="inline-flex items-center gap-1.5">
                        <Icon name={l.canal === "whatsapp" ? "whatsapp" : "mail"} className="size-4 text-muted" /> {l.canal === "whatsapp" ? "WhatsApp" : "E-mail"}
                      </span>
                    </td>
                    <td className="tabular">{l.numero ? `#${l.numero}` : "Carrinho"}</td>
                    <td>
                      <Chip tom={STATUS[l.status]?.tom ?? "neutro"}>{STATUS[l.status]?.texto ?? l.status}</Chip>
                      {l.status === "erro" && <p className="mt-1 max-w-[280px] text-xs text-muted">{`Tentativa ${l.tentativas}: ${l.erro ?? "falha no envio"}`}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {aba === "Alertas internos" && alertas}
      {aviso}
    </>
  );
}
