/*
 * Base de dados dos relatórios.
 * Os relatórios ainda não leem o banco: por enquanto a base vem vazia (sistema começando do zero).
 * O histórico fictício do protótipo foi removido em 07/12/2026.
 * TODO(passo 24): trocar por consultas no Postgres (pedidos, sessões, buscas, trocas).
 */
import { estoqueTotal, type Produto } from "@/mock/catalogo";

/* ---------- datas (Brasília, UTC-3, sem horário de verão) ---------- */

const FUSO = 3 * 3600_000;
const DIA = 86_400_000;
/** Número do dia (dias desde 01/01/1970 no horário de Brasília). */
export const diaDe = (ms: number) => Math.floor((ms - FUSO) / DIA);
export const msDoDia = (dia: number) => dia * DIA + FUSO;
export const diaDeIso = (iso: string) => {
  const [a, m, d] = iso.split("-").map(Number);
  return Math.floor(Date.UTC(a, m - 1, d) / DIA);
};
export const isoDoDia = (dia: number) => new Date(dia * DIA).toISOString().slice(0, 10);
export const dataBr = (dia: number) => {
  const [a, m, d] = isoDoDia(dia).split("-");
  return `${d}/${m}/${a}`;
};
/** Partes da data (no fuso de Brasília) de um dia. */
export const partes = (dia: number) => {
  const d = new Date(dia * DIA);
  return { ano: d.getUTCFullYear(), mes: d.getUTCMonth() + 1, dia: d.getUTCDate(), semana: d.getUTCDay() };
};

/* ---------- tipos ---------- */

export type Regiao = "Sul" | "Sudeste" | "Centro-Oeste" | "Nordeste" | "Norte";
export type Dispositivo = "Celular" | "Computador" | "Tablet";
export type CanalR = "Site" | "Link do vendedor" | "IA no WhatsApp";
export type GrupoCliente = "Varejo" | "Ciclista frequente" | "Equipe de pedal" | "Lojista (B2B)";

export type ClienteR = {
  id: string;
  nome: string;
  tipo: "PF" | "PJ";
  grupo: GrupoCliente;
  cidade: string;
  uf: string;
  regiao: Regiao;
  email: string;
  telefone: string; // "" = não informado
  nascimento: string; // "dd/mm" ou ""
  temEndereco: boolean;
  marketing: boolean;
  desde: number; // dia do cadastro
};

export type ItemR = { produtoId: string; nome: string; marca: string; categoria: string; qtd: number; preco: number };

export type StatusR = "Aguardando pagamento" | "Em análise" | "Pago" | "Em separação" | "Faturado" | "Enviado" | "Entregue" | "Cancelado" | "Bloqueado";

export type VendaR = {
  numero: string;
  dia: number;
  cliente: ClienteR;
  clienteNovo: boolean;
  canal: CanalR;
  origem: string;
  vendedor?: string;
  dispositivo: Dispositivo;
  pagamento: string; // faixa: "Pix", "Cartão 1x", "Cartão 2x a 12x", "Cartão 13x a 21x", "2 cartões", "Pix + cartão"
  parcelas: number;
  frete: { servico: string; valor: number; prazo: number };
  cupom?: string;
  desconto: number;
  subtotal: number;
  total: number;
  status: StatusR;
  itens: ItemR[];
};

export const STATUS_VALIDOS: ReadonlySet<StatusR> = new Set(["Pago", "Em separação", "Faturado", "Enviado", "Entregue"]);
export const valida = (v: VendaR) => STATUS_VALIDOS.has(v.status);

export type VisitaDia = { dia: number; dispositivo: Dispositivo; visitas: number; carrinhos: number };
export type BuscaDia = { dia: number; termo: string; buscas: number; resultados: number; vendas: number };
export type VisualizacaoDia = { dia: number; produtoId: string; visualizacoes: number; carrinhos: number; favoritos: number };
export type SemEstoqueDia = { dia: number; produtoId: string; sku: string; variacao: string; tentativas: number; aviseMe: number };
export type TrocaR = { dia: number; numero: string; produtoId: string; motivo: string; tipo: "Troca" | "Devolução"; valor: number };

export type Base = {
  inicio: number;
  hoje: number;
  vendas: VendaR[];
  clientes: ClienteR[];
  visitas: VisitaDia[];
  buscas: BuscaDia[];
  visualizacoes: VisualizacaoDia[];
  semEstoque: SemEstoqueDia[];
  trocas: TrocaR[];
};

/* ---------- geografia ---------- */

const REGIAO: Record<string, Regiao> = { SC: "Sul", RS: "Sul", PR: "Sul", SP: "Sudeste", RJ: "Sudeste", MG: "Sudeste", ES: "Sudeste", GO: "Centro-Oeste", DF: "Centro-Oeste", MT: "Centro-Oeste", MS: "Centro-Oeste", BA: "Nordeste", PE: "Nordeste", CE: "Nordeste", AM: "Norte", PA: "Norte" };
export const regiaoDe = (uf: string): Regiao => REGIAO[uf] ?? "Sul";

/** Catálogo usado pelos relatórios de produto (vazio até ler o banco). */
const produtos: Produto[] = [];

export function baseRelatorios(agora = Date.now()): Base {
  const hoje = diaDe(agora);
  return { inicio: hoje, hoje, vendas: [], clientes: [], visitas: [], buscas: [], visualizacoes: [], semEstoque: [], trocas: [] };
}

export { estoqueTotal, produtos };
