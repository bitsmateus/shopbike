import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import { adicionarItem, criarCarrinho, criarPedido } from "@/modules/pedidos/repositorio";
import { db } from "@/test/apoio";
import { admin, cpf, entrada, formaTabela, ipUnico, novoProduto } from "@/test/loja";
import * as repo from "./repositorio";

// envio falso: guarda o último código de cada e-mail
const caixa = new Map<string, string>();
const enviar: repo.EnviarCodigo = async (para, codigo) => {
  caixa.set(para, codigo);
};
const quebrado: repo.EnviarCodigo = async () => {
  throw new Error("SMTP fora");
};
const emailUnico = (n: string) => `${n}.${Date.now().toString(36)}${Math.floor(Math.random() * 1e6)}@exemplo.com`;

let variacaoId = "";
let formaId = "";
let produtoId = "";

/** Compra sem cadastro (como no checkout), com o documento e o e-mail dados. */
async function comprar(documento: string, email: string) {
  const car = await criarCarrinho();
  const a = await adicionarItem(car, variacaoId, 1);
  if (!a.ok) throw new Error(a.erro);
  const e = await entrada(car, formaId, { documento });
  const r = await criarPedido(car, { ...e, contato: { ...e.contato, email } }, { ip: ipUnico() });
  if (!r.ok) throw new Error(r.erro);
  return r.numero;
}

async function cadastrar(o: Partial<repo.DadosCadastro> = {}) {
  const d: repo.DadosCadastro = { nome: "Bia Ciclista", documento: cpf(), email: emailUnico("bia"), whatsapp: "48999991111", nascimento: "1990-05-20", senha: "pedal-forte-2026", marketingEmail: true, marketingWhatsapp: false, ...o };
  const r = await repo.criarConta(d, enviar);
  return { d, r };
}

beforeAll(async () => {
  const u = await admin();
  const p = await novoProduto(u, { estoque: 50 });
  variacaoId = p.variacaoId;
  produtoId = p.produtoId;
  formaId = await formaTabela(u);
});

