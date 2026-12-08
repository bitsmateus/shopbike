import { comToken, respostaJson } from "@/modules/api/borda";
import { ConsultaFrete } from "@/modules/api/regras";
import { freteParaIaPorProduto } from "@/modules/api/repositorio";

/* POST /api/ia/frete { produto, cep, tamanho? } (escopo catalogo): as mesmas opções de frete da página do produto. */
export const POST = comToken("catalogo", "/api/ia/frete", async (req) => {
  const c = ConsultaFrete.safeParse(await req.json().catch(() => null));
  if (!c.success) return respostaJson({ ok: false, erro: c.error.issues[0]?.message ?? "Informe produto e cep." }, 400);
  const r = await freteParaIaPorProduto(c.data.produto, c.data.cep, c.data.tamanho);
  if ("erro" in r) return respostaJson(r, 404);
  return respostaJson(r);
});
