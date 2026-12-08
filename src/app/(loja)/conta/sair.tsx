"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { sair } from "@/modules/clientes/acoes";

export function BotaoSair() {
  const router = useRouter();
  const [pendente, comecar] = useTransition();
  return (
    <button
      disabled={pendente}
      onClick={() =>
        comecar(async () => {
          await sair();
          router.replace("/conta");
          router.refresh();
        })
      }
      className="block w-full whitespace-nowrap rounded-full px-4 py-2 text-left text-sm font-semibold text-muted ring-1 ring-line hover:text-ink lg:ring-0 lg:hover:bg-snow"
    >
      {pendente ? "Saindo…" : "Sair"}
    </button>
  );
}
