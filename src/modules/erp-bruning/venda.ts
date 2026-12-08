/*
 * Pedido da loja → venda na Bruning (POST /vendas) e leitura das respostas. Funções puras, com teste.
 * Formato: docs/bruning/API-Bruning-Sistemas.md. Os números vão como texto "100.00", como no exemplo
 * da própria Bruning. Dados pessoais vão só para o ERP (necessários para a nota fiscal), nunca para o log.
 */
import type { ContatoPedido, EnderecoPedido } from "@/db/schema";

export type PedidoParaErp = {
  numero: number;
  pagoEm: Date;
  contato: ContatoPedido;
  entrega: EnderecoPedido | null;
  cobranca: EnderecoPedido | null;
  freteNome: string;
  freteCentavos: number;
  subtotalCentavos: number;
  descontoCupomCentavos: number;
  /** desconto do vendedor no link de pagamento (Passo 25) */
  descontoVendedorCentavos?: number;
  descontoPagamentoCentavos: number;
  totalCentavos: number;
  cupomCodigo: string | null;
  formaPagamento: "pix" | "cartao";
  parcelas: number;
  itens: { codigoErp: string | null; nome: string; variacaoTexto: string; qtd: number; precoUnitarioCentavos: number; unidade: string }[];
};

export type VendaBruning = {
  dt_venda: string;
  hr_venda: string;
  id_representante: string;
  qtdade_itens: string;
  qtdade_unidades: string;
  sub_total: string;
  total_liquido: string;
  tipo_desc_acresc_geral: string;
  vlr_desc_acresc_geral: string;
  obs: string;
  id_venda_site: string;
  tipo_frete: string;
  forma_pagto_site: string;
  qtdade_parcelas_site: string;
  outros_valores: string;
  id_origem?: string;
  itens: { id_produto: string; descricao_produto: string; unidade_produto: string; qtdade: string; vlr_unitario: string; vlr_total_item: string }[];
  cliente: {
    descricao: string;
    fantasia: string;
    tipo: "F" | "J";
    cpf_cnpj: string;
    rg_num: string;
    endereco: string;
    cep: string;
    bairro: string;
    uf: string;
    cidade: string;
    fone: string;
    complemento: string;
    numero: string;
  }[];
};

const reais = (c: number) => (c / 100).toFixed(2);
const digitos = (s: string) => s.replace(/\D/g, "");

