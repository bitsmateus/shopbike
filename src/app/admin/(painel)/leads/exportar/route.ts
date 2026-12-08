import { exigirUsuarioApi } from "@/modules/auth";
import { exportarLeads } from "@/modules/leads/repositorio";

/** GET /admin/leads/exportar?q=…&origem=… (mesmos filtros da tela). Contatos completos: fica na auditoria. */
export async function GET(req: Request) {
  const u = await exigirUsuarioApi("clientes");
  if (u instanceof Response) return u;
  const sp = new URL(req.url).searchParams;
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined;
  const csv = await exportarLeads({ q: sp.get("q")?.slice(0, 80) ?? undefined, origem: sp.get("origem") ?? undefined }, u, { ip });
  const dia = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="leads-${dia}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
