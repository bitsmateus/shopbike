/*
 * Esquema do banco (PostgreSQL + Drizzle).
 * Toda mudança aqui vira migração versionada: `npm run db:gerar` e o arquivo novo em drizzle/ vai para o Git.
 * As migrações rodam sozinhas quando o servidor sobe (src/instrumentation.ts).
 *
 * Convenções: nomes em português e snake_case; dinheiro em centavos (integer/bigint);
 * datas com fuso (timestamptz).
 */
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/** Parâmetros da loja (dados da loja, parcelas, faixas do antifraude…), chave → valor. */
export const configuracao = pgTable("configuracao", {
  chave: text("chave").primaryKey(),
  valor: jsonb("valor").notNull(),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  atualizadoPor: text("atualizado_por"),
});

/** Usuários do painel (equipe da loja e NX). Clientes da loja ficam em outra tabela. */
export const usuario = pgTable(
  "usuario",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nome: text("nome").notNull(),
    /** sempre minúsculo e sem espaços (normalizado no módulo auth) */
    email: text("email").notNull(),
    /** Argon2id no formato PHC ($argon2id$v=19$m=…) */
    senhaHash: text("senha_hash").notNull(),
    perfil: text("perfil").notNull().default("Administrador"),
    ativo: boolean("ativo").notNull().default(true),
    deveTrocarSenha: boolean("deve_trocar_senha").notNull().default(false),
    tentativasFalhas: integer("tentativas_falhas").notNull().default(0),
    bloqueadoAte: timestamp("bloqueado_ate", { withTimezone: true }),
    ultimoAcesso: timestamp("ultimo_acesso", { withTimezone: true }),
    senhaAlteradaEm: timestamp("senha_alterada_em", { withTimezone: true }).notNull().defaultNow(),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("usuario_email_unico").on(t.email)],
);

/** Sessões do painel. Guarda só o hash SHA-256 do token; o token fica apenas no cookie. */
export const sessao = pgTable(
  "sessao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    criadaEm: timestamp("criada_em", { withTimezone: true }).notNull().defaultNow(),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
    ultimoUso: timestamp("ultimo_uso", { withTimezone: true }).notNull().defaultNow(),
    ip: text("ip"),
    navegador: text("navegador"),
  },
  (t) => [uniqueIndex("sessao_token_unico").on(t.tokenHash), index("sessao_usuario").on(t.usuarioId)],
);
