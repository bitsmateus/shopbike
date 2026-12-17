/*
 * Pedido da loja → venda na Bruning (POST /vendas) e leitura das respostas. Funções puras, com teste.
 * Formato: docs/bruning/API-Bruning-Sistemas.md e as respostas da Bruning (17/12/2026). Os valores vão
 * como texto "100.00" e o frete (outros_valores) como número, como no exemplo da própria Bruning. Dados pessoais vão só para o ERP (necessários para a nota fiscal), nunca para o log.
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
  obs: string;
  id_venda_site: string;
  tipo_frete: string;
  forma_pagto_site: string;
  qtdade_parcelas_site: string;
  outros_valores: number;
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

/** Nomes das formas de pagamento no JOB da Bruning (a venda casa pelo nome exato). */
export const FORMA_CARTAO_PADRAO = "CARTÃO DE CREDITO SITE";
export const FORMA_PIX_PADRAO = "PIX E DEPÓSITO BANCÁRIO";

/**
 * O POST da Bruning não tem campo de valor de desconto (só o tipo "D"/"A"). Então o desconto vai
 * dentro do preço dos itens: cada preço unitário cai na mesma proporção e a soma dos itens fecha
 * exatamente no valor pago sem o frete (`alvoCentavos`). O centavo que sobra do arredondamento vai
 * primeiro para os itens de quantidade 1; se ainda sobrar, uma linha é dividida em duas (mesmo
 * produto, preços que diferem em 1 centavo). Devolve null se o alvo for maior que a soma ou negativo.
 */
export function distribuirDesconto(itens: { qtd: number; precoUnitarioCentavos: number }[], alvoCentavos: number): { indice: number; qtd: number; precoUnitarioCentavos: number }[] | null {
  const soma = itens.reduce((s, i) => s + i.qtd * i.precoUnitarioCentavos, 0);
  if (alvoCentavos < 0 || alvoCentavos > soma) return null;
  if (alvoCentavos === soma || soma === 0) return itens.map((i, indice) => ({ indice, qtd: i.qtd, precoUnitarioCentavos: i.precoUnitarioCentavos }));
  const unit = itens.map((i) => Math.floor((i.precoUnitarioCentavos * alvoCentavos) / soma));
  let resto = alvoCentavos - itens.reduce((s, i, k) => s + i.qtd * unit[k], 0);
  // menor quantidade primeiro: o centavo fica num item de quantidade 1, como a Bruning sugeriu
  const ordem = itens.map((_, k) => k).sort((a, b) => itens[a].qtd - itens[b].qtd || a - b);
  for (const k of ordem) {
    if (!resto) break;
    const mais = Math.min(Math.floor(resto / itens[k].qtd), itens[k].precoUnitarioCentavos - unit[k]);
    unit[k] += mais;
    resto -= mais * itens[k].qtd;
  }
  const linhas = itens.map((i, indice) => ({ indice, qtd: i.qtd, precoUnitarioCentavos: unit[indice] }));
  if (resto) {
    // sobrou menos que a quantidade de algum item que ainda tem folga: divide essa linha
    const k = ordem.find((x) => itens[x].qtd > resto && unit[x] < itens[x].precoUnitarioCentavos);
    if (k === undefined) return null;
    linhas[k] = { indice: k, qtd: itens[k].qtd - resto, precoUnitarioCentavos: unit[k] };
    linhas.splice(k + 1, 0, { indice: k, qtd: resto, precoUnitarioCentavos: unit[k] + 1 });
  }
  return linhas;
}

/** Endereço de entrega no formato combinado com a Bruning: "ENTREGA: rua, número, bairro, cidade/UF, CEP". */
export function textoEntrega(e: EnderecoPedido, nomeCliente: string): string {
  const rua = `${e.logradouro}, ${e.numero}${e.complemento ? ` ${e.complemento}` : ""}`;
  const quem = e.destinatario && e.destinatario.trim() !== nomeCliente.trim() ? ` (receber: ${e.destinatario})` : "";
  return `ENTREGA: ${rua}, ${e.bairro}, ${e.cidade}/${e.uf}, CEP ${digitos(e.cep)}${quem}`;
}

/**
 * Monta a venda. Erro (em texto para o painel) se algum item não tiver código da Bruning: sem ele
 * a venda não baixa o estoque certo lá, e é preciso ligar o produto antes de reenviar.
 * Formato combinado com a Bruning em 17/12/2026 (docs/bruning/INTEGRACAO.md): desconto dentro do
 * preço dos itens, frete em `outros_valores`, entrega na `obs`, vendedor 80, sem `id_origem`.
 */
