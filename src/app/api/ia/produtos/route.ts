import { comToken, respostaJson } from "@/modules/api/borda";
import { FiltroProdutos } from "@/modules/api/regras";
import { produtosParaIa } from "@/modules/api/repositorio";

/* GET /api/ia/produtos?q=&categoria=&min=&max=&aro=&tamanho=&disponivel=&limite= (escopo catalogo). Documentação: /api/ia/openapi.json */
export const GET = comToken("catalogo", "/api/ia/produtos", async (req) => {
  const f = FiltroProdutos.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!f.success) return respostaJson({ erro: f.error.issues[0]?.message ?? "Parâmetros inválidos." }, 400);
  return respostaJson(await produtosParaIa(f.data));
});
