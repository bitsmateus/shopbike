import { exigirUsuarioApi } from "@/modules/auth";
import { executarRelatorio, gerarCsv, gerarXlsx, nomeArquivo, relatorioPorSlug, type Parametros } from "@/modules/relatorios";

/** GET /admin/relatorios/[slug]/exportar?formato=xlsx|csv&periodo=… (mesmos filtros da tela). */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  // Login exigido (Passo 3). TODO(etapa1): permissão "relatorios" e registro na auditoria (Passo 5).
  const u = await exigirUsuarioApi();
  if (u instanceof Response) return u;
  const { slug } = await params;
  const def = relatorioPorSlug(slug);
  if (!def) return new Response("Relatório não encontrado", { status: 404 });
  const sp = new URL(req.url).searchParams;
  const p = Object.fromEntries(sp.entries()) as Parametros & { formato?: string };
  const e = executarRelatorio(def, p);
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
