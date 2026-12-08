import { exigirUsuarioApi } from "@/modules/auth";
import { registrar } from "@/modules/auditoria";
import { baseDoBanco } from "@/modules/relatorios/repositorio";
import { executarRelatorio, gerarCsv, gerarXlsx, nomeArquivo, relatorioPorSlug, type Parametros } from "@/modules/relatorios";

/** GET /admin/relatorios/[slug]/exportar?formato=xlsx|csv&periodo=… (mesmos filtros da tela). */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  // permissão "relatorios" (Passo 5); a exportação fica na auditoria
  const u = await exigirUsuarioApi("relatorios");
  if (u instanceof Response) return u;
  const { slug } = await params;
  const def = relatorioPorSlug(slug);
  if (!def) return new Response("Relatório não encontrado", { status: 404 });
  const sp = new URL(req.url).searchParams;
  const p = Object.fromEntries(sp.entries()) as Parametros & { formato?: string };
  const e = executarRelatorio(def, p, await baseDoBanco());
  await registrar({ categoria: "acao", acao: "relatorio.exportado", descricao: `Exportou o relatório "${def.titulo}" (${p.formato === "csv" ? "CSV" : "XLSX"})`, usuario: u, alvo: def.titulo, detalhe: { slug, periodo: p.periodo ?? null }, ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined });
  const xlsx = p.formato !== "csv";
  const corpo = xlsx ? gerarXlsx(e) : gerarCsv(e);
  return new Response(new Uint8Array(corpo), {
    headers: {
      "Content-Type": xlsx ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nomeArquivo(e, xlsx ? "xlsx" : "csv")}"`,
      "Cache-Control": "no-store",
    },
  });
}
