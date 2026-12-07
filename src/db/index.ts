/*
 * Conexão com o PostgreSQL (driver `postgres`, JavaScript puro, sem binário nativo).
 * Só existe no servidor. A URL vem de DATABASE_URL; sem ela, banco() devolve null
 * (o protótipo ainda funciona sem banco até o Passo 3).
 */
import "server-only";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import * as schema from "./schema";

type Banco = { db: PostgresJsDatabase<typeof schema>; sql: Sql };

// guarda a conexão entre recarregamentos do `next dev`
const global = globalThis as unknown as { __shopbikeBanco?: Banco };

export function bancoConfigurado() {
  return Boolean(process.env.DATABASE_URL);
}

export function banco(): Banco | null {
  if (!process.env.DATABASE_URL) return null;
  if (!global.__shopbikeBanco) {
    const sql = postgres(process.env.DATABASE_URL, {
      max: Number(process.env.DATABASE_POOL_MAX || 10),
      idle_timeout: 30,
      connect_timeout: 10,
      onnotice: () => {},
    });
    global.__shopbikeBanco = { db: drizzle(sql, { schema }), sql };
  }
  return global.__shopbikeBanco;
}

export { schema };
