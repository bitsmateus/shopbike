import { exportarDados } from "@/modules/clientes/repositorio";
import { clienteLogado } from "@/modules/clientes/sessao";

/* LGPD: o cliente baixa tudo o que a loja guarda dele (JSON). Só logado; nunca em cache. */
export async function GET() {
  const c = await clienteLogado();
  if (!c) return new Response("Entre na sua conta para baixar seus dados.", { status: 401, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const dados = await exportarDados(c.id);
  if (!dados) return new Response("Cadastro não encontrado.", { status: 404 });
  return new Response(JSON.stringify(dados, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="meus-dados-shopbike-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
