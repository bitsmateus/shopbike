import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import { auditoriaDe, codigoAgora, criarUsuario, db, relogio, usuarioPorId } from "@/test/apoio";
import { permissoesDaSessao } from "./permissao-proxy";
import {
  ativarAutenticador,
  entrar,
  gerarCodigosRecuperacao,
  pedirRedefinicao,
  prepararAutenticador,
  redefinicaoValida,
  redefinirSenha,
  sair,
  trocarSenha,
  validarToken,
  verificarCodigo,
  type NovoToken,
} from "./sessao";

const ctx = { ip: "10.0.0.1", navegador: "teste" };
let r: ReturnType<typeof relogio>;
beforeEach(() => {
  r = relogio();
});
afterEach(() => r.parar());

/** Faz o primeiro acesso inteiro e devolve o segredo do app e a sessão. */
async function primeiroAcesso(email: string, senha: string, lembrar = false) {
  const e = await entrar(email, senha, ctx);
  if (!e.ok || e.etapa !== "configurar") throw new Error("esperava configurar");
  const qr = await prepararAutenticador(e.desafio.token);
  const a = await ativarAutenticador(e.desafio.token, codigoAgora(qr!.segredo), lembrar, ctx);
  if (!a.ok) throw new Error(a.erro);
  return { segredo: qr!.segredo, sessao: a.sessao, dispositivo: a.dispositivo };
}

/** Login de quem já tem o autenticador: senha e código (avança o relógio para um código novo). */
async function login(email: string, senha: string, segredo: string, dispositivo?: string, lembrar = false) {
  const e = await entrar(email, senha, ctx, dispositivo);
  if (!e.ok) throw new Error(e.motivo);
  if (e.etapa === "sessao") return { sessao: e.sessao, pulouCodigo: true as const };
  r.avancar(30);
  const v = await verificarCodigo(e.desafio.token, codigoAgora(segredo), lembrar, ctx);
  if (!v.ok) throw new Error(v.erro);
  return { sessao: v.sessao, dispositivo: v.dispositivo, pulouCodigo: false as const };
}

describe("entrar com senha", () => {
  it("e-mail sem acesso e senha errada dão a mesma resposta", async () => {
    const u = await criarUsuario();
    expect(await entrar("ninguem@exemplo.com", "x", ctx)).toEqual({ ok: false, motivo: "credenciais" });
    expect(await entrar(u.email, "errada", ctx)).toEqual({ ok: false, motivo: "credenciais" });
    expect(await auditoriaDe(u.id)).toContain("auth.senha_errada");
  });

  it("aceita o e-mail com maiúsculas e espaços", async () => {
    const u = await criarUsuario();
    const e = await entrar(`  ${u.email.toUpperCase()} `, u.senha, ctx);
    expect(e).toMatchObject({ ok: true, etapa: "configurar" });
  });

  it("5 senhas erradas bloqueiam por 15 minutos, mesmo com a senha certa depois", async () => {
    const u = await criarUsuario();
    for (let i = 0; i < 4; i++) expect(await entrar(u.email, "errada", ctx)).toMatchObject({ motivo: "credenciais" });
    expect(await entrar(u.email, "errada", ctx)).toMatchObject({ ok: false, motivo: "bloqueado", minutos: 15 });
    expect(await entrar(u.email, u.senha, ctx)).toMatchObject({ ok: false, motivo: "bloqueado" });
    expect(await auditoriaDe(u.id)).toContain("auth.usuario_bloqueado");
  });

  it("acesso desativado não entra", async () => {
    const u = await criarUsuario();
    await db().update(schema.usuario).set({ ativo: false }).where(eq(schema.usuario.id, u.id));
    expect(await entrar(u.email, u.senha, ctx)).toMatchObject({ ok: false, motivo: "inativo" });
  });
});

