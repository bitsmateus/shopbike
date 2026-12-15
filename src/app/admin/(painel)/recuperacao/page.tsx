import type { Metadata } from "next";
import { connection } from "next/server";
import { reais, reaisCurto } from "@/lib/format";
import { exigirUsuario } from "@/modules/auth";
import { CARRINHO_ESPERA_HORAS, INFO_EVENTO, PIX_LEMBRETE_MINUTOS, RECUPERADO_DIAS } from "@/modules/notificacoes";
import { obterConfigNotificacoes, recuperacoes, type LinhaRecuperacao } from "@/modules/notificacoes/repositorio";
import { Icon, type IconName } from "@/ui/icons";
import { Cabecalho, Card, Chip, Vazio } from "@/ui/painel/ui";

export const metadata: Metadata = { title: "Recuperação de vendas" };

const TIPO: Record<LinhaRecuperacao["tipo"], { texto: string; icone: IconName }> = {
  pix: { texto: "Pix não pago", icone: "pix" },
  expirado: { texto: "Pedido cancelado", icone: "close" },
  carrinho: { texto: "Carrinho", icone: "cart" },
};
const dataHora = (d: string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/*
 * Recuperação de vendas (Passo 24): lembretes por e-mail dos últimos 30 dias (Pix não pago, pedido cancelado
 * sem pagamento e carrinho abandonado) e quantos viraram venda. O WhatsApp da NX entra depois.
 */
export default async function RecuperacaoPage() {
  await connection();
  await exigirUsuario();
  const [{ linhas, resumo }, cfg] = await Promise.all([recuperacoes(), obterConfigNotificacoes()]);
  const pct = resumo.lembretes ? Math.round((resumo.recuperados / resumo.lembretes) * 100) : 0;
  const regua: [string, string, string, boolean][] = [
    [`${PIX_LEMBRETE_MINUTOS} min`, "Pix gerado e não pago", "E-mail com o link para pagar", cfg.email.pix_lembrete],
    ["No prazo", "Pedido cancelado sem pagamento", "E-mail avisando e chamando de volta à loja", cfg.email.pedido_expirado],
    [`${CARRINHO_ESPERA_HORAS} h`, "Carrinho abandonado", "E-mail com os itens e o link do carrinho", cfg.email.carrinho_abandonado],
  ];
  return (
    <>
      <Cabecalho
        titulo="Recuperação de vendas"
        kpis={[
          { icon: "send", rotulo: "Lembretes (30 dias)", valor: `${resumo.lembretes}` },
          { icon: "check", rotulo: "Recuperados", valor: `${resumo.recuperados} · ${pct}%` },
          { icon: "chart", rotulo: "Valor recuperado", valor: reaisCurto(resumo.valorCentavos) },
        ]}
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <Card titulo="Lembretes dos últimos 30 dias" className="overflow-hidden">
          {linhas.length === 0 ? (
            <Vazio icone="cart" titulo="Nenhum lembrete ainda" texto="Pix não pagos, pedidos cancelados sem pagamento e carrinhos abandonados aparecem aqui quando o lembrete sair." />
          ) : (
            <div className="-mx-5 overflow-x-auto">
              <table className="tabela min-w-[680px]">
                <thead>
                  <tr>
                    <th>Tipo</th>
                    <th>Cliente</th>
                    <th>Pedido</th>
                    <th>Quando</th>
                    <th>Situação</th>
                    <th className="text-right">Venda</th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Chip tom={r.tipo === "pix" ? "ok" : "neutro"}>
                          <Icon name={TIPO[r.tipo].icone} className="size-3" /> {TIPO[r.tipo].texto}
                        </Chip>
                      </td>
                      <td className="font-semibold">{r.cliente}</td>
                      <td className="tabular">{r.numero ? `#${r.numero}` : "—"}</td>
                      <td className="text-muted tabular">{dataHora(r.quando)}</td>
                      <td>
                        {r.status !== "enviado" ? (
                          <Chip tom={r.status === "erro" ? "red" : "apagado"}>{r.status === "erro" ? "Não enviado" : r.status === "bloqueado" ? "Retido (homologação)" : "Enviando"}</Chip>
                        ) : r.recuperado ? (
                          <Chip tom="ok">Recuperado</Chip>
                        ) : (
                          <Chip tom="info">E-mail enviado</Chip>
                        )}
                      </td>
                      <td className="text-right font-semibold tabular">{r.status === "enviado" && r.valorCentavos !== null ? reais(r.valorCentavos) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <div className="space-y-4">
          <Card titulo="Régua de lembretes">
            <ol className="relative space-y-4 border-l border-black/10 pl-5 text-sm">
              {regua.map(([q, ev, msg, ligado]) => (
                <li key={ev} className="relative">
                  <span className="absolute top-1 -left-[25px] size-2.5 rounded-full bg-ink ring-4 ring-white" />
                  <p className="font-semibold">
                    {q} · {ev} {!ligado && <Chip tom="apagado">Desligado</Chip>}
                  </p>
                  <p className="text-muted">{msg}</p>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-xs text-muted">
              {INFO_EVENTO.carrinho_abandonado.quando}. Recuperado = pedido pago em até {RECUPERADO_DIAS} dias depois do lembrete. Liga e desliga em Configurações › Notificações. O WhatsApp da NX entra quando os templates forem aprovados.
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}
