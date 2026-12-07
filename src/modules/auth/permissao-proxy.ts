/*
 * Conferência de permissão usada pelo proxy.ts (roda em toda requisição, inclusive na
 * navegação por link dentro do painel, que não recalcula layouts nem templates).
 * Sem "server-only" e sem o @/db: o proxy é empacotado à parte; usa o driver direto.
 */
import { createHash } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { permissoesEfetivas } from "./permissoes";

const global = globalThis as unknown as { __sbProxySql?: Sql };

function sql() {
  if (!process.env.DATABASE_URL) return null;
  global.__sbProxySql ??= postgres(process.env.DATABASE_URL, { max: 3, idle_timeout: 30, connect_timeout: 5, onnotice: () => {} });
  return global.__sbProxySql;
}

/** Permissões da sessão do cookie, ou null se a sessão não vale (o layout manda para o login). */
export async function permissoesDaSessao(token: string): Promise<string[] | null> {
  const db = sql();
  if (!db || token.length > 100) return null;
  const hash = createHash("sha256").update(token).digest("hex");
  const linhas = await db<{ perfil: string; permissoes: string[] }[]>`
    select u.perfil, p.permissoes
      from sessao s
      join usuario u on u.id = s.usuario_id
      join perfil p on p.nome = u.perfil
     where s.token_hash = ${hash} and s.expira_em > now() and u.ativo
     limit 1`;
  return linhas[0] ? permissoesEfetivas(linhas[0].perfil, linhas[0].permissoes) : null;
}