describe("Google Authenticator", () => {
  it("primeiro acesso: configura, guarda o segredo criptografado e entra", async () => {
    const u = await criarUsuario();
    const { segredo, sessao } = await primeiroAcesso(u.email, u.senha);
    const salvo = await usuarioPorId(u.id);
    expect(salvo.totpAtivo).toBe(true);
    expect(salvo.totpSegredo).toMatch(/^v1\./);
    expect(salvo.totpSegredo).not.toContain(segredo);
    const s = await validarToken(sessao.token);
    expect(s).toMatchObject({ id: u.id, perfil: "Administrador" });
    expect(s!.permissoes).toContain("usuarios");
  });

  it("código errado na ativação não ativa", async () => {
    const u = await criarUsuario();
    const e = await entrar(u.email, u.senha, ctx);
    if (!e.ok || e.etapa !== "configurar") throw new Error();
    await prepararAutenticador(e.desafio.token);
    expect(await ativarAutenticador(e.desafio.token, "000000", false, ctx)).toMatchObject({ ok: false });
    expect((await usuarioPorId(u.id)).totpAtivo).toBe(false);
  });

  it("depois de ativado, a senha leva ao código e o mesmo código não serve duas vezes", async () => {
    const u = await criarUsuario();
    const { segredo } = await primeiroAcesso(u.email, u.senha);
    const usado = codigoAgora(segredo);
    const e = await entrar(u.email, u.senha, ctx);
    expect(e).toMatchObject({ ok: true, etapa: "verificar" });
    if (!e.ok || e.etapa !== "verificar") throw new Error();
    expect(await verificarCodigo(e.desafio.token, usado, false, ctx)).toMatchObject({ ok: false });
    r.avancar(30);
    expect(await verificarCodigo(e.desafio.token, codigoAgora(segredo), false, ctx)).toMatchObject({ ok: true });
  });

  it("5 códigos errados exigem a senha de novo", async () => {
    const u = await criarUsuario();
    await primeiroAcesso(u.email, u.senha);
    const e = await entrar(u.email, u.senha, ctx);
    if (!e.ok || e.etapa !== "verificar") throw new Error();
    for (let i = 0; i < 4; i++) {
      const tentativa = await verificarCodigo(e.desafio.token, "000000", false, ctx);
      expect(tentativa.ok).toBe(false);
      expect(!tentativa.ok && tentativa.recomecar).toBeFalsy();
    }
    expect(await verificarCodigo(e.desafio.token, "000000", false, ctx)).toMatchObject({ ok: false, recomecar: true });
  });

  it("código de recuperação funciona uma vez e conta os que restam", async () => {
    const u = await criarUsuario();
    await primeiroAcesso(u.email, u.senha);
    const codigos = await gerarCodigosRecuperacao(u, ctx);
    const e1 = await entrar(u.email, u.senha, ctx);
    if (!e1.ok || e1.etapa !== "verificar") throw new Error();
    expect(await verificarCodigo(e1.desafio.token, codigos[3].toLowerCase(), false, ctx)).toMatchObject({ ok: true, codigosRestantes: 9 });
    const e2 = await entrar(u.email, u.senha, ctx);
    if (!e2.ok || e2.etapa !== "verificar") throw new Error();
    expect(await verificarCodigo(e2.desafio.token, codigos[3], false, ctx)).toMatchObject({ ok: false });
  });

  it("gerar códigos novos invalida os antigos", async () => {
    const u = await criarUsuario();
    await primeiroAcesso(u.email, u.senha);
    const velhos = await gerarCodigosRecuperacao(u, ctx);
    await gerarCodigosRecuperacao(u, ctx);
    const e = await entrar(u.email, u.senha, ctx);
    if (!e.ok || e.etapa !== "verificar") throw new Error();
    expect(await verificarCodigo(e.desafio.token, velhos[0], false, ctx)).toMatchObject({ ok: false });
  });
});

describe("lembrar este computador por 30 dias", () => {
  it("com o computador lembrado, a senha entra direto", async () => {
    const u = await criarUsuario();
    const { segredo } = await primeiroAcesso(u.email, u.senha);
    const l = await login(u.email, u.senha, segredo, undefined, true);
    expect(l.dispositivo).toBeDefined();
    const depois = await login(u.email, u.senha, segredo, (l.dispositivo as NovoToken).token);
    expect(depois.pulouCodigo).toBe(true);
    // senha errada continua barrada no computador lembrado
    expect(await entrar(u.email, "errada", ctx, (l.dispositivo as NovoToken).token)).toMatchObject({ ok: false });
  });

  it("o computador lembrado de uma pessoa não serve para outra", async () => {
    const a = await criarUsuario();
    const b = await criarUsuario();
    const { dispositivo } = await primeiroAcesso(a.email, a.senha, true);
    await primeiroAcesso(b.email, b.senha);
    expect(await entrar(b.email, b.senha, ctx, dispositivo!.token)).toMatchObject({ ok: true, etapa: "verificar" });
  });

  it("o cookie do computador vale 30 dias", async () => {
    const u = await criarUsuario();
    const { dispositivo } = await primeiroAcesso(u.email, u.senha, true);
    const dias = (dispositivo!.expiraEm.getTime() - Date.now()) / 86_400_000;
    expect(Math.round(dias)).toBe(30);
  });
});

