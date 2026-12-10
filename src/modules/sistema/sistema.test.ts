import { describe, expect, it } from "vitest";
import { situacaoDaCopia, situacaoDoBackup, type UltimoBackup } from "./backup";
import { assinaturaDoErro, caminhoSemBusca, limparTexto } from "./erros";

describe("limpeza de dados pessoais nos erros", () => {
  it("apaga e-mail, CPF, cartão, telefone e tokens", () => {
    const t = limparTexto("falhou para maria.silva@gmail.com cpf 123.456.789-09 cartão 4111 1111 1111 1111 tel (48) 99812-4410 token=abc123def");
    expect(t).not.toMatch(/maria|123\.456|4111|99812|abc123def/);
    expect(t).toContain("[e-mail]");
    expect(t).toContain("[número]");
    expect(t).toContain("token=[oculto]");
  });

  it("apaga sequências longas que parecem segredo", () => {
    expect(limparTexto("valor eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9xyz recebido")).toBe("valor [token] recebido");
    expect(limparTexto("chave eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9xyz")).toBe("chave [oculto]");
  });

  it("oculta senha e token em formato JSON e de cabeçalho", () => {
    expect(limparTexto('{"senha": "Pedal#2026"}')).toBe('{"senha": "[oculto]"}');
    expect(limparTexto("Authorization: Bearer")).toBe("Authorization: [oculto]");
  });

  it("mantém o que ajuda a entender o erro", () => {
    expect(limparTexto("Unexpected token '<', \"<html>\" is not valid JSON")).toBe("Unexpected token '<', \"<html>\" is not valid JSON");
    expect(limparTexto("Cannot read properties of undefined (reading 'nome')")).toBe("Cannot read properties of undefined (reading 'nome')");
    expect(limparTexto("pedido 48213 não encontrado")).toBe("pedido 48213 não encontrado");
  });

  it("tira a busca do caminho (o link de senha leva token)", () => {
    expect(caminhoSemBusca("/admin/redefinir-senha?token=segredo")).toBe("/admin/redefinir-senha");
  });

  it("agrupa o mesmo erro com números diferentes, separa lugares diferentes", () => {
    expect(assinaturaDoErro("/admin/pedidos", "pedido 123 falhou")).toBe(assinaturaDoErro("/admin/pedidos", "pedido 456 falhou"));
    expect(assinaturaDoErro("/admin/pedidos", "x")).not.toBe(assinaturaDoErro("/admin/clientes", "x"));
  });
});

describe("situação do backup", () => {
  const base: UltimoBackup = { quando: "2026-12-07T06:00:00Z", backup: "20261207-030000", banco: "", tamanhoBanco: 1, dados: "", tamanhoDados: 1, conferido: true, tabelas: 12, linhas: 50, migracoes: 5, segundos: 2, erro: null };
  const agora = new Date("2026-12-07T12:00:00Z").getTime();

  it("em dia quando o último conferido tem menos de 26 h", () => {
    expect(situacaoDoBackup(base, agora)).toEqual({ estado: "ok", horas: 6 });
  });
  it("atrasado a partir de 26 h", () => {
    expect(situacaoDoBackup(base, agora + 20 * 3_600_000).estado).toBe("atrasado");
  });
  it("não conferido vale como problema mesmo sendo recente", () => {
    expect(situacaoDoBackup({ ...base, conferido: false }, agora).estado).toBe("nao_conferido");
  });
  it("sem backup", () => {
    expect(situacaoDoBackup(null, agora).estado).toBe("sem_backup");
  });
});

describe("cópia do backup fora do servidor", () => {
  const base: UltimoBackup = { quando: "2026-12-10T06:00:00Z", backup: "20261210-030000", banco: "", tamanhoBanco: 1, dados: "", tamanhoDados: 1, conferido: true, tabelas: 12, linhas: 50, migracoes: 5, segundos: 2, erro: null };
  it("backup antigo (sem o campo) ou sem BACKUP_R2_*: desligada", () => {
    expect(situacaoDaCopia(base)).toBe("desligada");
    expect(situacaoDaCopia({ ...base, fora: { ligado: false, enviado: false, diasGuardados: 30, erro: null } })).toBe("desligada");
  });
  it("enviada ou falhou", () => {
    expect(situacaoDaCopia({ ...base, fora: { ligado: true, enviado: true, diasGuardados: 30, erro: null } })).toBe("ok");
    expect(situacaoDaCopia({ ...base, fora: { ligado: true, enviado: false, diasGuardados: 30, erro: "falhou envio" } })).toBe("falhou");
  });
  it("sem backup: nada a dizer", () => {
    expect(situacaoDaCopia(null)).toBeNull();
  });
});
