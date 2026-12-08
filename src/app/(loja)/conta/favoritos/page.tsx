import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { meusFavoritos } from "@/modules/clientes/repositorio";
import { cardsPorIds } from "@/modules/loja/repositorio";
import { ProductCard } from "@/ui/loja/product-card";
import { AreaCliente, exigirCliente } from "../area";

export const metadata: Metadata = { title: "Favoritos", robots: { index: false } };

export default async function FavoritosPage() {
  await connection();
  const c = await exigirCliente("/conta/favoritos");
  // só os produtos que a loja mostra (inativo ou rascunho some da lista sem apagar o favorito)
  const cards = await cardsPorIds(await meusFavoritos(c.id));
  return (
    <AreaCliente c={c} atual="/conta/favoritos" titulo="Favoritos">
      {cards.length === 0 ? (
        <p className="rounded-3xl p-8 text-center text-sm text-muted ring-1 ring-line">
          Toque em “Favoritar” na página do produto para guardar aqui.{" "}
          <Link href="/" className="font-semibold text-ink underline">
            Ver a loja
          </Link>
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {cards.map((p) => (
            <ProductCard key={p.id} p={p} />
          ))}
        </div>
      )}
    </AreaCliente>
  );
}
