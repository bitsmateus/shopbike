/*
 * Quais regras disparam num pedido, a partir dos fatos que o servidor levantou no banco.
 * Puro e com teste: o repositório só junta os fatos; a decisão mora aqui.
 * Regras de cartão, Pix, 3DS, IP e VPN ainda não têm sinal (REGRAS_PENDENTES em nota.ts).
 */
import { regrasDoEmail } from "./email";
import { REGRAS_PADRAO, type RegraRisco, type Sinal } from "./nota";
import { ROTULO_DADO, rotuloDado, type TipoDado } from "./vinculos";

/** Compra anterior conta como "sem problema" depois deste prazo pago: 30 dias (decisão de 10/12/2026). */
export const DIAS_CLIENTE_RECORRENTE = 30;

export type FatosRisco = {
  nome: string;
  email: string;
  totalCentavos: number;
  /** Dados do pedido que estão na lista de bloqueio. */
  bloqueados: { tipo: TipoDado; valor: string; motivo?: string | null }[];
  /** Quantos outros CPFs/CNPJs já usaram o endereço de entrega (retirada não conta). */
  outrosDocumentosNoEndereco: number;
  /** Pedidos anteriores pagos deste CPF/CNPJ (qualquer data). */
  comprasPagas: number;
  /** Desses, quantos foram pagos há mais de DIAS_CLIENTE_RECORRENTE dias. */
  comprasPagasAntigas: number;
};

const reais = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function detectarSinais(f: FatosRisco, regras: RegraRisco[] = REGRAS_PADRAO): Sinal[] {
  const s: Sinal[] = [];
  if (f.bloqueados.length)
    s.push({
      codigo: "lista_bloqueio",
      detalhe: f.bloqueados.map((b) => `${ROTULO_DADO[b.tipo]} ${rotuloDado(b.tipo, b.valor)}${b.motivo ? ` (${b.motivo})` : ""}`).join("; "),
    });
  if (f.outrosDocumentosNoEndereco > 0)
    s.push({ codigo: "endereco_compartilhado", detalhe: f.outrosDocumentosNoEndereco === 1 ? "Usado por outro CPF/CNPJ" : `Usado por outros ${f.outrosDocumentosNoEndereco} CPFs/CNPJs` });
  const limite = regras.find((r) => r.codigo === "primeira_compra_alta")?.parametro ?? 300_000;
  if (f.comprasPagas === 0 && f.totalCentavos > limite) s.push({ codigo: "primeira_compra_alta", detalhe: `${reais(f.totalCentavos)} na primeira compra (limite ${reais(limite)})` });
  for (const c of regrasDoEmail(f.email, f.nome)) s.push({ codigo: c });
  // desconto de cliente antigo não vale quando há dado bloqueado
  if (f.comprasPagasAntigas > 0 && !f.bloqueados.length)
    s.push({ codigo: "cliente_recorrente", detalhe: f.comprasPagasAntigas === 1 ? `1 compra paga há mais de ${DIAS_CLIENTE_RECORRENTE} dias` : `${f.comprasPagasAntigas} compras pagas há mais de ${DIAS_CLIENTE_RECORRENTE} dias` });
  return s;
}
