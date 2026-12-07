import { describe, expect, it } from "vitest";
import { and, count, eq } from "drizzle-orm";
import { schema } from "@/db";
import { listarAuditoria } from "@/modules/auditoria";
import { redefinicaoValida, redefinirSenha, type UsuarioSessao } from "@/modules/auth/sessao";
import { auditoriaDe, criarUsuario, db, usuarioPorId } from "@/test/apoio";
import { alterarUsuario, convidar, definirAtivo, listarPerfis, listarUsuarios, redefinirAutenticador, salvarPerfil } from "./servico";

const ctx = { ip: "10.0.0.2" };
const comoSessao = (u: Awaited<ReturnType<typeof criarUsuario>>): UsuarioSessao => ({ id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, permissoes: [], deveTrocarSenha: false, sessaoId: "00000000-0000-0000-0000-000000000000" });

async function sessoesDe(id: string) {
  return db().select().from(schema.sessao).where(eq(schema.sessao.usuarioId, id));
}

describe("convite", () => {
  it("cria o acesso com o perfil escolhido e um link de 7 dias para a senha", async () => {
    const admin = comoSessao(await criarUsuario());
    const email = `convidado.${Date.now()}@exemplo.com`;
    expect(await convidar(admin, { nome: "  Ana   Vendedora ", email: email.toUpperCase(), perfil: "Vendedor" }, ctx)).toMatchObject({ ok: true });
    const [u] = await db().select().from(schema.usuario).where(eq(schema.usuario.email, email));
    expect(u).toMatchObject({ nome: "Ana Vendedora", perfil: "Vendedor", ativo: true, totpAtivo: false });
    const [link] = await db().select().from(schema.redefinicaoSenha).where(and(eq(schema.redefinicaoSenha.usuarioId, u.id), eq(schema.redefinicaoSenha.tipo, "convite")));
    expect(Math.round((link.expiraEm.getTime() - Date.now()) / 86_400_000)).toBe(7);
    // a lista da equipe mostra o convite em aberto, e o perfil conta quem está nele
    expect((await listarUsuarios()).find((x) => x.id === u.id)?.conviteAberto).toBe(true);
    const [{ n }] = await db().select({ n: count() }).from(schema.usuario).where(and(eq(schema.usuario.perfil, "Vendedor"), eq(schema.usuario.ativo, true)));
    expect((await listarPerfis()).find((p) => p.nome === "Vendedor")?.usuarios).toBe(n);
    expect(n).toBeGreaterThan(0);
    expect(await auditoriaDe(admin.id)).toContain("usuario.convidado");
  });

  it("recusa e-mail repetido, e-mail inválido e perfil inexistente", async () => {
    const admin = comoSessao(await criarUsuario());
    const existente = await criarUsuario();
    expect(await convidar(admin, { nome: "X", email: existente.email, perfil: "Vendedor" }, ctx)).toMatchObject({ ok: false });
    expect(await convidar(admin, { nome: "Fulano", email: "sem-arroba", perfil: "Vendedor" }, ctx)).toMatchObject({ ok: false });
    expect(await convidar(admin, { nome: "Fulano", email: `a${Date.now()}@exemplo.com`, perfil: "Dono" }, ctx)).toMatchObject({ ok: false });
  });

  it("o link do convite cria a senha", async () => {
    const admin = comoSessao(await criarUsuario());
    const email = `conv2.${Date.now()}@exemplo.com`;
    await convidar(admin, { nome: "Beto", email, perfil: "Vendedor" }, ctx);
    const [u] = await db().select().from(schema.usuario).where(eq(schema.usuario.email, email));
    // o token só vai no e-mail; aqui pegamos um novo pelo mesmo caminho do "reenviar"
    const { criarLinkSenha } = await import("@/modules/auth/sessao");
    const token = await criarLinkSenha(u.id, "convite", ctx);
    expect(await redefinicaoValida(token)).toEqual({ nome: "Beto", convite: true });
    expect(await redefinirSenha(token, "MinhaSenha#1", "MinhaSenha#1", ctx)).toMatchObject({ ok: true, convite: true });
  });
});

