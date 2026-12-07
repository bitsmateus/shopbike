/*
 * Roda uma vez quando o servidor sobe, antes de atender.
 * Com DATABASE_URL, aplica as migrações do banco (esperando o banco por até ~1 minuto).
 * Se não conseguir, o processo encerra com erro: o Docker/Easypanel reinicia o container,
 * em vez de deixar um servidor de pé respondendo erro em tudo.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (!process.env.DATABASE_URL) {
    console.log(JSON.stringify({ nivel: "aviso", evento: "banco.nao_configurado", msg: "DATABASE_URL vazia: servidor sem banco" }));
    return;
  }
  const { migrarOuEncerrar } = await import("./db/migrar");
  await migrarOuEncerrar(process.env.DATABASE_URL);
}