export function montarVenda(p: PedidoParaErp, o: { idRepresentante: string; formas?: { pix: string; cartao: string } }): { ok: true; venda: VendaBruning } | { ok: false; erro: string } {
  const semCodigo = p.itens.filter((i) => !i.codigoErp);
  if (semCodigo.length) return { ok: false, erro: `Item sem código da Bruning: ${semCodigo.map((i) => i.nome).join(", ")}. Ligue o produto à Bruning e reenvie.` };
  if (!p.itens.length) return { ok: false, erro: "Pedido sem itens." };
  // o que o cliente pagou pelos produtos: total menos o frete
  const alvo = p.totalCentavos - p.freteCentavos;
  const linhas = distribuirDesconto(p.itens, alvo);
  if (!linhas) return { ok: false, erro: `Os valores do pedido não fecham (itens ${reais(p.itens.reduce((s, i) => s + i.qtd * i.precoUnitarioCentavos, 0))}, pago sem frete ${reais(alvo)}). Confira o pedido.` };
  const { data, hora } = dataHoraLoja(p.pagoEm);
  const doc = digitos(p.contato.documento);
  // endereço do cliente (nota fiscal): o de cobrança, se houver; senão o de entrega
  const end = p.cobranca ?? p.entrega;
  const formas = o.formas ?? { pix: FORMA_PIX_PADRAO, cartao: FORMA_CARTAO_PADRAO };
  const desconto = p.subtotalCentavos - alvo;
  const obs = [
    `Pedido #${p.numero} do site`,
    p.cupomCodigo ? `cupom ${p.cupomCodigo}` : "",
    p.descontoPagamentoCentavos ? `desconto à vista R$ ${reais(p.descontoPagamentoCentavos)}` : "",
    p.descontoVendedorCentavos ? `desconto do vendedor R$ ${reais(p.descontoVendedorCentavos)}` : "",
    desconto > 0 ? `preços dos itens já com o desconto de R$ ${reais(desconto)}` : "",
    // a API não tem campo de entrega: vai na observação, como a Bruning pediu
    p.entrega ? textoEntrega(p.entrega, p.contato.nome) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    ok: true,
    venda: {
      dt_venda: data,
      hr_venda: hora,
      id_representante: o.idRepresentante,
      qtdade_itens: String(linhas.length),
      qtdade_unidades: String(linhas.reduce((s, i) => s + i.qtd, 0)),
      sub_total: reais(alvo),
      total_liquido: reais(alvo + p.freteCentavos),
      // só o tipo: o POST não tem campo de valor; o desconto já está nos itens
      tipo_desc_acresc_geral: "D",
      obs: obs.slice(0, 500),
      id_venda_site: String(p.numero),
      tipo_frete: p.freteNome.slice(0, 50),
      forma_pagto_site: p.formaPagamento === "cartao" ? formas.cartao : formas.pix,
      qtdade_parcelas_site: String(p.formaPagamento === "cartao" ? Math.max(1, p.parcelas) : 1),
      // número, como no exemplo da Bruning (os demais valores vão em texto)
      outros_valores: p.freteCentavos / 100,
      itens: linhas.map((l) => {
        const i = p.itens[l.indice];
        return {
          id_produto: i.codigoErp!,
          descricao_produto: (i.variacaoTexto ? `${i.nome} · ${i.variacaoTexto}` : i.nome).slice(0, 120),
          unidade_produto: i.unidade || "UN",
          qtdade: String(l.qtd),
          vlr_unitario: reais(l.precoUnitarioCentavos),
          vlr_total_item: reais(l.precoUnitarioCentavos * l.qtd),
        };
      }),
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
  enviado: "Na Bruning, aguardando finalizar",
  // EMITIDA na Bruning = venda finalizada no JOB (não quer dizer NF-e autorizada)
  emitida: "Finalizada na Bruning",
  cancelada: "Cancelada na Bruning",
  erro: "Erro no envio",
} as const;
export type SituacaoErp = keyof typeof ROTULO_SITUACAO_ERP;

/* ---------------------------------------------------------------- venda de teste */

/**
 * Venda de teste combinada com a Bruning (17/12/2026): um item de verdade, cliente de teste e a
 * observação abaixo; depois a loja cancela no JOB. Número na faixa 999.000.000+, longe dos pedidos reais.
 */
export const OBS_VENDA_TESTE = "TESTE DE INTEGRAÇÃO - NÃO FINALIZAR";
export const NUMERO_VENDA_TESTE = 999000001;
export const FAIXA_VENDA_TESTE = { min: 999000000, max: 999999999 } as const;

export type DadosVendaTeste = {
  numero: number;
  codigoErp: string;
  qtd: number;
  cliente: { nome: string; documento: string; fone: string };
  endereco: { cep: string; logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string };
  formaPagamento: "pix" | "cartao";
};

/** Monta a venda de teste igual a uma venda real (mesmo montarVenda), com a observação de teste na frente. */
export function montarVendaTeste(
  d: DadosVendaTeste,
  item: { nome: string; variacaoTexto: string; precoUnitarioCentavos: number; unidade: string },
  o: { idRepresentante: string; formas?: { pix: string; cartao: string }; agora: Date },
): { ok: true; venda: VendaBruning } | { ok: false; erro: string } {
  if (d.numero < FAIXA_VENDA_TESTE.min || d.numero > FAIXA_VENDA_TESTE.max) return { ok: false, erro: `O número da venda de teste vai de ${FAIXA_VENDA_TESTE.min} a ${FAIXA_VENDA_TESTE.max}.` };
  if (item.precoUnitarioCentavos <= 0) return { ok: false, erro: "O produto está sem preço na loja." };
  const end: EnderecoPedido = { destinatario: d.cliente.nome, ...d.endereco };
  const total = item.precoUnitarioCentavos * d.qtd;
  const m = montarVenda(
    {
      numero: d.numero,
      pagoEm: o.agora,
      contato: { nome: d.cliente.nome, documento: d.cliente.documento, email: "", whatsapp: d.cliente.fone },
      entrega: end,
      cobranca: null,
      freteNome: "Retirada na loja",
      freteCentavos: 0,
      subtotalCentavos: total,
      descontoCupomCentavos: 0,
      descontoPagamentoCentavos: 0,
      totalCentavos: total,
      cupomCodigo: null,
      formaPagamento: d.formaPagamento,
      parcelas: 1,
      itens: [{ codigoErp: d.codigoErp, ...item, qtd: d.qtd }],
    },
    o,
  );
  if (!m.ok) return m;
  return { ok: true, venda: { ...m.venda, obs: `${OBS_VENDA_TESTE} · ${m.venda.obs.replace(`Pedido #${d.numero} do site`, `Venda de teste ${d.numero}`)}`.slice(0, 500) } };
}