describe("travas da equipe", () => {
  it("ninguém se desativa nem tira o próprio perfil de Administrador", async () => {
    const eu = comoSessao(await criarUsuario());
    expect(await definirAtivo(eu, eu.id, false, ctx)).toMatchObject({ ok: false });
    expect(await alterarUsuario(eu, eu.id, { nome: eu.nome, perfil: "Vendedor" }, ctx)).toMatchObject({ ok: false });
    expect(await redefinirAutenticador(eu, eu.id, ctx)).toMatchObject({ ok: false });
  });

  it("sempre sobra pelo menos um Administrador ativo", async () => {
    // deixa só um administrador ativo no banco de teste
    await db().update(schema.usuario).set({ ativo: false }).where(eq(schema.usuario.perfil, "Administrador"));
    const unico = await criarUsuario();
    const outro = comoSessao(await criarUsuario({ perfil: "Vendedor" }));
    const comPermissao = { ...outro, permissoes: ["usuarios" as const] };
    expect(await definirAtivo(comPermissao, unico.id, false, ctx)).toMatchObject({ ok: false, erro: expect.stringMatching(/Administrador ativo/) });
    expect(await alterarUsuario(comPermissao, unico.id, { nome: unico.nome, perfil: "Vendedor" }, ctx)).toMatchObject({ ok: false });
    // com um segundo administrador, pode
    await criarUsuario();
    expect(await alterarUsuario(comPermissao, unico.id, { nome: unico.nome, perfil: "Vendedor" }, ctx)).toMatchObject({ ok: true });
  });

  it("desativar derruba as sessões na hora; reativar volta a deixar entrar", async () => {
    const admin = comoSessao(await criarUsuario());
    const alvo = await criarUsuario({ perfil: "Vendedor" });
    await db().insert(schema.sessao).values({ tokenHash: "x".repeat(64), usuarioId: alvo.id, expiraEm: new Date(Date.now() + 3_600_000) });
    expect(await definirAtivo(admin, alvo.id, false, ctx)).toMatchObject({ ok: true });
    expect(await sessoesDe(alvo.id)).toHaveLength(0);
    expect((await usuarioPorId(alvo.id)).ativo).toBe(false);
    expect(await definirAtivo(admin, alvo.id, true, ctx)).toMatchObject({ ok: true });
    expect(await auditoriaDe(admin.id)).toEqual(expect.arrayContaining(["usuario.desativado", "usuario.reativado"]));
  });

  it("redefinir o autenticador desliga o app e apaga os códigos de recuperação", async () => {
    const admin = comoSessao(await criarUsuario());
    const alvo = await criarUsuario();
    await db().update(schema.usuario).set({ totpAtivo: true, totpSegredo: "v1.a.b.c" }).where(eq(schema.usuario.id, alvo.id));
    await db().insert(schema.codigoRecuperacao).values({ usuarioId: alvo.id, codigoHash: "y".repeat(64) });
    expect(await redefinirAutenticador(admin, alvo.id, ctx)).toMatchObject({ ok: true });
    const depois = await usuarioPorId(alvo.id);
    expect(depois.totpAtivo).toBe(false);
    expect(depois.totpSegredo).toBeNull();
    expect(await db().select().from(schema.codigoRecuperacao).where(eq(schema.codigoRecuperacao.usuarioId, alvo.id))).toHaveLength(0);
  });
});

describe("permissões dos perfis", () => {
  it("o perfil Administrador não é editável", async () => {
    const admin = comoSessao(await criarUsuario());
    expect(await salvarPerfil(admin, "Administrador", [], null, ctx)).toMatchObject({ ok: false });
  });

  it("mudar permissões grava o que ganhou e o que perdeu na auditoria", async () => {
    const admin = comoSessao(await criarUsuario());
    expect(await salvarPerfil(admin, "Cadastro/catálogo", ["catalogo", "relatorios"], 3, ctx)).toMatchObject({ ok: true });
    const [p] = await db().select().from(schema.perfil).where(eq(schema.perfil.nome, "Cadastro/catálogo"));
    expect(p.permissoes).toEqual(["catalogo", "relatorios"]);
    expect(p.descontoMax).toBe(3);
    const [reg] = await listarAuditoria({ categoria: "acao", busca: "Cadastro/catálogo", limite: 1 });
    expect(reg.descricao).toMatch(/ganhou: Relatórios financeiros; perdeu: Promoções, cupons e vitrine da loja; desconto máximo livre → 3/);
  });

  it("recusa permissão desconhecida e desconto fora de 0 a 100", async () => {
    const admin = comoSessao(await criarUsuario());
    expect(await salvarPerfil(admin, "Vendedor", ["links", "apagar_tudo"], 5, ctx)).toMatchObject({ ok: false });
    expect(await salvarPerfil(admin, "Vendedor", ["links"], 150, ctx)).toMatchObject({ ok: false });
  });
});
