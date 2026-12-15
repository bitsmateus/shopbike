import { montarCsv, respostaCsv } from "@/lib/csv";
import { registrar } from "@/modules/auditoria";
import { exigirUsuarioApi } from "@/modules/auth";
import { itensDoFeed, planilhaCatalogo, planilhaDuplicados, planilhaFotos } from "@/modules/catalogo/exportar";
import { obterDadosLoja } from "@/modules/loja/dados-repositorio";
import { feedGoogle, feedMeta } from "@/modules/loja/feeds";
import { urlDaLoja } from "@/modules/loja/repositorio";

/**
 * GET /admin/importacao/exportar/<tipo>: catalogo | fotos | duplicados | google | meta.
 * Exige "Editar produtos e fotos". Só dados de produto; fica na auditoria.
 */
const TIPOS = { catalogo: "Catálogo completo", fotos: "Links das fotos", duplicados: "EANs repetidos", google: "Feed Google Shopping", meta: "Catálogo da Meta" } as const;
type Tipo = keyof typeof TIPOS;

export async function GET(req: Request, ctx: { params: Promise<{ tipo: string }> }) {
  const u = await exigirUsuarioApi("catalogo");
  if (u instanceof Response) return u;
  const { tipo } = await ctx.params;
  if (!(tipo in TIPOS)) return new Response("Exportação desconhecida", { status: 404 });
  const t = tipo as Tipo;
  const dia = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  let resposta: Response;
  if (t === "google") {
    const xml = feedGoogle(await itensDoFeed(), { nome: (await obterDadosLoja()).nome, base: urlDaLoja() });
    resposta = new Response(xml, {
      headers: { "Content-Type": "application/xml; charset=utf-8", "Content-Disposition": `attachment; filename="google-shopping-${dia}.xml"`, "Cache-Control": "private, no-store" },
    });
  } else if (t === "meta") {
    resposta = new Response(feedMeta(await itensDoFeed()), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="catalogo-meta-${dia}.csv"`, "Cache-Control": "private, no-store" },
    });
  } else {
    const linhas = t === "catalogo" ? await planilhaCatalogo() : t === "fotos" ? await planilhaFotos() : await planilhaDuplicados();
    resposta = respostaCsv(montarCsv(linhas), `${t}-${dia}.csv`);
  }
  await registrar({
    categoria: "acao",
    acao: `exportacao.${t}`,
    descricao: `Exportou: ${TIPOS[t]}`,
    usuario: u,
    alvo: TIPOS[t],
    ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined,
  });
  return resposta;
}
