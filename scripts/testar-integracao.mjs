// Roda os testes de integração. Sem TEST_DATABASE_URL, usa o banco "teste" do docker-compose.dev.yml.
// Uso: docker compose -f docker-compose.dev.yml up -d teste  →  npm run test:integracao
import { spawnSync } from "node:child_process";

const env = { ...process.env, TEST_DATABASE_URL: process.env.TEST_DATABASE_URL || "postgres://shopbike:shopbike@localhost:55432/shopbike_teste" };
const r = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "--project", "integracao", ...process.argv.slice(2)], { stdio: "inherit", env });
process.exit(r.status ?? 1);