describe("sessão e senha", () => {
  it("sair invalida a sessão", async () => {
    const u = await criarUsuario();
    const { sessao } = await primeiroAcesso(u.email, u.senha);
    await sair(sessao.token, ctx);
    expect(await validarToken(sessao.token)).toBeNull();
  });

  it("trocar a senha derruba as outras sessões e esquece os computadores; a atual continua", async () => {
    const u = await criarUsuario();
    const { segredo, sessao } = await primeiroAcesso(u.email, u.senha, true);
    const outra = await login(u.email, u.senha, segredo);
    const atual = (await validarToken(sessao.token))!;
    expect(await trocarSenha(atual, "errada", "NovaSenha#1", "NovaSenha#1", ctx)).toMatchObject({ ok: false });
    expect(await trocarSenha(atual, u.senha, "NovaSenha#1", "Diferente#1", ctx)).toMatchObject({ ok: false });
    expect(await trocarSenha(atual, u.senha, "NovaSenha#1", "NovaSenha#1", ctx)).toEqual({ ok: true });
    expect(await validarToken(sessao.token)).not.toBeNull();
    expect(await validarToken(outra.sessao.token)).toBeNull();
    expect(await db().select().from(schema.dispositivoConfiavel).where(eq(schema.dispositivoConfiavel.usuarioId, u.id))).toHaveLength(0);
    expect(await entrar(u.email, u.senha, ctx)).toMatchObject({ ok: false });
  });

  it("o banco guarda só o hash do token, nunca o token", async () => {
    const u = await criarUsuario();
    const { sessao } = await primeiroAcesso(u.email, u.senha);
    const linhas = await db().select().from(schema.sessao).where(eq(schema.sessao.usuarioId, u.id));
    expect(linhas.some((l) => l.tokenHash === sessao.token)).toBe(false);
    expect(linhas[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("esqueci a senha", () => {
  it("e-mail sem acesso não gera link", async () => {
    expect(await pedirRedefinicao("ninguem@exemplo.com", ctx)).toBeNull();
  });

  it("link troca a senha, derruba as sessões e só funciona uma vez", async () => {
    const u = await criarUsuario();
    const { sessao } = await primeiroAcesso(u.email, u.senha);
    const p = (await pedirRedefinicao(u.email, ctx))!;
    expect(await redefinicaoValida(p.token)).toEqual({ nome: u.nome, convite: false });
    expect(await redefinirSenha(p.token, "curta", "curta", ctx)).toMatchObject({ ok: false });
    expect(await redefinirSenha(p.token, "Redefinida#1", "Redefinida#1", ctx)).toMatchObject({ ok: true, convite: false });
    expect(await validarToken(sessao.token)).toBeNull();
    expect(await redefinirSenha(p.token, "Outra#12345", "Outra#12345", ctx)).toMatchObject({ ok: false, expirado: true });
    // a senha nova entra, mas continua pedindo o código do app
    expect(await entrar(u.email, "Redefinida#1", ctx)).toMatchObject({ ok: true, etapa: "verificar" });
  });

  it("pedir de novo invalida o link anterior", async () => {
    const u = await criarUsuario();
    const a = (await pedirRedefinicao(u.email, ctx))!;
    await pedirRedefinicao(u.email, ctx);
    expect(await redefinicaoValida(a.token)).toBeNull();
  });

  it("no máximo 3 pedidos por hora", async () => {
    const u = await criarUsuario();
    for (let i = 0; i < 3; i++) expect(await pedirRedefinicao(u.email, ctx)).not.toBeNull();
    expect(await pedirRedefinicao(u.email, ctx)).toBeNull();
  });

  it("redefinir desbloqueia quem errou a senha 5 vezes", async () => {
    const u = await criarUsuario();
    for (let i = 0; i < 5; i++) await entrar(u.email, "errada", ctx);
    const p = (await pedirRedefinicao(u.email, ctx))!;
    await redefinirSenha(p.token, "Redefinida#1", "Redefinida#1", ctx);
    expect(await entrar(u.email, "Redefinida#1", ctx)).toMatchObject({ ok: true });
  });
});

describe("permissões na sessão (proxy)", () => {
  it("devolve as permissões do perfil e nada para sessão inválida", async () => {
    const u = await criarUsuario({ perfil: "Vendedor" });
    const { sessao } = await primeiroAcesso(u.email, u.senha);
    expect((await permissoesDaSessao(sessao.token))?.sort()).toEqual(["clientes", "links", "vendas.proprias"]);
    expect(await permissoesDaSessao("token-que-nao-existe")).toBeNull();
    await db().update(schema.usuario).set({ ativo: false }).where(eq(schema.usuario.id, u.id));
    expect(await permissoesDaSessao(sessao.token)).toBeNull();
  });
});