describe("criar conta e entrar", () => {
  it("cadastro só vale depois do código no e-mail; aí entra com e-mail ou CPF e a senha escolhida", async () => {
    const { d, r } = await cadastrar();
    expect(r).toMatchObject({ ok: true });
    // antes de confirmar, a senha ainda não vale
    expect(await repo.entrarComSenha(d.email, d.senha)).toMatchObject({ ok: false });
    expect(await repo.confirmarCodigo(d.documento, "000000", "cadastro")).toMatchObject({ ok: false });
    const ok = await repo.confirmarCodigo(d.documento, caixa.get(d.email)!, "cadastro");
    expect(ok).toMatchObject({ ok: true });
    expect(await repo.entrarComSenha(d.email.toUpperCase(), d.senha)).toMatchObject({ ok: true });
    expect(await repo.entrarComSenha(d.documento, d.senha)).toMatchObject({ ok: true });
    // código usado não vale de novo
    expect(await repo.confirmarCodigo(d.documento, caixa.get(d.email)!, "cadastro")).toMatchObject({ ok: false });
    const [c] = await db().select().from(schema.cliente).where(eq(schema.cliente.documento, d.documento.replace(/\D/g, "")));
    expect(c).toMatchObject({ marketingEmail: true, marketingWhatsapp: false, nascimento: "1990-05-20" });
    expect(c.emailsConfirmados).toEqual([d.email]);
    expect(c.senhaHash).not.toContain(d.senha);
    const consent = await db().select().from(schema.clienteConsentimento).where(eq(schema.clienteConsentimento.clienteId, c.id));
    expect(consent.map((x) => [x.tipo, x.aceito, x.origem]).sort()).toEqual([
      ["marketing_email", true, "cadastro"],
      ["marketing_whatsapp", false, "cadastro"],
    ]);
  });

  it("CPF que já comprou ou já tem conta não abre cadastro novo (ninguém toma o CPF de outra pessoa)", async () => {
    const doc = cpf();
    await comprar(doc, emailUnico("dono"));
    const { r } = await cadastrar({ documento: doc });
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.erro).toContain("já comprou");
    const { d } = await cadastrar();
    await repo.confirmarCodigo(d.documento, caixa.get(d.email)!, "cadastro");
    const { r: r2 } = await cadastrar({ documento: d.documento });
    if (!r2.ok) expect(r2.erro).toContain("Já existe uma conta");
  });

  it("cadastro abandonado antes do código (e-mail errado) pode recomeçar com o e-mail certo", async () => {
    const { d } = await cadastrar({ email: emailUnico("errado") });
    const certo = emailUnico("certo");
    const { r } = await cadastrar({ documento: d.documento, email: certo, senha: "outra-senha-2026" });
    expect(r).toMatchObject({ ok: true, para: certo });
    // o código mandado para o e-mail errado deixou de valer
    expect(await repo.confirmarCodigo(d.documento, caixa.get(d.email)!, "cadastro")).toMatchObject({ ok: false });
    expect(await repo.confirmarCodigo(d.documento, caixa.get(certo)!, "cadastro")).toMatchObject({ ok: true });
    expect(await repo.entrarComSenha(certo, "outra-senha-2026")).toMatchObject({ ok: true });
  });

  it("senha errada 5 vezes bloqueia a senha; o código por e-mail continua entrando e desbloqueia", async () => {
    const { d } = await cadastrar();
    await repo.confirmarCodigo(d.documento, caixa.get(d.email)!, "cadastro");
    for (let i = 0; i < 4; i++) expect(await repo.entrarComSenha(d.email, "errada-123")).toMatchObject({ ok: false });
    const quinta = await repo.entrarComSenha(d.email, "errada-123");
    if (!quinta.ok) expect(quinta.erro).toContain("Muitas tentativas");
    // nem a certa entra durante o bloqueio
    expect(await repo.entrarComSenha(d.email, d.senha)).toMatchObject({ ok: false });
    expect(await repo.pedirCodigo(d.email, enviar)).toMatchObject({ ok: true });
    expect(await repo.confirmarCodigo(d.email, caixa.get(d.email)!, "entrar")).toMatchObject({ ok: true });
    expect(await repo.entrarComSenha(d.email, d.senha)).toMatchObject({ ok: true });
  });

  it("código: 5 erros invalidam; e-mail desconhecido responde igual; falha no envio avisa", async () => {
    const { d } = await cadastrar();
    await repo.confirmarCodigo(d.documento, caixa.get(d.email)!, "cadastro");
    await repo.pedirCodigo(d.email, enviar);
    const certo = caixa.get(d.email)!;
    const errado = certo === "111111" ? "222222" : "111111";
    for (let i = 0; i < 5; i++) expect(await repo.confirmarCodigo(d.email, errado, "entrar")).toMatchObject({ ok: false });
    expect(await repo.confirmarCodigo(d.email, certo, "entrar")).toMatchObject({ ok: false });
    // ninguém com este e-mail: mesma resposta de "enviado", sem e-mail nenhum
    const fantasma = emailUnico("ninguem");
    expect(await repo.pedirCodigo(fantasma, enviar)).toMatchObject({ ok: true });
    expect(caixa.has(fantasma)).toBe(false);
    expect(await repo.pedirCodigo(d.email, quebrado)).toMatchObject({ ok: false });
  });

  it("no máximo 5 códigos por hora", async () => {
    const { d } = await cadastrar(); // 1º código (cadastro)
    for (let i = 0; i < 4; i++) expect(await repo.pedirCodigo(d.documento, enviar)).toMatchObject({ ok: true });
    const r = await repo.pedirCodigo(d.documento, enviar);
    expect(r).toMatchObject({ ok: false });
  });

  it("quem comprou sem cadastro entra com o código no e-mail da compra e cria a senha depois", async () => {
    const doc = cpf();
    const email = emailUnico("visitante");
    await comprar(doc, email);
    expect(await repo.entrarComSenha(email, "qualquer-coisa")).toMatchObject({ ok: false });
    expect(await repo.pedirCodigo(doc, enviar)).toMatchObject({ ok: true });
    const r = await repo.confirmarCodigo(doc, caixa.get(email)!, "entrar");
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(await repo.trocarSenha(r.clienteId, "", "minha-senha-nova")).toMatchObject({ ok: true });
    expect(await repo.entrarComSenha(email, "minha-senha-nova")).toMatchObject({ ok: true });
    // quem já tem senha precisa da atual para trocar
    expect(await repo.trocarSenha(r.clienteId, "errada", "outra-senha-boa")).toMatchObject({ ok: false });
  });

  it("e-mail em dois cadastros pede o CPF/CNPJ", async () => {
    const email = emailUnico("familia");
    await comprar(cpf(), email);
    await comprar(cpf(), email);
    expect(await repo.pedirCodigo(email, enviar)).toMatchObject({ ok: false, precisaDocumento: true });
    expect(await repo.entrarComSenha(email, "x")).toMatchObject({ ok: false, precisaDocumento: true });
  });
});

