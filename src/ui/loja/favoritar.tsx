"use client";

/* Coração da página do produto (Passo 23a). Sem login, leva para entrar e volta ao produto. */
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "@/lib/format";
import { estadoFavorito, favoritar } from "@/modules/clientes/acoes";
import { Icon } from "@/ui/icons";

export function Favoritar({ produtoId }: { produtoId: string }) {
  const router = useRouter();
  const caminho = usePathname();
  const [fav, setFav] = useState<boolean | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    void estadoFavorito(produtoId).then(setFav).catch(() => setFav(null));
  }, [produtoId]);
  return (
    <button
      aria-pressed={!!fav}
      disabled={ocupado}
      onClick={async () => {
        setOcupado(true);
        const r = await favoritar(produtoId).catch(() => null);
        setOcupado(false);
        if (!r) return;
        if (!r.ok) return router.push(`/conta?voltar=${encodeURIComponent(caminho)}`);
        setFav(r.favorito);
      }}
      className="flex h-12 w-full items-center justify-center gap-2 rounded-full font-semibold ring-1 ring-line-2 transition hover:ring-ink"
    >
      <Icon name="heart" className={cn("size-5", fav && "fill-red text-red")} /> {fav ? "Nos seus favoritos" : "Favoritar"}
    </button>
  );
}
