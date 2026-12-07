/*
 * Formatos das telas do painel que ainda não leem o banco (pedidos antigos do protótipo,
 * links, integração e painel inicial). Os dados fictícios foram removidos em 07/12/2026:
 * tudo começa zerado, como num sistema recém-instalado.
 */
import type { calcularNota } from "@/modules/antifraude/nota";

export type StatusPedido =
  | "Aguardando pagamento"
  | "Em análise"
  | "Pago"
  | "Em separação"
  | "Faturado"
  | "Autorizado"
  | "Enviado"
  | "Entregue"
  | "Cancelado"
  | "Bloqueado";

export type Canal = "Site" | "Link" | "IA";

export type Pedido = {
  numero: string;
  data: string; // ISO
  cliente: { nome: string; cpf: string; email: string; tel: string; cidade: string; uf: string; pedidosAnteriores: number };
  canal: Canal;
  vendedor?: string;
  pagamento: { forma: "Cartão" | "Pix" | "2 cartões" | "Pix + cartão"; parcelas: number; bandeira?: string; final?: string; tid?: string; nsu?: string; autorizacao?: string; tresDS: boolean };
  itens: { nome: string; sku: string; qtd: number; preco: number }[];
  frete: { servico: string; valor: number; prazo: string; rastreio?: string };
  total: number;
  status: StatusPedido;
  risco: ReturnType<typeof calcularNota>;
  proximaAcao: string;
  nf?: string;
  vinculos: { tipo: string; valor: string; alerta?: string }[];
  historico: { status: string; quando: string; quem: string }[];
};

export const pedidos: Pedido[] = [];

export const filaRevisao = pedidos.filter((p) => p.status === "Em análise");

export type LinkPagamento = {
  token: string;
  cliente: string;
  vendedor: string;
  itens: string;
  total: number;
  parcelas: number;
  status: "ativo" | "em_uso" | "pago" | "expirado" | "cancelado";
  validade: string;
  criado: string;
};

export const links: LinkPagamento[] = [];

export const integracaoLog: { quando: string; endpoint: string; origem: string; resultado: "ok" | "erro"; detalhe: string }[] = [];

export const dashboard: {
  kpis: { rotulo: string; valor: number; tipo: "dinheiro" | "numero" | "pct"; variacao: number; meta?: number }[];
  projecaoMes: number;
  serie: { dia: number; site: number; link: number; ia: number }[];
  canais: { canal: string; valor: number; pedidos: number }[];
} = {
  kpis: [
    { rotulo: "Vendas", valor: 0, tipo: "dinheiro", variacao: 0 },
    { rotulo: "Pedidos pagos", valor: 0, tipo: "numero", variacao: 0 },
    { rotulo: "Ticket médio", valor: 0, tipo: "dinheiro", variacao: 0 },
    { rotulo: "Conversão", valor: 0, tipo: "pct", variacao: 0 },
    { rotulo: "Visitas", valor: 0, tipo: "numero", variacao: 0 },
    { rotulo: "Carrinhos abandonados", valor: 0, tipo: "numero", variacao: 0 },
  ],
  projecaoMes: 0,
  serie: [],
  canais: [
    { canal: "Site", valor: 0, pedidos: 0 },
    { canal: "Link do vendedor", valor: 0, pedidos: 0 },
    { canal: "IA no WhatsApp", valor: 0, pedidos: 0 },
  ],
};

export const equipe: { nome: string; vendas: number; pedidos: number }[] = [];
