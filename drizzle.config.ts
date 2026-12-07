import { defineConfig } from "drizzle-kit";

// Gera as migrações em drizzle/ a partir de src/db/schema.ts (npm run db:gerar).
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
  strict: true,
  verbose: true,
});
