import { comToken, respostaJson } from "@/modules/api/borda";
import { produtoParaIaPorId } from "@/modules/api/repositorio";

/* GET /api/ia/produtos/{id} (escopo catalogo): id do feed (slug ou slug~cor). Detalhe, opções, outras cores, fotos e link. */
export const GET = comToken("catalogo", "/api/ia/produtos/{id}", async (_req, _t, ctx: { params: Promise<{ slug: string }> }) => {
  const p = await produtoParaIaPorId(decodeURIComponent((await ctx.params).slug));
  return p ? respostaJson({ produto: p }) : respostaJson({ encontrado: false, erro: "Produto não encontrado." }, 404);
});
