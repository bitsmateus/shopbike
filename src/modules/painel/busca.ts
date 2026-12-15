/*
 * Busca global do painel (Ctrl K): pedidos, clientes e produtos, cada grupo só para quem tem a
 * permissão da tela. Poucos resultados por grupo; a lista completa fica na tela de cada um.
 */
import "server-only";
import { and, desc, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { banco, schema } from "@/db";
import { pode, type Permissao } from "@/modules/auth/permissoes";
import { listarProdutos } from "@/modules/catalogo/repositorio";
import { listarPedidos } from "@/modules/pedidos/repositorio";
import { ROTULO_STATUS, soDigitos } from "@/modules/pedidos/regras";

const { cliente } = schema;
export const POR_GRUPO = 5;
export const BUSCA_MINIMO = 2;

export type ResultadoBusca = { grupo: "Pedidos" | "Clientes" | "Produtos"; titulo: string; detalhe: string; href: string };

const reais = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

async function clientes(q: string): Promise<ResultadoBusca[]> {
  const b = banco();
  if (!b) return [];
  const termo = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const dig = soDigitos(q);
  const conds: SQL[] = [ilike(cliente.nome, termo), ilike(cliente.email, termo)];
  // documento e telefone só quando a busca é um número (com ou sem pontuação)
  if (dig.length >= 3 && /^[\d\s.\-/()+]+$/.test(q)) conds.push(sql`${cliente.documento} like ${"%" + dig + "%"}`, sql`${cliente.whatsapp} like ${"%" + dig + "%"}`);
  const rs = await b.db
    .select({ id: cliente.id, nome: cliente.nome, email: cliente.email })
    .from(cliente)
    .where(and(isNull(cliente.anonimizadoEm), or(...conds)))
    .orderBy(desc(cliente.criadoEm))
    .limit(POR_GRUPO);
  return rs.map((c) => ({ grupo: "Clientes", titulo: c.nome || "(sem nome)", detalhe: c.email ?? "", href: `/admin/clientes/${c.id}` }));
}

export async function buscarNoPainel(bruto: string, permissoes: readonly string[]): Promise<ResultadoBusca[]> {
  const q = bruto.trim().replace(/^#/, "").slice(0, 80);
  if (q.length < BUSCA_MINIMO) return [];
  const tem = (p: Permissao) => pode(permissoes, p);
  const [pedidos, cls, produtos] = await Promise.all([
    tem("pedidos.ver") ? listarPedidos({ busca: q, limite: POR_GRUPO }) : [],
    tem("clientes") ? clientes(q) : [],
    tem("catalogo") ? listarProdutos({ busca: q, porPagina: 10 }).then((r) => r.itens.slice(0, POR_GRUPO)) : [],
  ]);
  return [
    ...pedidos.map((p): ResultadoBusca => ({
      grupo: "Pedidos",
      titulo: `#${p.numero} · ${p.nome}`,
      detalhe: `${ROTULO_STATUS[p.status]} · ${reais(p.totalCentavos)}`,
      href: `/admin/pedidos?pedido=${p.numero}`,
    })),
    ...cls,
    ...produtos.map((p): ResultadoBusca => ({
      grupo: "Produtos",
      titulo: p.nome,
      detalhe: [p.codigo, p.status === "ativo" ? "à venda" : p.status].filter(Boolean).join(" · "),
      href: `/admin/catalogo/${p.id}`,
    })),
  ];
}