describe("sessão", () => {
  it("abre, vale 30 dias, sai", async () => {
    const { d } = await cadastrar();
    const r = await repo.confirmarCodigo(d.documento, caixa.get(d.email)!, "cadastro");
    if (!r.ok) throw new Error(r.erro);
    const s = await repo.criarSessao(r.clienteId);
    expect(s.expiraEm.getTime() - Date.now()).toBeGreaterThan(29 * 86_400_000);
    expect(await repo.clienteDaSessao(s.token)).toMatchObject({ id: r.clienteId, nome: d.nome });
    expect(await repo.clienteDaSessao("token-que-nao-existe")).toBeNull();
    const [guardada] = await db().select().from(schema.clienteSessao).where(eq(schema.clienteSessao.clienteId, r.clienteId));
    expect(guardada.tokenHash).not.toBe(s.token);
    await repo.encerrarSessao(s.token);
    expect(await repo.clienteDaSessao(s.token)).toBeNull();
  });
});

describe("área do cliente", () => {
  async function logado() {
    const doc = cpf();
    const email = emailUnico("dona");
    await comprar(doc, email);
    await repo.pedirCodigo(email, enviar);
    const r = await repo.confirmarCodigo(email, caixa.get(email)!, "entrar");
    if (!r.ok) throw new Error(r.erro);
    return { id: r.clienteId, doc, email };
  }

  it("pedidos: só os feitos com e-mail confirmado; outro e-mail com o mesmo CPF fica escondido até confirmar", async () => {
    const c = await logado();
    const outro = emailUnico("outro");
    await comprar(c.doc, outro);
    let r = await repo.meusPedidos(c.id);
    expect(r.pedidos).toHaveLength(1);
    expect(r.outros).toBe(1);
    expect(r.pedidos[0]).toMatchObject({ status: "aguardando_pagamento", itens: 1 });
    // confirmou o outro e-mail (entrou com o código mandado para ele): aparece
    await repo.pedirCodigo(outro, enviar);
    expect(await repo.confirmarCodigo(outro, caixa.get(outro)!, "entrar")).toMatchObject({ ok: true });
    r = await repo.meusPedidos(c.id);
    expect(r.pedidos).toHaveLength(2);
    expect(r.outros).toBe(0);
  });

  it("dados e consentimentos: grava só o que mudou no histórico", async () => {
    const c = await logado();
    expect(await repo.atualizarDados(c.id, { nome: "Dona Ciclista", whatsapp: "(48) 98888-7777", nascimento: "1985-02-30", marketingEmail: false, marketingWhatsapp: false })).toMatchObject({ ok: false });
    expect(await repo.atualizarDados(c.id, { nome: "Dona Ciclista", whatsapp: "(48) 98888-7777", nascimento: "1985-02-28", marketingEmail: true, marketingWhatsapp: false })).toMatchObject({ ok: true });
    expect(await repo.atualizarDados(c.id, { nome: "Dona Ciclista", whatsapp: "48988887777", nascimento: "1985-02-28", marketingEmail: true, marketingWhatsapp: false })).toMatchObject({ ok: true });
    expect(await repo.meusDados(c.id)).toMatchObject({ nome: "Dona Ciclista", whatsapp: "48988887777", marketingEmail: true });
    const h = await db().select().from(schema.clienteConsentimento).where(eq(schema.clienteConsentimento.clienteId, c.id));
    expect(h.map((x) => [x.tipo, x.aceito, x.origem])).toEqual([["marketing_email", true, "area"]]);
  });

  it("trocar de e-mail só depois do código no e-mail novo", async () => {
    const c = await logado();
    const novo = emailUnico("novo");
    expect(await repo.pedirTrocaEmail(c.id, novo, enviar)).toMatchObject({ ok: true });
    expect((await repo.meusDados(c.id))!.email).toBe(c.email);
    expect(await repo.confirmarCodigo("", caixa.get(novo)!, "email", c.id)).toMatchObject({ ok: true });
    const d = (await repo.meusDados(c.id))!;
    expect(d.email).toBe(novo);
    expect(d.emailsConfirmados).toEqual([novo, c.email]);
  });

  it("endereços: o primeiro é principal; trocar o principal desmarca o outro; apagar o principal promove o próximo", async () => {
    const c = await logado();
    const base = { apelido: "Casa", destinatario: "Dona", cep: "88701-000", logradouro: "Rua A", numero: "10", complemento: "", bairro: "Centro", cidade: "Tubarão", uf: "SC", principal: false };
    expect(await repo.salvarEndereco(c.id, { ...base, cep: "123" })).toMatchObject({ ok: false });
    expect(await repo.salvarEndereco(c.id, base)).toMatchObject({ ok: true });
    expect(await repo.salvarEndereco(c.id, { ...base, apelido: "Trabalho", principal: true })).toMatchObject({ ok: true });
    let l = await repo.meusEnderecos(c.id);
    expect(l.map((e) => [e.apelido, e.principal])).toEqual([
      ["Trabalho", true],
      ["Casa", false],
    ]);
    expect(l[1].cep).toBe("88701000");
    await repo.apagarEndereco(c.id, l[0].id);
    l = await repo.meusEnderecos(c.id);
    expect(l.map((e) => [e.apelido, e.principal])).toEqual([["Casa", true]]);
    expect((await repo.dadosParaCheckout(c.id))!.endereco).toMatchObject({ logradouro: "Rua A", cep: "88701000" });
    // endereço de outro cliente não é mexido
    const outro = await logado();
    expect(await repo.salvarEndereco(outro.id, base, l[0].id)).toMatchObject({ ok: false });
  });

  it("favoritos: marca e desmarca", async () => {
    const c = await logado();
    expect(await repo.alternarFavorito(c.id, produtoId)).toBe(true);
    expect(await repo.ehFavorito(c.id, produtoId)).toBe(true);
    expect(await repo.meusFavoritos(c.id)).toEqual([produtoId]);
    expect(await repo.alternarFavorito(c.id, produtoId)).toBe(false);
    expect(await repo.meusFavoritos(c.id)).toEqual([]);
  });

  it("LGPD: exporta tudo sem senha nem token e registra; exclusão abre uma solicitação só", async () => {
    const c = await logado();
    await repo.alternarFavorito(c.id, produtoId);
    const x = await repo.exportarDados(c.id);
    expect(x!.cadastro).toMatchObject({ email: c.email });
    expect(x!.pedidos).toHaveLength(1);
    expect(x!.favoritos).toHaveLength(1);
    const texto = JSON.stringify(x);
    expect(texto).not.toMatch(/senha_?hash|token/i);
    expect(await repo.pedirExclusao(c.id)).toEqual({ ok: true, jaExistia: false });
    expect(await repo.pedirExclusao(c.id)).toEqual({ ok: true, jaExistia: true });
    expect(await repo.exclusaoPendente(c.id)).toBeInstanceOf(Date);
    const s = await db().select().from(schema.clienteSolicitacao).where(eq(schema.clienteSolicitacao.clienteId, c.id));
    expect(s.map((y) => [y.tipo, y.status]).sort()).toEqual([
      ["excluir", "aberta"],
      ["exportar", "concluida"],
    ]);
  });
});
