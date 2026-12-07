import { access, constants } from "node:fs/promises";
import path from "node:path";
import { banco } from "@/db";

/*
 * Verificação de saúde para o Easypanel e o monitor de uptime.
 * 200 = tudo certo; 503 = alguma dependência falhou (o corpo diz qual).
 * Não expõe dados pessoais nem segredos.
 */
export async function GET() {
  const verificacoes: Record<string, string> = {};
  const detalhes: Record<string, unknown> = {};

  // pasta de dados da vitrine (volume persistente no Easypanel)
  const pasta = path.resolve(/* turbopackIgnore: true */ process.env.VITRINE_DADOS_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data"));
  try {
    await access(pasta, constants.W_OK);
    verificacoes.dados = "ok";
  } catch {
    verificacoes.dados = "pasta de dados sem permissão de escrita";
  }

  // banco de dados (obrigatório desde o Passo 3: o login depende dele)
  const b = banco();
  if (!b) {
    verificacoes.banco = "não configurado (DATABASE_URL)";
  } else {
    const inicio = Date.now();
    try {
      const [{ total }] = await b.sql<{ total: number }[]>`select count(*)::int as total from drizzle.__drizzle_migrations`;
      verificacoes.banco = "ok";
      detalhes.banco = { migracoes: total, ms: Date.now() - inicio };
    } catch {
      verificacoes.banco = "sem conexão com o banco";
    }
  }

  const ok = Object.values(verificacoes).every((v) => v === "ok");
  return Response.json(
    {
      ok,
      servico: "shopbike",
      versao: process.env.APP_VERSAO || "dev",
      ambiente: process.env.APP_AMBIENTE || "local",
      hora: new Date().toISOString(),
      verificacoes,
      ...detalhes,
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
