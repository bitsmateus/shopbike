import { access, constants } from "node:fs/promises";
import path from "node:path";

/*
 * Verificação de saúde para o Easypanel e o monitor de uptime.
 * 200 = tudo certo; 503 = alguma dependência falhou (o corpo diz qual).
 * Não expõe dados pessoais nem segredos.
 */
export async function GET() {
  const verificacoes: Record<string, "ok" | string> = {};

  // pasta de dados da vitrine (volume persistente no Easypanel)
  const pasta = path.resolve(process.env.VITRINE_DADOS_DIR || path.join(process.cwd(), "data"));
  try {
    await access(pasta, constants.W_OK);
    verificacoes.dados = "ok";
  } catch {
    verificacoes.dados = "pasta de dados sem permissão de escrita";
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
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
