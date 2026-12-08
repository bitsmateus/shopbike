import { comToken, respostaJson } from "@/modules/api/borda";
import { ConsultaPedido } from "@/modules/api/regras";
import { pedidoParaIaPorNumero } from "@/modules/api/repositorio";

/*
 * POST /api/ia/pedidos/status { numero, cpf } (escopo pedidos). O CPF vai no corpo, não na URL,
 * para não aparecer em log de proxy. Número com CPF que não confere responde igual a "não existe".
 */
export const POST = comToken("pedidos", "/api/ia/pedidos/status", async (req) => {
  const corpo = await req.json().catch(() => null);
  const c = ConsultaPedido.safeParse(corpo);
  if (!c.success) return respostaJson({ erro: c.error.issues[0]?.message ?? "Informe numero e cpf." }, 400);
  const p = await pedidoParaIaPorNumero(c.data.numero, c.data.cpf);
  return p ? respostaJson({ pedido: p }) : respostaJson({ erro: "Pedido não encontrado para este número e CPF." }, 404);
});
