import type { Metadata } from "next";
import { connection } from "next/server";
import { exigirUsuario, pode } from "@/modules/auth";
import { simulacaoLiberada, STATUS_PEDIDO, type StatusPedido } from "@/modules/pedidos";
import { listarPedidos, resumoPedidos } from "@/modules/pedidos/repositorio";
import { numero, reaisCurto } from "@/lib/format";
import { Cabecalho } from "@/ui/painel/ui";
import { ListaPedidos } from "./pedidos";

export const metadata: Metadata = { title: "Pedidos" };

type Props = { searchParams: Promise<{ status?: string; q?: string; pedido?: string }> };

/*
 * Pedidos da loja nova (Passo 16): lista, detalhe e cancelamento (devolve a reserva).
 * A operação completa (próxima ação, filtros por canal/período, lote, abas) vem no Passo 22.
 */
export default async function PedidosPage({ searchParams }: Props) {
  await connection();
  const u = await exigirUsuario();
  const sp = await searchParams;
  const status = (STATUS_PEDIDO as readonly string[]).includes(sp.status ?? "") ? (sp.status as StatusPedido) : "todos";
  const q = (sp.q ?? "").slice(0, 80);
  const [lista, resumo] = await Promise.all([listarPedidos({ status, busca: q }), resumoPedidos()]);
  const aberto = sp.pedido && /^\d+$/.test(sp.pedido) ? lista.find((p) => String(p.numero) === sp.pedido)?.id : undefined;
  return (
    <>
      <Cabecalho
        titulo="Pedidos"
        kpis={[
          { icon: "doc", rotulo: "Hoje", valor: `${numero(resumo.hoje)} pedidos` },
          { icon: "clock", rotulo: "Aguardando pagamento", valor: `${numero(resumo.aguardando)}` },
          { icon: "check", rotulo: "Pagos (30 dias)", valor: reaisCurto(resumo.pagos30d) },
        ]}
      />
      <ListaPedidos lista={lista} status={status} q={q} abrir={aberto} podeAlterar={pode(u.permissoes, "pedidos.alterar")} podeEstornar={pode(u.permissoes, "pagamentos.estornar")} simular={simulacaoLiberada(process.env)} />
    </>
  );
}
