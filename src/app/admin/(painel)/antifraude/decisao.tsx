"use client";

/*
 * Decisão na fila do antifraude (Passo 21): aprovar, pedir documento, recusar, recusar e bloquear;
 * e o cartão do documento com selfie (link, situação e fotos, que abrem pela rota protegida).
 */
import { useState, useTransition } from "react";
import { cn } from "@/lib/format";
import * as acoes from "@/modules/antifraude/acoes-painel";
import { acoesPermitidas, exigeMotivo, FOTOS_DOCUMENTO, HORAS_LINK_DOCUMENTO, ROTULO_ACAO, ROTULO_FOTO, ROTULO_STATUS_DOCUMENTO, type AcaoRisco } from "@/modules/antifraude/decisao";
import type { DocumentoDoPedido, ItemFila } from "@/modules/antifraude/repositorio";
import type { StatusPedido } from "@/modules/pedidos";
import { Icon, type IconName } from "@/ui/icons";
import { Botao, Card, Chip, plural } from "@/ui/painel/ui";

const dataHora = (d: Date | string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const data = (d: Date | string) => new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

const ICONE: Record<AcaoRisco, IconName> = { aprovar: "check", pedir_documento: "doc", recusar: "close", recusar_bloquear: "ban" };

/** O que acontece com cada decisão, conforme o status (o texto do diálogo de confirmação). */
function efeitoDe(acao: AcaoRisco, status: StatusPedido): string[] {
  const pago = status === "em_analise";
  if (acao === "aprovar")
    return pago
      ? ["O pedido vira \"Pago\" e o estoque reservado é baixado.", "Segue para a separação."]
      : ["O pedido continua aguardando o pagamento.", "Quando o pagamento entrar, segue direto (só volta para a fila se a nota subir)."];
  if (acao === "pedir_documento")
    return [`Gera um link seguro (vale ${HORAS_LINK_DOCUMENTO} horas) para o cliente enviar foto do documento e selfie.`, "Vai por e-mail, e você também pode copiar e mandar no WhatsApp.", "O pedido continua retido até a sua decisão."];
  const base =
    status === "bloqueado"
      ? ["O pedido já foi barrado no checkout e não segura estoque."]
      : pago
        ? ["O pedido é cancelado e o estoque reservado volta.", "Fica marcado \"estorno pendente\": devolver o valor ao cliente (por enquanto, na Rede ou no banco, e marcar como feito)."]
        : ["O pedido é cancelado e o estoque reservado volta."];
  return acao === "recusar_bloquear" ? [...base, "CPF, e-mail, telefone, endereços e aparelho do pedido vão para a lista de bloqueio, e os pedidos ligados têm a nota refeita."] : base;
}

/** Botões de decisão do pedido selecionado na fila. */
export function PainelDecisao({ item, feito }: { item: ItemFila; feito: (mensagem: string, link?: string | null) => void }) {
  const permitidas = acoesPermitidas(item.status as StatusPedido);
  const [aberta, setAberta] = useState<AcaoRisco | null>(null);
  if (!permitidas.length) return null;
  return (
    <div className="mt-5">
      <h3 className="mb-2 text-sm font-bold">Decisão</h3>
      {item.liberadoAte !== null && item.status === "aguardando_pagamento" && (
        <p className="mb-2 text-sm text-ok">
          <Icon name="check" className="mr-1 inline size-4 align-[-3px]" />
          Já aprovado antes do pagamento (até nota {item.liberadoAte}).
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {permitidas.map((a) => (
          <Botao key={a} tom={a === "aprovar" ? "ink" : a === "recusar_bloquear" ? "perigo" : "ghost"} className={cn(a !== "aprovar" && a !== "recusar_bloquear" && "ring-1 ring-black/10")} onClick={() => setAberta(a)}>
            <Icon name={ICONE[a]} className="size-4" /> {item.status === "bloqueado" && a === "recusar_bloquear" ? "Confirmar fraude e bloquear" : ROTULO_ACAO[a]}
          </Botao>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">Nada é despachado sem aprovação. Cada decisão fica no histórico do pedido e na auditoria.</p>
      {aberta && (
        <ConfirmarDecisao
          item={item}
          acao={aberta}
          fechar={() => setAberta(null)}
          feito={(m, link) => {
            setAberta(null);
            feito(m, link);
          }}
        />
      )}
    </div>
  );
}

function ConfirmarDecisao({ item, acao, fechar, feito }: { item: ItemFila; acao: AcaoRisco; fechar: () => void; feito: (mensagem: string, link?: string | null) => void }) {
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, iniciar] = useTransition();
  const obrigatorio = exigeMotivo(acao);
  const enviar = () =>
    iniciar(async () => {
      const r = await acoes.decidir({ pedidoId: item.id, acao, motivo }).catch((e: unknown) => ({ ok: false as const, erro: e instanceof Error ? e.message : "Não foi possível salvar." }));
      if (!r.ok) return setErro(r.erro);
      let m = `Pedido #${r.numero}: ${ROTULO_ACAO[acao].toLowerCase()} feito.`;
      if (acao === "pedir_documento") m = r.emailEnviado ? `Link enviado por e-mail ao cliente do pedido #${r.numero}.` : `Link do pedido #${r.numero} criado. Copie e mande ao cliente.`;
      if (r.efeito) m += ` ${plural(r.efeito.incluidos, "dado foi", "dados foram")} para a lista de bloqueio${r.efeito.reavaliados ? `; ${plural(r.efeito.reavaliados, "pedido ligado reavaliado", "pedidos ligados reavaliados")}${r.efeito.barrados ? `, ${plural(r.efeito.barrados, "barrado", "barrados")}` : ""}` : ""}.`;
      feito(m, r.link);
    });
  const titulo = item.status === "bloqueado" && acao === "recusar_bloquear" ? "Confirmar fraude e bloquear os dados" : ROTULO_ACAO[acao];
  return (
    <div role="dialog" aria-modal="true" aria-label={`${titulo} · pedido #${item.numero}`} className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onKeyDown={(e) => e.key === "Escape" && fechar()}>
      <div className="w-full max-w-md rounded-[22px] bg-white p-5 shadow-xl">
        <h2 className="text-lg font-bold">
          {titulo} · #{item.numero}
        </h2>
        <ul className="mt-3 space-y-1.5 text-sm text-ink-2">
          {efeitoDe(acao, item.status as StatusPedido).map((t) => (
            <li key={t} className="flex gap-2">
              <Icon name="chevronRight" className="mt-0.5 size-4 shrink-0 text-muted" />
              {t}
            </li>
          ))}
        </ul>
        <label className="mt-4 block text-sm font-semibold" htmlFor="motivo-decisao">
          Motivo {obrigatorio ? "" : <span className="font-normal text-muted">(opcional)</span>}
        </label>
        <textarea
          id="motivo-decisao"
          autoFocus
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          maxLength={300}
          rows={3}
          placeholder={acao === "aprovar" ? "Ex.: liguei para o cliente e confirmei a compra" : acao === "pedir_documento" ? "Ex.: primeira compra alta, entrega em outro estado" : "Ex.: documento não confere com o titular"}
          className="campo mt-1 w-full resize-none rounded-xl p-3 text-sm"
        />
        {erro && (
          <p className="mt-2 text-sm text-danger" role="alert">
            {erro}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Botao tom="ghost" onClick={fechar}>
            Cancelar
          </Botao>
          <Botao tom={acao === "recusar" || acao === "recusar_bloquear" ? "perigo" : "ink"} onClick={enviar} disabled={ocupado || (obrigatorio && motivo.trim().length < 3)}>
            <Icon name={ICONE[acao]} className="size-4" /> {ocupado ? "Salvando…" : titulo}
          </Botao>
        </div>
      </div>
    </div>
  );
}

/** Pedidos de documento do pedido: situação, link para copiar e as fotos (cada abertura é registrada). */
export function CartaoDocumentos({ documentos }: { documentos: DocumentoDoPedido[] }) {
  const [copiado, setCopiado] = useState("");
  if (!documentos.length) return null;
  const copiar = (link: string, id: string) =>
    navigator.clipboard.writeText(link).then(
      () => {
        setCopiado(id);
        setTimeout(() => setCopiado(""), 2500);
      },
      () => setCopiado(""),
    );
  return (
    <Card titulo="Documento com selfie">
      <ul className="space-y-3">
        {documentos.map((d) => (
          <li key={d.id} className={cn("rounded-2xl p-3 ring-1 ring-black/5", (d.status === "cancelado" || d.vencido) && "opacity-70")}>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Chip tom={d.status === "enviado" ? "warn" : d.status === "aprovado" ? "ok" : d.status === "recusado" ? "red" : "neutro"}>{d.vencido ? "Link vencido" : ROTULO_STATUS_DOCUMENTO[d.status]}</Chip>
              <span className="text-muted">
                Pedido por {d.solicitadoPor} em {dataHora(d.solicitadoEm)}
                {d.enviadoEm && ` · enviado em ${dataHora(d.enviadoEm)}`}
              </span>
            </div>
            {d.link && (
              <div className="mt-2 flex items-center gap-2">
                <input readOnly value={d.link} aria-label="Link para o cliente" className="campo h-9 min-w-0 flex-1 rounded-xl px-3 text-xs" onFocus={(e) => e.currentTarget.select()} />
                <Botao tom="ghost" tamanho="card" className="ring-1 ring-black/10" onClick={() => copiar(d.link!, d.id)}>
                  <Icon name={copiado === d.id ? "check" : "copy"} className="size-4" /> {copiado === d.id ? "Copiado" : "Copiar"}
                </Botao>
              </div>
            )}
            {d.link && <p className="mt-1 text-xs text-muted">Vale até {dataHora(d.expiraEm)}.</p>}
            {d.recebidos.length > 0 &&
              (d.apagado ? (
                <p className="mt-2 text-xs text-muted">Fotos apagadas pelo prazo de retenção.</p>
              ) : (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {FOTOS_DOCUMENTO.filter((f) => d.recebidos.includes(f)).map((f) => (
                    <a key={f} href={`/admin/antifraude/documento/${d.id}/${f}`} target="_blank" rel="noopener" className="group block overflow-hidden rounded-xl bg-snow ring-1 ring-black/5">
                      {/* eslint-disable-next-line @next/next/no-img-element -- foto privada, sem otimização nem cache */}
                      <img src={`/admin/antifraude/documento/${d.id}/${f}`} alt={ROTULO_FOTO[f]} className="aspect-[4/3] w-full object-cover transition group-hover:opacity-90" />
                      <span className="block px-2 py-1.5 text-xs font-semibold">{ROTULO_FOTO[f]}</span>
                    </a>
                  ))}
                </div>
              ))}
            {d.apagarEm && !d.apagado && d.recebidos.length > 0 && <p className="mt-2 text-xs text-muted">As fotos serão apagadas em {data(d.apagarEm)}. Cada abertura fica na auditoria.</p>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
