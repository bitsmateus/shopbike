import { exigirUsuarioApi } from "@/modules/auth";
import { todosEnderecos } from "@/modules/climba/repositorio";
import { ROTULO_COMO, ROTULO_SITUACAO, ROTULO_TIPO, type Situacao, type TipoEndereco } from "@/modules/climba";

/** GET /admin/enderecos-climba/exportar: mapa completo de endereços antigos → novos (CSV). Sem dado pessoal. */
export async function GET() {
  const u = await exigirUsuarioApi("catalogo");
  if (u instanceof Response) return u;
  const linhas = await todosEnderecos();
  const esc = (v: string | number | null) => {
    const s = String(v ?? "");
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [
    ["endereco_antigo", "tipo", "destino", "status", "situacao", "como", "acessos"].join(";"),
    ...linhas.map((l) => [l.caminho, ROTULO_TIPO[l.tipo as TipoEndereco] ?? l.tipo, l.destino ?? (l.situacao === "certo" ? l.caminho : ""), l.status, ROTULO_SITUACAO[l.situacao as Situacao], ROTULO_COMO[l.como] ?? l.como, l.acessos].map(esc).join(";")),
  ].join("\n");
  const dia = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  return new Response("﻿" + csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="enderecos-climba-${dia}.csv"`, "Cache-Control": "no-store" },
  });
}
