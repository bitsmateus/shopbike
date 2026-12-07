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

// ---------- Marketing ----------
export const promocoes: { nome: string; periodo: string; status: "Ativa" | "Agendada" | "Encerrada"; produtos: number; desconto: string; freteGratis: boolean; vendas: number; vitrine: string }[] = [];

export type Recuperacao = {
  id: string;
  tipo: "Carrinho" | "Pix";
  cliente: string;
  itens: string;
  valor: number;
  quando: string;
  etapa: "Aguardando" | "Mensagem enviada" | "Lida" | "Respondeu · com vendedor" | "Recuperado" | "Perdido";
};

export const recuperacoes: Recuperacao[] = [];

export const leads: { nome: string; contato: string; completo: string; motivo?: string; origem: string; interesse: string; quando: string; crm: "Enviado" | "Pendente" }[] = [];

export const avaliacoesPendentes: { tipo: "Avaliação" | "Pergunta"; produto: string; cliente: string; nota: number; texto: string; quando: string }[] = [];

// ---------- Expedição ----------
export const expedicao: { pedido: string; cliente: string; itens: number; envio: string; etapa: "Separar" | "Aguardando NF" | "Etiqueta" | "Pronto" | "Enviado"; nf: boolean; obs?: string; rastreio?: string }[] = [];

// ---------- Notificações ----------
export const eventosNotificacao = [
  { evento: "Pedido recebido", whatsapp: "pedido_recebido_v2", email: true, ativo: true },
  { evento: "Pagamento aprovado", whatsapp: "pagamento_aprovado", email: true, ativo: true },
  { evento: "Pix gerado (lembrete em 15 min)", whatsapp: "pix_lembrete", email: false, ativo: true },
  { evento: "Nota fiscal emitida", whatsapp: "nf_emitida", email: true, ativo: true },
  { evento: "Enviado com rastreio", whatsapp: "pedido_enviado_rastreio", email: true, ativo: true },
  { evento: "Saiu para entrega", whatsapp: "saiu_entrega", email: false, ativo: true },
  { evento: "Pronto para retirada", whatsapp: "pronto_retirada", email: true, ativo: true },
  { evento: "Troca atualizada", whatsapp: "troca_status", email: true, ativo: true },
  { evento: "Carrinho abandonado (30 min)", whatsapp: "carrinho_abandonado", email: true, ativo: true },
];

export const logEnvios: { quando: string; evento: string; canal: "WhatsApp" | "E-mail"; destino: string; status: string }[] = [];

// ---------- Configurações ----------
export const redirects: { de: string; para: string; acessos30d: number }[] = [];

export const importacoes: { arquivo: string; tipo: string; quando: string; linhas: number; ok: number; erros: number; status: "Concluída" | "Processando" | "Falhou" }[] = [];

export const tokensApi: { nome: string; escopo: string; limite: string; ultimoUso: string; criado: string }[] = [];

export const notificacoesInternas: { icone: "shield" | "alert" | "box" | "doc" | "whatsapp"; texto: string; quando: string; nova: boolean }[] = [];
