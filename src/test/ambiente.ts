/* Variáveis dos testes de integração (antes de qualquer import do código da aplicação). */
import { randomBytes } from "node:crypto";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.TOTP_CHAVE = randomBytes(32).toString("base64");
process.env.APP_URL = "http://teste.local";
// busca dos testes (Meilisearch próprio, índices com prefixo desta execução); sem ele, só a busca reserva
if (process.env.TEST_MEILISEARCH_URL) process.env.MEILISEARCH_URL = process.env.TEST_MEILISEARCH_URL;
else delete process.env.MEILISEARCH_URL;
delete process.env.MEILISEARCH_CHAVE;
process.env.MEILISEARCH_PREFIXO = `teste_${randomBytes(3).toString("hex")}_`;
// sem SMTP: os e-mails falham em silêncio (o envio é "depois da resposta" e só loga)
for (const k of ["SMTP_HOST", "SMTP_USUARIO", "SMTP_SENHA", "ADMIN_EMAIL", "ADMIN_SENHA_INICIAL"]) delete process.env[k];
// fotos dos testes numa pasta temporária própria (nunca na pasta de dados do dia a dia)
process.env.MIDIA_DIR = (await import("node:path")).join((await import("node:os")).tmpdir(), `shopbike-midia-teste-${randomBytes(4).toString("hex")}`);
// documentos do antifraude dos testes numa pasta temporária própria
process.env.DOCUMENTOS_DIR = (await import("node:path")).join((await import("node:os")).tmpdir(), `shopbike-documentos-teste-${randomBytes(4).toString("hex")}`);
// vitrine dos testes: pasta temporária própria (o arquivo da Etapa 0 que ela importaria fica lá)
process.env.VITRINE_DADOS_DIR = (await import("node:path")).join((await import("node:os")).tmpdir(), `shopbike-dados-teste-${randomBytes(4).toString("hex")}`);
