"use client";

import { useState, useTransition } from "react";
import { mudarMeusAlertasEmail } from "@/modules/alertas/acoes";
import { Interruptor } from "@/ui/painel/controles";
import { Chip } from "@/ui/painel/ui";

/** Alertas internos (Passo 24): o que o perfil recebe e se a pessoa quer por e-mail. */
export function MeusAlertas({ inicial, alertas }: { inicial: boolean; alertas: { rotulo: string; email: boolean }[] }) {
  const [ligado, setLigado] = useState(inicial);
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();

  function mudar(v: boolean) {
    setErro("");
    setLigado(v);
    iniciar(async () => {
      const r = await mudarMeusAlertasEmail(v).catch(() => ({
        ok: false as const,
        erro: "Não deu para salvar. Tente de novo.",
      }));
      if (!r.ok) {
        setLigado(!v);
        setErro(r.erro);
      }
    });
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3 border-b border-black/5 py-2.5 text-sm">
        <span className="font-semibold">Receber alertas por e-mail</span>
        <Interruptor ligado={ligado} onChange={(v) => !pendente && mudar(v)} rotulo="Receber alertas por e-mail" />
      </div>
      {alertas.length === 0 ? (
        <p className="py-2.5 text-sm text-muted">O seu perfil não recebe alertas.</p>
      ) : (
        <ul>
          {alertas.map((a) => (
            <li key={a.rotulo} className="flex items-center justify-between gap-3 border-b border-black/5 py-2.5 text-sm">
              {a.rotulo}
              <Chip tom={a.email && ligado ? "ok" : "apagado"}>{a.email && ligado ? "Sino e e-mail" : "Só no sino"}</Chip>
            </li>
          ))}
        </ul>
      )}
      {erro && (
        <p role="alert" className="mt-2 text-xs font-semibold text-danger">
          {erro}
        </p>
      )}
      <p className="mt-2 text-xs text-muted">Quais alertas vão por e-mail é decidido em Configurações › Notificações › Alertas internos.</p>
    </>
  );
}
