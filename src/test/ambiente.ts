/* Variáveis dos testes de integração (antes de qualquer import do código da aplicação). */
import { randomBytes } from "node:crypto";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.TOTP_CHAVE = randomBytes(32).toString("base64");
process.env.APP_URL = "http://teste.local";
// sem SMTP: os e-mails falham em silêncio (o envio é "depois da resposta" e só loga)
for (const k of ["SMTP_HOST", "SMTP_USUARIO", "SMTP_SENHA", "ADMIN_EMAIL", "ADMIN_SENHA_INICIAL"]) delete process.env[k];
// fotos dos testes numa pasta temporária própria (nunca na pasta de dados do dia a dia)
process.env.MIDIA_DIR = (await import("node:path")).join((await import("node:os")).tmpdir(), `shopbike-midia-teste-${randomBytes(4).toString("hex")}`);
