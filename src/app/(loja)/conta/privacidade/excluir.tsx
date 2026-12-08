"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { pedirExclusao } from "@/modules/clientes/acoes";

export function PedirExclusao({ pendenteDesde }: { pendenteDesde: string | null }) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  if (pendenteDesde)
    return (
      <p role="status" className="mt-4 rounded-2xl bg-warn-50 p-4 text-sm text-warn">
        Pedido de exclusão recebido em {new Date(pendenteDesde).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}. A equipe conclui em até 15 dias.
      </p>
    );
  return (
    <button
      disabled={ocupado}
      className="mt-4 inline-flex h-11 items-center rounded-full px-5 font-semibold text-red ring-1 ring-red hover:bg-red-50 disabled:opacity-60"
      onClick={async () => {
        if (!confirm("Pedir a exclusão da sua conta? Depois de concluída, não dá para desfazer.")) return;
        setOcupado(true);
        await pedirExclusao();
        setOcupado(false);
        router.refresh();
      }}
    >
      {ocupado ? "Enviando…" : "Pedir exclusão"}
    </button>
  );
}
