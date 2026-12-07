/*
 * Prepara o banco dos testes de integração: confere que é um banco de teste,
 * apaga tudo e aplica as migrações do zero (as mesmas do servidor).
 */
import postgres from "postgres";
import { migrarBanco } from "../db/migrar";

export default async function preparar() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("Defina TEST_DATABASE_URL (banco só para testes, com \"teste\" no nome). Ver docs/TESTES.md.");
  const nome = new URL(url).pathname.slice(1);
  if (!/teste/i.test(nome)) throw new Error(`Recusado: o banco "${nome}" não tem "teste" no nome. Os testes apagam todas as tabelas.`);

  const sql = postgres(url, { max: 1, onnotice: () => {} });
  await sql.unsafe("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;");
  await sql.end();
  delete process.env.ADMIN_EMAIL; // o banco de teste começa sem usuários
  await migrarBanco(url);
}
