"use client";

import { useState, useTransition } from "react";
import { LIMITE_TEXTO, type Evento, type TextosAviso } from "@/modules/notificacoes";
import { salvarTextosAviso } from "@/modules/notificacoes/acoes";
import { useAviso } from "@/ui/painel/controles";
import { Botao, CampoPainel } from "@/ui/painel/ui";

type Padrao = { assunto: string; titulo: string; botao: string };

/**
 * Textos editáveis de um aviso. Vazio = texto padrão (aparece como exemplo no campo).
 * Itens, total, rastreio e prazo continuam automáticos. Use a chave `evento` no pai para recomeçar ao trocar de aviso.
 */
export function TextosDoAviso({ evento, rotulo, textos, padrao }: { evento: Evento; rotulo: string; textos: TextosAviso; padrao: Padrao }) {
  const inicial = { assunto: textos.assunto ?? "", titulo: textos.titulo ?? "", botao: textos.botao ?? "", extra: textos.extra ?? "" };
  const [v, setV] = useState(inicial);
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const { avisar, aviso } = useAviso();
  const mudou = JSON.stringify(v) !== JSON.stringify(inicial);
  const personalizado = Object.values(inicial).some(Boolean);

  function salvar(dados: typeof v, msg: string) {
    setErro("");
    iniciar(async () => {
      const r = await salvarTextosAviso({ evento, ...dados });
      if (!r.ok) {
        setErro(r.erro);
        return;
      }
      setV(dados);
      avisar(msg);
    });
  }

  const campo = (k: keyof typeof v) => ({
    value: v[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((x) => ({ ...x, [k]: e.target.value })),
    maxLength: LIMITE_TEXTO[k],
  });

  return (
    <form
      className="mt-4 grid gap-3 border-t border-black/5 pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        salvar(v, `Texto do e-mail "${rotulo}" salvo`);
      }}
    >
      <p className="text-sm font-semibold">Personalizar o texto</p>
      <CampoPainel label="Assunto" {...campo("assunto")} placeholder={padrao.assunto} />
      <CampoPainel label="Título" {...campo("titulo")} placeholder={padrao.titulo} />
      {padrao.botao && <CampoPainel label="Texto do botão" {...campo("botao")} placeholder={padrao.botao} />}
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-ink-2">Mensagem da loja</span>
        <textarea
          {...campo("extra")}
          placeholder="Opcional. Entra depois do texto automático. Ex.: Qualquer dúvida, chame no WhatsApp (48) 3632-2030."
          className="campo h-24 w-full resize-y rounded-xl bg-white p-3 text-sm"
        />
      </label>
      <p className="text-xs text-muted">
        Vazio = texto padrão. Use {"{nome}"} para o primeiro nome do cliente e {"{numero}"} para o número do pedido. Itens, valores, rastreio e prazos continuam automáticos.
      </p>
      {erro && (
        <p role="alert" className="rounded-[var(--radius-tile)] bg-danger-50 px-3 py-2.5 text-sm font-semibold text-danger">
          {erro}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Botao type="submit" tamanho="card" disabled={!mudou || pendente}>
          {pendente ? "Salvando…" : "Salvar texto"}
        </Botao>
        {personalizado && (
          <Botao type="button" tom="ghost" tamanho="card" disabled={pendente} onClick={() => salvar({ assunto: "", titulo: "", botao: "", extra: "" }, `E-mail "${rotulo}" voltou ao texto padrão`)}>
            Voltar ao padrão
          </Botao>
        )}
      </div>
      {aviso}
    </form>
  );
}
