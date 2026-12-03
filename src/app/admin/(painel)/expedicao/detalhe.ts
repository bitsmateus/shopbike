/*
 * Ficha completa de um pedido da expedição (cliente, entrega, itens, pagamento, nota).
 * Etapa 0: junta os pedidos e clientes fictícios; o que não existe neles vem da tabela abaixo.
 * TODO(etapa1): uma consulta só no Postgres (pedido + cliente + endereço + nota + rastreio).
 */
import { pedidos } from "@/mock/operacao";
import { clientes } from "@/mock/painel";

export type FichaPedido = {
  numero: string;
  data: string;
  canal: string;
  vendedor?: string;
  cliente: {
    nome: string;
    tipo: "PF" | "PJ";
    doc: string;
    email: string;
    tel: string;
    grupo: string;
    desde: string;
    pedidos: number;
    totalGasto: number;
    marketing: boolean;
    perfilId?: string;
  };
  entrega: { destinatario: string; endereco: string; bairro: string; cidade: string; uf: string; cep: string; referencia?: string };
  itens: { nome: string; sku: string; qtd: number; preco: number }[];
  pagamento: { forma: string; parcelas: number; detalhe?: string };
  frete: number;
  total: number;
  nf?: string;
  observacao?: string;
};

/** Endereços e dados que não estão nos pedidos fictícios. */
const COMPLEMENTO: Record<string, Partial<FichaPedido> & { endereco: Omit<FichaPedido["entrega"], "destinatario">; itens?: FichaPedido["itens"] }> = {
  "48213": { endereco: { endereco: "Rua Lauro Müller, 1234, ap. 302", bairro: "Centro", cidade: "Tubarão", uf: "SC", cep: "88701-100" } },
  "48207": { endereco: { endereco: "Av. Getúlio Vargas, 880", bairro: "Centro", cidade: "Imbituba", uf: "SC", cep: "88780-000" } },
  "48209": { endereco: { endereco: "Rua Henrique Lage, 455", bairro: "Centro", cidade: "Criciúma", uf: "SC", cep: "88801-010" } },
  "48208": { endereco: { endereco: "Rua Bocaiúva, 2100, bloco B", bairro: "Centro", cidade: "Florianópolis", uf: "SC", cep: "88015-530", referencia: "Portaria 24 h" } },
  "48202": {
    data: "2026-11-24T09:40:00-03:00",
    canal: "Painel (B2B)",
    vendedor: "Diego",
    endereco: { endereco: "Av. Centenário, 3120, galpão 2", bairro: "Centro", cidade: "Criciúma", uf: "SC", cep: "88802-001", referencia: "Recebimento seg a sex, 8h às 17h" },
    itens: [
      { nome: "Pneu Pirelli Scorpion XC RC 29x2.2", sku: "PRXC-29-PRE", qtd: 4, preco: 39_900 },
      { nome: "Corrente Sram GX Eagle 12v", sku: "SRGX-126-PRE", qtd: 2, preco: 32_900 },
    ],
    pagamento: { forma: "Boleto", parcelas: 1, detalhe: "28 dias (lojista)" },
    frete: 6_900,
    observacao: "Pedido de lojista: conferir quantidades antes de embalar.",
  },
  "48203": {
    data: "2026-11-24T19:12:00-03:00",
    canal: "Site",
    endereco: { endereco: "Rua Padre Anchieta, 210", bairro: "Mercês", cidade: "Curitiba", uf: "PR", cep: "80410-030" },
    itens: [{ nome: "Cassete Shimano Deore M6100 12v 10-51", sku: "SHM6100-10-51-GRA", qtd: 1, preco: 64_900 }],
    pagamento: { forma: "Pix", parcelas: 1 },
    frete: 4_190,
  },
  "48201": {
    data: "2026-11-23T15:30:00-03:00",
    canal: "Link do vendedor",
    vendedor: "Carla",
    endereco: { endereco: "Rua Tiradentes, 77", bairro: "São Pelegrino", cidade: "Caxias do Sul", uf: "RS", cep: "95020-130" },
    itens: [{ nome: "Caloi Cecci Aro 16 · Azul", sku: "CLCC-Único-AZU", qtd: 1, preco: 89_900 }],
    pagamento: { forma: "Cartão", parcelas: 6, detalhe: "Visa final 2210 · 3DS ok" },
    frete: 9_800,
    nf: "NF 21.879",
  },
  "48199": {
    data: "2026-11-22T11:05:00-03:00",
    canal: "Painel",
    vendedor: "Diego",
    endereco: { endereco: "Rua Altamiro Guimarães, 450", bairro: "Oficinas", cidade: "Tubarão", uf: "SC", cep: "88702-000", referencia: "Entregar ao Tiago (assessoria)" },
    itens: [
      { nome: "Camisa ShopBike Team · M · Preto", sku: "SBTEAM-M-PRE", qtd: 3, preco: 17_990 },
      { nome: "Garrafa ShopBike 750 ml · Vermelho", sku: "SBGAR-750-VER", qtd: 1, preco: 4_990 },
    ],
    pagamento: { forma: "Pix", parcelas: 1 },
    frete: 0,
    nf: "NF 21.872",
  },
  "48196": {
    data: "2026-11-21T08:50:00-03:00",
    canal: "Site",
    endereco: { endereco: "Rua das Termas, 31", bairro: "Termas", cidade: "Gravatal", uf: "SC", cep: "88735-000" },
    itens: [{ nome: "Capacete Specialized Align II · M · Branco", sku: "SPAG-M-BRA", qtd: 1, preco: 39_900 }],
    pagamento: { forma: "Cartão", parcelas: 2, detalhe: "Mastercard final 8821" },
    frete: 0,
    nf: "NF 21.868",
  },
};

