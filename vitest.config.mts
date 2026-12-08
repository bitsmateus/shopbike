import path from "node:path";
import { defineConfig } from "vitest/config";

/*
 * Testes automáticos.
 *  - unidade:    regras puras (*.test.ts), sem banco. `npm test`
 *  - integracao: fluxos com um PostgreSQL de verdade (*.integracao.test.ts). `npm run test:integracao`
 *                Exige TEST_DATABASE_URL apontando para um banco cujo nome contém "teste":
 *                as tabelas são apagadas a cada execução. Nunca use o banco do dia a dia.
 */
const alias = {
  "@": path.resolve(import.meta.dirname, "src"),
  // "server-only" só faz sentido dentro do Next; nos testes vira um módulo vazio
  "server-only": path.resolve(import.meta.dirname, "src/test/vazio.ts"),
};

export default defineConfig({
  resolve: { alias },
  test: {
    // o cache de módulos em disco (node_modules/.vitest-cache) às vezes sai corrompido quando vários
    // workers compilam ao mesmo tempo, e aí TODO arquivo falha com "reading 'config'". Desligado (DECISOES 08/12/2026).
    fsModuleCache: false,
    projects: [
      {
        resolve: { alias },
        test: { name: "unidade", environment: "node", include: ["src/**/*.test.ts"], exclude: ["src/**/*.integracao.test.ts", "node_modules/**"] },
      },
      {
        resolve: { alias },
        test: {
          name: "integracao",
          environment: "node",
          include: ["src/**/*.integracao.test.ts"],
          globalSetup: ["src/test/preparar-banco.ts"],
          setupFiles: ["src/test/ambiente.ts"],
          fileParallelism: false,
          // os registros JSON do sistema (login, e-mail…) poluem a saída; erros de verdade continuam aparecendo
          onConsoleLog: (log) => !log.startsWith('{"nivel":"info"') && !log.startsWith('{"nivel":"aviso"'),
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
