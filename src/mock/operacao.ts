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

/* Link de pagamento: no banco desde o Passo 25 (src/modules/links). */

/* Dashboard, equipe e log de integração: lidos do banco desde o Passo 26 (src/modules/relatorios/dashboard.ts). */
