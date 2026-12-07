import type { Metadata } from "next";
import { reais, reaisCurto } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { AreaPrevia } from "@/ui/painel/fase";
import { Botao, Cabecalho, Card, Chip, Vazio } from "@/ui/painel/ui";

export const metadata: Metadata = { title: "Vendedores e metas" };

/* Valores em centavos; conversão em %. */
type Vendedor = { nome: string; vendas: number; meta: number; pedidos: number; links: number; conversao: number; comissao: number };

// TODO(roteiro): vendas por vendedor lendo o banco com o link de pagamento do vendedor (Passo 25, docs/ROTEIRO.md)
const vendedores: Vendedor[] = [];
const pct = (parte: number, todo: number) => (todo > 0 ? Math.round((parte / todo) * 100) : 0);

export default function VendedoresPage() {
  const vendas = vendedores.reduce((s, v) => s + v.vendas, 0);
  const meta = vendedores.reduce((s, v) => s + v.meta, 0);
  const comissao = vendedores.reduce((s, v) => s + v.comissao, 0);
  const comComissao = vendedores.filter((v) => v.comissao > 0);
  return (
    <>
      <Cabecalho
        titulo="Vendedores e metas"
        kpis={[
          { icon: "users", rotulo: "Vendas da equipe (mês)", valor: reaisCurto(vendas) },
          { icon: "chart", rotulo: "Meta da loja", valor: meta > 0 ? `${pct(vendas, meta)}%` : "—" },
          { icon: "card", rotulo: "Comissão prevista", valor: reais(comissao) },
        ]}
      />
      <AreaPrevia>
      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card titulo="Ranking do mês" ferramentas={<Botao tom="ghost">Mês atual ▾</Botao>}>
          {vendedores.length === 0 && <Vazio icone="users" titulo="Nenhuma venda de vendedor no mês" texto="O ranking aparece quando houver vendas por link, cupom ou indicação do vendedor." />}
          <ol className="space-y-3">
            {vendedores.map((v, i) => {
              const p = pct(v.vendas, v.meta);
              return (
                <li key={v.nome} className="tile p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="grid size-8 place-items-center rounded-full bg-ink text-sm font-bold text-white">{i + 1}</span>
                    <span className="flex-1 text-lg font-bold">{v.nome}</span>
                    <span className="text-sm text-muted">
                      {v.pedidos} pedidos · {v.links} links · conversão {v.conversao}%
                    </span>
                  </div>
                  <div className="mt-3 flex items-center gap-3">
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-black/5">
                      <div className={`h-full rounded-full ${p >= 100 ? "bg-ok" : "bg-ink"}`} style={{ width: `${Math.min(100, p)}%` }} />
                    </div>
                    <span className="w-44 text-right text-sm tabular">
                      <strong>{reaisCurto(v.vendas)}</strong> de {reaisCurto(v.meta)}
                    </span>
                    <Chip tom={p >= 100 ? "ok" : "neutro"}>{p}%</Chip>
                  </div>
                </li>
              );
            })}
          </ol>
        </Card>
        <div className="space-y-4">
          <Card titulo="Comissão do mês" className="overflow-hidden">
            <div className="-mx-5 overflow-x-auto">
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Vendedor</th>
                    <th className="text-right">Base</th>
                    <th className="text-right">Comissão</th>
                  </tr>
                </thead>
                <tbody>
                  {comComissao.length === 0 && (
                    <tr>
                      <td colSpan={3} className="text-center text-muted">
                        Nenhuma comissão no mês.
                      </td>
                    </tr>
                  )}
                  {comComissao.map((v) => (
                      <tr key={v.nome}>
                        <td className="font-semibold">{v.nome}</td>
                        <td className="text-right tabular">{reais(v.vendas)}</td>
                        <td className="text-right font-bold tabular">{reais(v.comissao)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <Botao tom="ghost" className="mt-3">
              <Icon name="arrowDown" className="size-4" /> Exportar fechamento
            </Botao>
          </Card>
          <Card titulo="Regras de comissão">
            <ul className="space-y-2 text-sm">
              {[
                ["Bicicletas", "3%"],
                ["Peças e acessórios", "5%"],
                ["Seminovas", "2%"],
                ["Venda com desconto acima de 3%", "comissão −1 p.p."],
              ].map(([k, v]) => (
                <li key={k} className="flex justify-between border-b border-black/5 pb-2">
                  <span>{k}</span>
                  <span className="font-bold">{v}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted">Regras reais a confirmar com a loja. A venda é atribuída por link de pagamento, cupom do vendedor ou indicação no pedido.</p>
          </Card>
        </div>
      </div>
      </AreaPrevia>
    </>
  );
}
