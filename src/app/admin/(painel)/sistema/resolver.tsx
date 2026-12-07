"use client";

import { useTransition } from "react";
import { marcarErroResolvido } from "@/modules/sistema/acoes";

export function BotaoResolvido({ id }: { id: string }) {
  const [pendente, iniciar] = useTransition();
  return (
    <button disabled={pendente} onClick={() => iniciar(() => marcarErroResolvido(id))} className="h-8 rounded-full bg-white px-3 text-xs font-semibold ring-1 ring-black/10 hover:ring-ink disabled:opacity-50">
      {pendente ? "Salvando…" : "Marcar como resolvido"}
    </button>
  );
}