/** Clientes que não estão no cadastro fictício. */
const CLIENTE_EXTRA: Record<string, FichaPedido["cliente"]> = {
  "Eduardo F.": { nome: "Eduardo Fontana", tipo: "PF", doc: "***.208.774-**", email: "eduardo.fontana@gmail.com", tel: "(41) 99188-2041", grupo: "Varejo", desde: "04/2024", pedidos: 2, totalGasto: 123_310, marketing: true },
  "Vanessa K.": { nome: "Vanessa Kunz", tipo: "PF", doc: "***.611.039-**", email: "vanessa.kunz@outlook.com", tel: "(54) 99620-1187", grupo: "Varejo", desde: "11/2026", pedidos: 1, totalGasto: 99_700, marketing: true },
};

export function fichaDoPedido(numero: string, nomeCliente: string): FichaPedido {
  const p = pedidos.find((x) => x.numero === numero);
  const comp = COMPLEMENTO[numero];
  const cad = clientes.find((c) => c.nome === nomeCliente || c.nome.startsWith(nomeCliente));
  const cliente: FichaPedido["cliente"] = cad
    ? { nome: cad.nome, tipo: cad.tipo, doc: cad.doc, email: cad.email, tel: cad.tel, grupo: cad.grupo, desde: cad.desde, pedidos: cad.pedidos, totalGasto: cad.totalGasto, marketing: cad.marketing, perfilId: cad.id }
    : p
      ? { nome: p.cliente.nome, tipo: "PF", doc: p.cliente.cpf, email: p.cliente.email, tel: p.cliente.tel, grupo: "Varejo", desde: "—", pedidos: p.cliente.pedidosAnteriores + 1, totalGasto: p.total, marketing: false }
      : (CLIENTE_EXTRA[nomeCliente] ?? { nome: nomeCliente, tipo: "PF", doc: "—", email: "—", tel: "—", grupo: "Varejo", desde: "—", pedidos: 1, totalGasto: 0, marketing: false });

  const itens = p?.itens ?? comp?.itens ?? [];
  const frete = p?.frete.valor ?? comp?.frete ?? 0;
  const end = comp?.endereco ?? { endereco: "—", bairro: "—", cidade: p?.cliente.cidade ?? "—", uf: p?.cliente.uf ?? "", cep: "—" };
  return {
    numero,
    data: p?.data ?? comp?.data ?? "",
    canal: p ? (p.canal === "Link" ? "Link do vendedor" : p.canal === "IA" ? "IA no WhatsApp" : "Site") : (comp?.canal ?? "Site"),
    vendedor: p?.vendedor ?? comp?.vendedor,
    cliente,
    entrega: { destinatario: cliente.nome, ...end },
    itens,
    pagamento: p
      ? { forma: p.pagamento.forma, parcelas: p.pagamento.parcelas, detalhe: p.pagamento.bandeira ? `${p.pagamento.bandeira} final ${p.pagamento.final}${p.pagamento.tresDS ? " · 3DS ok" : ""}` : undefined }
      : (comp?.pagamento ?? { forma: "—", parcelas: 1 }),
    frete,
    total: p?.total ?? itens.reduce((s, i) => s + i.preco * i.qtd, 0) + frete,
    nf: p?.nf ?? comp?.nf,
    observacao: comp?.observacao,
  };
}
