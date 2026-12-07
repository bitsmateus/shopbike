/*
 * Ficha completa de um pedido da expedição (cliente, entrega, itens, pagamento, nota).
 * Por enquanto junta `pedidos` e `clientes` (vazios até as telas lerem o banco).
 * TODO(Passo 22, docs/ROTEIRO.md): uma consulta só no Postgres (pedido + cliente + endereço + nota + rastreio).
 */
import { pedidos } from "@/mock/operacao";
import { clientes, enderecosClientes } from "@/mock/painel";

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

/** Endereço e dados do pedido que ainda não estão em `pedidos` (preenchido quando a expedição ler o banco). */
const COMPLEMENTO: Record<string, Partial<FichaPedido> & { endereco: Omit<FichaPedido["entrega"], "destinatario">; itens?: FichaPedido["itens"] }> = {};

export function fichaDoPedido(numero: string, nomeCliente: string): FichaPedido {
  const p = pedidos.find((x) => x.numero === numero);
  const comp = COMPLEMENTO[numero];
  const cad = clientes.find((c) => c.nome === nomeCliente || c.nome.startsWith(nomeCliente));
  const cliente: FichaPedido["cliente"] = cad
    ? { nome: cad.nome, tipo: cad.tipo, doc: cad.doc, email: cad.email, tel: cad.tel, grupo: cad.grupo, desde: cad.desde, pedidos: cad.pedidos, totalGasto: cad.totalGasto, marketing: cad.marketing, perfilId: cad.id }
    : p
      ? { nome: p.cliente.nome, tipo: "PF", doc: p.cliente.cpf, email: p.cliente.email, tel: p.cliente.tel, grupo: "Varejo", desde: "—", pedidos: p.cliente.pedidosAnteriores + 1, totalGasto: p.total, marketing: false }
      : { nome: nomeCliente, tipo: "PF", doc: "—", email: "—", tel: "—", grupo: "Varejo", desde: "—", pedidos: 1, totalGasto: 0, marketing: false };

  const itens = p?.itens ?? comp?.itens ?? [];
  const frete = p?.frete.valor ?? comp?.frete ?? 0;
  const end = comp?.endereco ?? (cad ? enderecosClientes[cad.id] : undefined) ?? { endereco: "—", bairro: "—", cidade: p?.cliente.cidade ?? "—", uf: p?.cliente.uf ?? "", cep: "—" };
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
