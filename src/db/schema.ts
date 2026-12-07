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
    /** segredo do app autenticador, criptografado com AES-256-GCM (TOTP_CHAVE) */
    totpSegredo: text("totp_segredo"),
    totpAtivo: boolean("totp_ativo").notNull().default(false),
    /** último passo de 30 s aceito: o mesmo código não serve duas vezes */
    totpUltimoPasso: integer("totp_ultimo_passo").notNull().default(0),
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

/** Login no meio do caminho: senha certa, falta o código do autenticador. Vale 10 minutos. */
export const desafioLogin = pgTable("desafio_login", {
  id: uuid("id").primaryKey().defaultRandom(),
  tokenHash: text("token_hash").notNull().unique(),
  usuarioId: uuid("usuario_id")
    .notNull()
    .references(() => usuario.id, { onDelete: "cascade" }),
  expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
  tentativas: integer("tentativas").notNull().default(0),
});

/** Códigos de recuperação (uso único), para quando o celular some. Só o hash fica no banco. */
export const codigoRecuperacao = pgTable(
  "codigo_recuperacao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    codigoHash: text("codigo_hash").notNull(),
    usadoEm: timestamp("usado_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("codigo_recuperacao_usuario").on(t.usuarioId)],
);

/** "Lembrar este computador por 30 dias": dispensa o código do autenticador nesse navegador. */
export const dispositivoConfiavel = pgTable(
  "dispositivo_confiavel",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
    ultimoUso: timestamp("ultimo_uso", { withTimezone: true }).notNull().defaultNow(),
    ip: text("ip"),
    navegador: text("navegador"),
  },
  (t) => [index("dispositivo_usuario").on(t.usuarioId)],
);

/** Pedidos de "esqueci a senha". Link de uso único, vale 30 minutos. */
export const redefinicaoSenha = pgTable(
  "redefinicao_senha",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
    usadoEm: timestamp("usado_em", { withTimezone: true }),
    ip: text("ip"),
  },
  (t) => [index("redefinicao_usuario").on(t.usuarioId)],
);