/** Data e hora no fuso da loja (America/Sao_Paulo), nos formatos da Bruning. */
export function dataHoraLoja(d: Date): { data: string; hora: string } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return { data: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}:${p.second}` };
}

export const ROTULO_FORMA_ERP = { pix: "Pix", cartao: "Cartão de crédito" } as const;

/**
 * Monta a venda. Erro (em texto para o painel) se algum item não tiver código da Bruning: sem ele
 * a venda não baixa o estoque certo lá, e é preciso ligar o produto antes de reenviar.
 */
export function montarVenda(p: PedidoParaErp, o: { idRepresentante: string; idOrigem?: string | null }): { ok: true; venda: VendaBruning } | { ok: false; erro: string } {
  const semCodigo = p.itens.filter((i) => !i.codigoErp);
  if (semCodigo.length) return { ok: false, erro: `Item sem código da Bruning: ${semCodigo.map((i) => i.nome).join(", ")}. Ligue o produto à Bruning e reenvie.` };
  if (!p.itens.length) return { ok: false, erro: "Pedido sem itens." };
  const { data, hora } = dataHoraLoja(p.pagoEm);
  const doc = digitos(p.contato.documento);
  // endereço do cliente (nota fiscal): o de cobrança, se houver; senão o de entrega
  const end = p.cobranca ?? p.entrega;
  const entregaDiferente = p.entrega && p.cobranca && JSON.stringify(p.entrega) !== JSON.stringify(p.cobranca);
  const desconto = p.descontoCupomCentavos + p.descontoPagamentoCentavos + (p.descontoVendedorCentavos ?? 0);
  const obs = [
    `Pedido #${p.numero} do site`,
    p.cupomCodigo ? `cupom ${p.cupomCodigo}` : "",
    p.descontoPagamentoCentavos ? `desconto à vista R$ ${reais(p.descontoPagamentoCentavos)}` : "",
    p.descontoVendedorCentavos ? `desconto do vendedor R$ ${reais(p.descontoVendedorCentavos)}` : "",
    // a API não tem campo de entrega: quando é outro endereço, vai na observação
    entregaDiferente && p.entrega ? `Entregar a ${p.entrega.destinatario}: ${p.entrega.logradouro}, ${p.entrega.numero}${p.entrega.complemento ? ` ${p.entrega.complemento}` : ""}, ${p.entrega.bairro}, ${p.entrega.cidade}/${p.entrega.uf}, CEP ${p.entrega.cep}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    ok: true,
    venda: {
      dt_venda: data,
      hr_venda: hora,
      id_representante: o.idRepresentante,
      qtdade_itens: String(p.itens.length),
      qtdade_unidades: String(p.itens.reduce((s, i) => s + i.qtd, 0)),
      sub_total: reais(p.subtotalCentavos),
      total_liquido: reais(p.totalCentavos),
      // TODO(confirmar): a documentação chama de "tipo" (D/A na consulta) mas o exemplo manda "0.00". Mandamos o tipo e o valor.
      tipo_desc_acresc_geral: "D",
      vlr_desc_acresc_geral: reais(desconto),
      obs: obs.slice(0, 500),
      id_venda_site: String(p.numero),
      tipo_frete: p.freteNome,
      forma_pagto_site: ROTULO_FORMA_ERP[p.formaPagamento],
      qtdade_parcelas_site: String(p.parcelas),
      outros_valores: reais(p.freteCentavos),
      ...(o.idOrigem ? { id_origem: o.idOrigem } : {}),
      itens: p.itens.map((i) => ({
        id_produto: i.codigoErp!,
        descricao_produto: (i.variacaoTexto ? `${i.nome} · ${i.variacaoTexto}` : i.nome).slice(0, 120),
        unidade_produto: i.unidade || "UN",
        qtdade: String(i.qtd),
        vlr_unitario: reais(i.precoUnitarioCentavos),
        vlr_total_item: reais(i.precoUnitarioCentavos * i.qtd),
      })),
      cliente: [
        {
          descricao: p.contato.nome,
          fantasia: p.contato.nome,
          tipo: doc.length === 14 ? "J" : "F",
          cpf_cnpj: doc,
          rg_num: "",
          endereco: end?.logradouro ?? "",
          cep: digitos(end?.cep ?? ""),
          bairro: end?.bairro ?? "",
          uf: end?.uf ?? "",
          cidade: end?.cidade ?? "",
          fone: digitos(p.contato.whatsapp),
          complemento: end?.complemento ?? "",
          numero: end?.numero ?? "",
        },
      ],
    },
  };
}

/**
 * Resposta do POST. A Bruning responde 200 com { statusCode, body } (às vezes o body vem como texto
 * solto). Aceita só se nenhum dos dois status for de erro e o texto não falar em erro.
 */
export function lerRespostaEnvio(status: number, corpo: string): { ok: boolean; mensagem: string } {
  let interno: number | null = null;
  let mensagem = corpo.trim();
  try {
    const j = JSON.parse(corpo) as unknown;
    if (j && typeof j === "object" && !Array.isArray(j)) {
      const o = j as Record<string, unknown>;
      if (typeof o.statusCode === "number") interno = o.statusCode;
      const b = o.body ?? o.message ?? o.mensagem ?? o.erro ?? o.error;
      if (b !== undefined) mensagem = typeof b === "string" ? b : JSON.stringify(b);
    } else if (typeof j === "string") mensagem = j;
  } catch {
    /* texto solto */
  }
  mensagem = mensagem.slice(0, 300) || `HTTP ${status}`;
  const falhou = status < 200 || status >= 300 || (interno !== null && (interno < 200 || interno >= 300)) || /erro|error|inv[aá]lid|falh|n[aã]o (foi|pode)/i.test(mensagem);
  return { ok: !falhou, mensagem };
}

export type SituacaoBruning = "ABERTA" | "CANCELADA" | "EMITIDA" | string;
export type VendaConsultada = { idVenda: string; situacao: SituacaoBruning; totalCentavos: number | null };

/** Resposta do GET /vendas: lista de { "Venda_180": {...} } (ou a venda direto). */
export function lerVendas(json: unknown): VendaConsultada[] {
  const lista = Array.isArray(json) ? json : json && typeof json === "object" ? [json] : [];
  const out: VendaConsultada[] = [];
  for (const x of lista) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const vendas = "id_venda" in o ? [o] : Object.values(o).filter((v): v is Record<string, unknown> => Boolean(v) && typeof v === "object");
    for (const v of vendas) {
      const id = v.id_venda;
      if (id === undefined || id === null || id === "") continue;
      const total = typeof v.total_liquido === "number" ? Math.round(v.total_liquido * 100) : null;
      out.push({ idVenda: String(id), situacao: String(v.situacao ?? "").toUpperCase(), totalCentavos: total });
    }
  }
  return out;
}

/** Espera até a próxima tentativa depois de um erro: 2, 4, 8, 16 min... até 1 h. Depois de 5, para. */
export const MAX_TENTATIVAS_AUTOMATICAS = 5;
export function proximaTentativa(tentativas: number, agora: Date): Date | null {
  if (tentativas >= MAX_TENTATIVAS_AUTOMATICAS) return null;
  return new Date(agora.getTime() + Math.min(60, 2 ** tentativas) * 60_000);
}

export const ROTULO_SITUACAO_ERP = {
  pendente: "Na fila para a Bruning",
  enviado: "Na Bruning, aguardando nota",
  emitida: "Nota fiscal emitida",
  cancelada: "Cancelada na Bruning",
  erro: "Erro no envio",
} as const;
export type SituacaoErp = keyof typeof ROTULO_SITUACAO_ERP;
