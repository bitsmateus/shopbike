import type { Metadata } from "next";
import { reais } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { AreaPrevia } from "@/ui/painel/fase";
import { Botao, Cabecalho, Card, Chip } from "@/ui/painel/ui";

export const metadata: Metadata = { title: "Afiliados" };

/* Valores em centavos. */
type Afiliado = { nome: string; codigo: string; comissao: string; cliques: number; vendas: number; valor: number; aPagar: number; status: "Ativo" | "Aguardando aprovação" };

// TODO(roteiro): afiliados ainda não têm tabela; a atribuição por ?ref= entra com cupons e promoções (Passo 25, docs/ROTEIRO.md)
const afiliados: Afiliado[] = [];

export default function AfiliadosPage() {
  const ativos = afiliados.filter((a) => a.status === "Ativo").length;
  const vendas = afiliados.reduce((s, a) => s + a.vendas, 0);
  const aPagar = afiliados.reduce((s, a) => s + a.aPagar, 0);
  return (
    <>
      <Cabecalho
        titulo="Afiliados"
        kpis={[
          { icon: "users", rotulo: "Afiliados ativos", valor: `${ativos}` },
          { icon: "cart", rotulo: "Vendas (mês)", valor: `${vendas}` },
          { icon: "card", rotulo: "Comissão a pagar", valor: reais(aPagar) },
        ]}
      />
      <AreaPrevia>
      <Card titulo="Afiliados" ferramentas={<Botao tom="ink"><Icon name="plus" className="size-4" /> Convidar afiliado</Botao>} className="overflow-hidden">
        <div className="-mx-5 overflow-x-auto">
          <table className="tabela min-w-[900px]">
            <thead>
              <tr>
                <th>Afiliado</th>
                <th>Link</th>
                <th>Comissão</th>
                <th className="text-right">Cliques</th>
                <th className="text-right">Vendas</th>
                <th className="text-right">Faturado</th>
                <th className="text-right">A pagar</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {afiliados.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-center text-muted">
                    Nenhum afiliado cadastrado.
                  </td>
                </tr>
              )}
              {afiliados.map((a) => (
                <tr key={a.codigo}>
                  <td className="font-semibold">{a.nome}</td>
                  <td className="font-mono text-xs">shopbike.com.br/?ref={a.codigo}</td>
                  <td>{a.comissao}</td>
                  <td className="text-right tabular">{a.cliques.toLocaleString("pt-BR")}</td>
                  <td className="text-right tabular">{a.vendas}</td>
                  <td className="text-right tabular">{reais(a.valor)}</td>
                  <td className="text-right font-bold tabular">{reais(a.aPagar)}</td>
                  <td>
                    <Chip tom={a.status === "Ativo" ? "ok" : "warn"}>{a.status}</Chip>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted">Comissão só é liberada depois do prazo de troca (7 dias após a entrega) e se o pedido não tiver chargeback.</p>
      </Card>
      </AreaPrevia>
    </>
  );
}
