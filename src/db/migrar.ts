/*
 * Aplica as migrações pendentes (pasta drizzle/) ao subir o servidor.
 * - Espera o banco: tenta de novo por ~1 minuto (banco e aplicação costumam subir juntos).
 * - Lock do Postgres: duas instâncias subindo juntas não migram ao mesmo tempo.
 */
import path from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { gerarHash } from "../modules/auth/senha";

const LOCK = 74_271_001; // número fixo do lock de migração da ShopBike
const TENTATIVAS = 8; // 1s, 2s, 4s, 8s, 10s, 10s, 10s, 10s ≈ 55s

const log = (nivel: string, evento: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ nivel, evento, ...extra }));

export async function migrarBanco(url: string) {
  const pasta = path.join(/* turbopackIgnore: true */ process.cwd(), "drizzle");
  for (let tentativa = 1; ; tentativa++) {
    const sql = postgres(url, { max: 1, connect_timeout: 10, onnotice: () => {} });
    const inicio = Date.now();
    try {
      await sql`select pg_advisory_lock(${LOCK})`;
      try {
        await migrate(drizzle(sql), { migrationsFolder: pasta });
        const [{ total }] = await sql<{ total: number }[]>`select count(*)::int as total from drizzle.__drizzle_migrations`;
        log("info", "banco.migrado", { migracoes: total, ms: Date.now() - inicio });
        await criarAdminInicial(sql);
        return;
      } finally {
        await sql`select pg_advisory_unlock(${LOCK})`.catch(() => {});
      }
    } catch (erro) {
      const motivo = erro instanceof Error ? erro.message : String(erro);
      // erro dentro de uma migração (SQL inválido) não melhora esperando: falha na hora
      const deConexao = /connect|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|timeout|password|authentication|starting up|terminat/i.test(motivo);
      if (!deConexao || tentativa >= TENTATIVAS) {
        log("erro", "banco.migracao_falhou", { tentativa, motivo });
        throw erro;
      }
      const espera = Math.min(10_000, 1_000 * 2 ** (tentativa - 1));
      log("aviso", "banco.aguardando", { tentativa, motivo, proximaEmMs: espera });
      await esperar(espera);
    } finally {
      await sql.end({ timeout: 5 }).catch(() => {});
    }
  }
}

/**
 * Primeiro administrador: só quando o banco não tem nenhum usuário, a partir de
 * ADMIN_EMAIL e ADMIN_SENHA_INICIAL. Ele troca a senha no primeiro acesso.
 */
async function criarAdminInicial(sql: postgres.Sql) {
  const [{ total }] = await sql<{ total: number }[]>`select count(*)::int as total from usuario`;
  if (total > 0) return;
  const email = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  const senha = process.env.ADMIN_SENHA_INICIAL ?? "";
  if (!email || !senha) return log("aviso", "auth.sem_usuarios", { msg: "Nenhum usuário no painel: defina ADMIN_EMAIL e ADMIN_SENHA_INICIAL" });
  if (senha.length < 8) return log("aviso", "auth.admin_inicial_recusado", { msg: "ADMIN_SENHA_INICIAL precisa ter pelo menos 8 caracteres" });
  const [novo] = await sql<{ id: string }[]>`
    insert into usuario (nome, email, senha_hash, perfil, deve_trocar_senha)
    values ('Administrador', ${email}, ${await gerarHash(senha)}, 'Administrador', true)
    on conflict do nothing returning id`;
  if (novo) log("info", "auth.admin_inicial_criado", { usuario: novo.id });
}

/** Migra ou encerra o processo (o Docker/Easypanel reinicia o container). */
export async function migrarOuEncerrar(url: string) {
  try {
    await migrarBanco(url);
  } catch {
    // o motivo já foi registrado em migrarBanco
    process.exit(1);
  }
}
