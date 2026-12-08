import { comToken, respostaJson } from "@/modules/api/borda";
import { feedCatalogo } from "@/modules/api/repositorio";

/* GET /api/ia/catalogo (escopo catalogo): o catálogo com estoque, uma linha por produto + cor, para a sincronização da IA no n8n. */
export const GET = comToken("catalogo", "/api/ia/catalogo", async () => respostaJson(await feedCatalogo()));
