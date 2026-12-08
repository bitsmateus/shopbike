import { comToken, respostaJson } from "@/modules/api/borda";
import { categoriasParaIa } from "@/modules/api/repositorio";

/* GET /api/ia/categorias (escopo catalogo): categorias visíveis com a trilha e o link da página. */
export const GET = comToken("catalogo", "/api/ia/categorias", async () => respostaJson(await categoriasParaIa()));
