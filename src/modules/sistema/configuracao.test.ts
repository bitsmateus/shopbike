import { describe, expect, it } from "vitest";
import { conferirConfiguracao } from "./configuracao";

const textos = (env: Record<string, string>) => conferirConfiguracao(env).map((p) => `${p.nivel}: ${p.texto}`);

const servidorBom = {
  APP_URL: "https://homolog.shopbike.com.br",
  DATABASE_URL: "postgres://shopbike:Uma-senha-forte@banco:5432/shopbike",
  MEILISEARCH_CHAVE: "chave-forte",
  BACKUP_PASTA: "/app/backups",
};

describe("conferência da configuração do servidor", () => {
  it("local não cobra nada", () => {
    expect(conferirConfiguracao({})).toEqual([]);
  });

  it("homologação correta não tem problema", () => {
    expect(conferirConfiguracao({ ...servidorBom, APP_AMBIENTE: "homologacao", HOMOLOG_SENHA: "x" })).toEqual([]);
  });

  it("homologação aberta, indexável e com valores de exemplo", () => {
    const t = textos({ APP_AMBIENTE: "homologacao", APP_URL: "http://1.2.3.4", DATABASE_URL: "postgres://shopbike:shopbike-local@banco:5432/shopbike", MEILISEARCH_CHAVE: "shopbike-local-chave-da-busca", LOJA_INDEXAVEL: "sim", EMAIL_PERMITIDOS: "*" });
    expect(t).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^erro: APP_URL sem https/),
        expect.stringMatching(/^erro: Senha do banco/),
        expect.stringMatching(/^erro: Chave da busca/),
        expect.stringMatching(/^erro: Homologação sem senha/),
        expect.stringMatching(/^erro: Homologação liberada para o Google/),
        expect.stringMatching(/^aviso: E-mail liberado/),
        expect.stringMatching(/^aviso: Backup diário/),
      ]),
    );
  });

  it("homologação avisa integrações que mexem em sistemas de verdade", () => {
    const t = textos({ ...servidorBom, APP_AMBIENTE: "homologacao", HOMOLOG_SENHA: "x", BRUNING_ENVIAR_PEDIDOS: "1", NX_CRM_LIGADO: "1", META_CAPI_TOKEN: "t" });
    expect(t).toHaveLength(3);
  });

  it("produção: senha de homologação, fora do Google e sem e-mail", () => {
    const t = textos({ ...servidorBom, APP_AMBIENTE: "producao", HOMOLOG_SENHA: "x", META_CAPI_TESTE: "TEST1", ADMIN_SENHA_INICIAL: "y" });
    expect(t).toHaveLength(5);
    expect(t.filter((x) => x.startsWith("erro"))).toEqual([expect.stringMatching(/E-mail não configurado/)]);
  });

  it("ambiente com erro de digitação", () => {
    expect(textos({ APP_AMBIENTE: "produção" })).toEqual([expect.stringMatching(/desconhecido/)]);
  });

  it("nunca mostra o valor de um segredo", () => {
    const env = { APP_AMBIENTE: "homologacao", DATABASE_URL: "postgres://shopbike:shopbike-local@banco/x", HOMOLOG_SENHA: "segredo-123", ADMIN_SENHA_INICIAL: "segredo-456" };
    expect(JSON.stringify(conferirConfiguracao(env))).not.toMatch(/segredo-|shopbike-local@/);
  });
});
