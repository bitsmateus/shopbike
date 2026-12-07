/*
 * Esquema do banco (PostgreSQL + Drizzle).
 * Toda mudança aqui vira migração versionada: `npm run db:gerar` e o arquivo novo em drizzle/ vai para o Git.
 * As migrações rodam sozinhas quando o servidor sobe (src/instrumentation.ts).
 *
 * Convenções: nomes em português e snake_case; dinheiro em centavos (integer/bigint);
 * datas com fuso (timestamptz).
 */
import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Parâmetros da loja (dados da loja, parcelas, faixas do antifraude…), chave → valor. */
export const configuracao = pgTable("configuracao", {
  chave: text("chave").primaryKey(),
  valor: jsonb("valor").notNull(),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  atualizadoPor: text("atualizado_por"),
});
