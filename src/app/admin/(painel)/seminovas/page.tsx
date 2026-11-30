import Link from "next/link";
import type { Metadata } from "next";
import { produtos } from "@/mock/catalogo";
import { reais } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { ProductArt } from "@/ui/product-art";
import { AreaPrevia } from "@/ui/painel/fase";
import { Botao, Cabecalho, Card } from "@/ui/painel/ui";
import { AvaliacoesUsadas } from "./avaliacoes";

export const metadata: Metadata = { title: "Seminovas e bike na troca" };

export default function SeminovasPage() {
  const seminovas = produtos.filter((p) => p.categoria === "seminovas");
  return (
    <>
      <Cabecalho
        titulo="Seminovas e bike na troca"
        kpis={[
          { icon: "bike", rotulo: "Seminovas à venda", valor: "81" },
          { icon: "sync", rotulo: "Avaliações abertas", valor: "2" },
          { icon: "card", rotulo: "Crédito concedido (mês)", valor: "R$ 2.900" },
        ]}
      />
      <AreaPrevia>
      <div className="grid gap-4 xl:grid-cols-[1fr_1.2fr]">
        <Card
          titulo="À venda"
          ferramentas={
            <>
              <Link href="/admin/catalogo" className="inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-[13px] font-semibold hover:bg-snow">
                Ver todas (81) <Icon name="chevronRight" className="size-3.5" />
              </Link>
              <Botao tom="ghost" tamanho="card">
                <Icon name="plus" className="size-4" /> Cadastrar seminova
              </Botao>
            </>
          }
        >
          <ul className="space-y-2">
            {seminovas.map((p) => (
              <li key={p.id}>
                <Link href={`/admin/catalogo/${p.id}`} className="tile flex items-center gap-3 p-3 hover:bg-white">
                  <ProductArt kind={p.art} color={p.cores[0].hex} className="size-14" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{p.nome}</span>
                    <span className="text-xs text-muted">
                      Estado {p.seminova?.estado.toLowerCase()} · laudo ok · {p.qualidade.fotos} {p.qualidade.fotos === 1 ? "foto" : "fotos"}
                    </span>
                  </span>
                  <span className="font-bold tabular">{reais(p.preco)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <AvaliacoesUsadas />
      </div>
      </AreaPrevia>
    </>
  );
}
