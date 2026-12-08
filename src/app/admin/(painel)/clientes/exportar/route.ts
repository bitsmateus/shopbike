import { exigirUsuarioApi } from "@/modules/auth";
import { diasSemComprar, SEGMENTOS } from "@/modules/clientes/oportunidades";
import { exportarLista, lerFiltro } from "@/modules/clientes/painel";

/**
 * GET /admin/clientes/exportar?<mesmos filtros da lista>
 * CSV (abre no Excel) da lista filtrada. Exige "marketing" (sai a base com contatos) e fica na auditoria.
 */
export async function GET(req: Request) {
  const u = await exigirUsuarioApi("marketing");
  if (u instanceof Response) return u;
  const url = new URL(req.url);
  const f = lerFiltro(Object.fromEntries(url.searchParams));
  const hoje = new Date();
  const linhas = await exportarLista(f, { id: u.id, nome: u.nome }, { ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined }, hoje);
  const titulo = Object.fromEntries(SEGMENTOS.map((s) => [s.id, s.titulo]));
  const reais = (c: number) => (c / 100).toFixed(2).replace(".", ",");
  const data = (d: Date | null) => (d ? d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");
  // texto que começa com = + - @ vira fórmula no Excel: entra com apóstrofo
  const celula = (x: string) => `"${(/^[=+\-@\t\r]/.test(x) ? `'${x}` : x).replace(/"/g, '""')}"`;
  const tabela = [
    ["Nome", "Tipo", "Documento", "WhatsApp", "E-mail", "Cidade/UF", "Grupo", "Pedidos pagos", "Total gasto (R$)", "Ticket médio (R$)", "Última compra", "Dias sem comprar", "Oportunidade", "Aceita marketing", "Cliente desde"],
    ...linhas.map((c) => [c.nome, c.tipo.toUpperCase(), c.documento, c.whatsapp, c.email, c.cidade, c.grupo, String(c.pedidos), reais(c.totalGasto), reais(c.ticket), data(c.ultimaCompra), String(diasSemComprar(c, hoje) ?? ""), c.segmentos.map((s) => titulo[s]).join(", "), c.marketing ? "Sim" : "Não", data(c.criadoEm)]),
  ];
  const csv = "﻿" + tabela.map((l) => l.map(celula).join(";")).join("\r\n");
  const nome = f.segmento ? `clientes-${f.segmento}.csv` : "clientes.csv";
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nome}"`,
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
}
