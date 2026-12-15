/*
 * Formatos das telas internas do painel que ainda não leem o banco.
 * Os dados fictícios do protótipo foram removidos em 07/12/2026: as listas começam vazias,
 * como num sistema recém-instalado. Cada tela passa a ler o Postgres no passo dela (docs/ROTEIRO.md).
 */

// ---------- Clientes ----------
export type Cliente = {
  id: string;
  nome: string;
  tipo: "PF" | "PJ";
  doc: string;
  email: string;
  tel: string;
  cidade: string;
  uf: string;
  grupo: "Varejo" | "Ciclista frequente" | "Lojista (B2B)" | "Equipe de pedal";
  pedidos: number;
  totalGasto: number;
  ultimaCompra: string;
  desde: string;
  marketing: boolean;
  aniversario: string;
  origem: string;
};

export const clientes: Cliente[] = [];

/** Endereço principal do cliente (coleta da etiqueta reversa, entrega). */
export const enderecosClientes: Record<string, { endereco: string; bairro: string; cidade: string; uf: string; cep: string }> = {};

// ---------- Trocas ----------
export type Troca = {
  id: string;
  pedido: string;
  cliente: string;
  produto: string;
  motivo: string;
  tipo: "Troca" | "Devolução";
  resolucao: "Troca por outro tamanho" | "Vale-compra" | "Estorno" | "A definir";
  status: "Solicitado" | "Aprovado" | "Em trânsito" | "Recebido" | "Concluído" | "Recusado";
  aberto: string;
  valor: number;
  reversa?: string;
};

export const trocas: Troca[] = [];

/** Motivos de troca padrão; a contagem vem dos pedidos de troca. */
export const motivosTroca: { motivo: string; qtd: number }[] = [
  { motivo: "Tamanho não serviu", qtd: 0 },
  { motivo: "Arrependimento (7 dias)", qtd: 0 },
  { motivo: "Produto com defeito", qtd: 0 },
  { motivo: "Avaria no transporte", qtd: 0 },
  { motivo: "Produto diferente do anunciado", qtd: 0 },
];

// ---------- Configurações ----------
export const redirects: { de: string; para: string; acessos30d: number }[] = [];

export const importacoes: { arquivo: string; tipo: string; quando: string; linhas: number; ok: number; erros: number; status: "Concluída" | "Processando" | "Falhou" }[] = [];


export const notificacoesInternas: { icone: "shield" | "alert" | "box" | "doc" | "whatsapp"; texto: string; quando: string; nova: boolean }[] = [];
