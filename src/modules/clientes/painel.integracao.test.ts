import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema } from "@/db";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import { adicionarItem, criarCarrinho, criarPedido } from "@/modules/pedidos/repositorio";
import { auditoriaDe, db } from "@/test/apoio";
import { admin, cpf, entrada, formaTabela, ipUnico, novoProduto, unico } from "@/test/loja";
import * as painel from "./painel";
import * as repo from "./repositorio";

let u: UsuarioSessao;
let quem: { id: string; nome: string };
let variacaoId = "";
let formaId = "";
let produtoId = "";

const avisos: { para: string; titulo: string; texto: string }[] = [];
const aviso: painel.Aviso = async (para, titulo, paragrafos) => {
  avisos.push({ para, titulo, texto: paragrafos.join(" ") });
};
const caixa = new Map<string, string>();
const enviar: repo.EnviarCodigo = async (para, codigo) => {
  caixa.set(para, codigo);
};

/** Compra (como no checkout) e marca como paga, com data de `diasAtras`. */
async function comprar(documento: string, nome: string, email: string, o: { pago?: boolean; diasAtras?: number } = {}) {
  const car = await criarCarrinho();
  const a = await adicionarItem(car, variacaoId, 1);
  if (!a.ok) throw new Error(a.erro);
  const e = await entrada(car, formaId, { documento });
  const r = await criarPedido(car, { ...e, contato: { ...e.contato, nome, email } }, { ip: ipUnico() });
  if (!r.ok) throw new Error(r.erro);
  const quando = new Date(Date.now() - (o.diasAtras ?? 0) * 86_400_000);
  await db()
    .update(schema.pedido)
    .set({ status: o.pago === false ? "aguardando_pagamento" : "pago", criadoEm: quando })
    .where(eq(schema.pedido.numero, r.numero));
  const [c] = await db().select({ id: schema.cliente.id }).from(schema.cliente).where(eq(schema.cliente.documento, documento.replace(/\D/g, "")));
  return { numero: r.numero, clienteId: c.id };
}

beforeAll(async () => {
  u = await admin();
  quem = { id: u.id, nome: u.nome };
  const p = await novoProduto(u, { estoque: 200 });
  variacaoId = p.variacaoId;
  produtoId = p.produtoId;
  formaId = await formaTabela(u);
});

describe("lista de clientes", () => {
  it("busca, segmentos, grupo, ordem e paginação", async () => {
    const marca = unico();
    const recorrente = cpf();
    const sumido = cpf();
    const novo = cpf();
    await comprar(recorrente, `Recorrente ${marca}`, `rec.${marca}@exemplo.com`, { diasAtras: 5 });
    await comprar(recorrente, `Recorrente ${marca}`, `rec.${marca}@exemplo.com`, { diasAtras: 2 });
    await comprar(sumido, `Sumido ${marca}`, `sum.${marca}@exemplo.com`, { diasAtras: 90 });
    await comprar(sumido, `Sumido ${marca}`, `sum.${marca}@exemplo.com`, { diasAtras: 70 });
    const { clienteId: idNovo } = await comprar(novo, `Novo ${marca}`, `novo.${marca}@exemplo.com`, { diasAtras: 3 });
    // pedido não pago não conta
    await comprar(novo, `Novo ${marca}`, `novo.${marca}@exemplo.com`, { pago: false });

    const todos = await painel.listarClientes({ q: marca });
    expect(todos.total).toBe(3);
    const porNome = Object.fromEntries(todos.linhas.map((l) => [l.nome.split(" ")[0], l]));
    expect(porNome.Recorrente.pedidos).toBe(2);
    expect(porNome.Recorrente.segmentos).toContain("recorrentes");
    expect(porNome.Sumido.segmentos).toContain("sumidos");
    expect(porNome.Novo).toMatchObject({ pedidos: 1, cidade: "Tubarão/SC" });
    expect(porNome.Novo.segmentos).toContain("novos");
    expect(todos.porSegmento.sumidos).toBe(1);

    // busca por documento e filtro de segmento
    expect((await painel.listarClientes({ q: novo })).linhas.map((l) => l.id)).toEqual([idNovo]);
    const formatado = `${novo.slice(0, 3)}.${novo.slice(3, 6)}.${novo.slice(6, 9)}-${novo.slice(9)}`;
    expect((await painel.listarClientes({ q: formatado })).linhas.map((l) => l.id)).toEqual([idNovo]);
    // texto com letras não procura os dígitos nos documentos
    expect((await painel.listarClientes({ q: `zz${novo}` })).total).toBe(0);
    expect((await painel.listarClientes({ q: marca, segmento: "sumidos" })).linhas.map((l) => l.nome)).toEqual([`Sumido ${marca}`]);

    // ordem por total gasto, do menor para o maior
    const ordem = await painel.listarClientes({ q: marca, ordem: "pedidos", dir: "asc" });
    expect(ordem.linhas[0].pedidos).toBe(1);

    // grupo
    const g = await painel.salvarGrupo({ nome: `Lojista ${marca}`, descricao: "" }, quem);
    if (!g.ok) throw new Error(g.erro);
    expect(await painel.editarCliente(idNovo, { nome: `Novo ${marca}`, email: `novo.${marca}@exemplo.com`, whatsapp: "48999990000", nascimento: "", grupoId: g.id }, quem)).toEqual({ ok: true });
    const doGrupo = await painel.listarClientes({ q: marca, grupo: g.id });
    expect(doGrupo.linhas.map((l) => l.grupo)).toEqual([`Lojista ${marca}`]);
    expect((await painel.listarClientes({ q: marca, grupo: "varejo" })).total).toBe(2);

    // exportação: todas as linhas, na auditoria
    const csv = await painel.exportarLista({ q: marca }, quem);
    expect(csv).toHaveLength(3);
    expect(await auditoriaDe(u.id)).toContain("clientes.lista_exportada");
  });

  it("os filtros da URL são validados", () => {
    expect(painel.lerFiltro({ q: "ana", seg: "sumidos", grupo: "varejo", mkt: "1", ordem: "ticket", dir: "asc", p: "3" })).toEqual({ q: "ana", segmento: "sumidos", grupo: "varejo", marketing: true, ordem: "ticket", dir: "asc", pagina: 3 });
    expect(painel.lerFiltro({ seg: "x", grupo: "'; drop", ordem: "senha", p: "-2" })).toEqual({ q: "", segmento: null, grupo: "", marketing: false, ordem: undefined, dir: "desc", pagina: 1 });
  });
});

describe("cadastro, edição e grupos", () => {
  it("a equipe cadastra; documento repetido não; marketing só o cliente aceita", async () => {
    const doc = cpf();
    const r = await painel.criarCliente({ nome: "Loja Física Teste", documento: doc, email: "fisica@exemplo.com", whatsapp: "48988887777", nascimento: "1980-01-15", grupoId: null }, quem);
    expect(r).toMatchObject({ ok: true });
    expect(await painel.criarCliente({ nome: "Outro", documento: doc, email: "x@exemplo.com", whatsapp: "48988887777", nascimento: "", grupoId: null }, quem)).toMatchObject({ ok: false });
    expect(await painel.criarCliente({ nome: "Inválido", documento: "111.111.111-11", email: "x@exemplo.com", whatsapp: "48988887777", nascimento: "", grupoId: null }, quem)).toMatchObject({ ok: false });
    if (!r.ok) return;
    const [c] = await db().select().from(schema.cliente).where(eq(schema.cliente.id, r.id));
    expect(c).toMatchObject({ marketingEmail: false, marketingWhatsapp: false, criadoPor: u.id });
    expect(await auditoriaDe(u.id)).toContain("cliente.criado");
  });

  it("quem tem conta na loja não tem o e-mail trocado pelo painel", async () => {
    const d = { nome: "Com Conta", documento: cpf(), email: `conta.${unico()}@exemplo.com`, whatsapp: "48999991111", nascimento: "", senha: "pedal-forte-2026", marketingEmail: false, marketingWhatsapp: false };
    await repo.criarConta(d, enviar);
    await repo.confirmarCodigo(d.documento, caixa.get(d.email)!, "cadastro");
    const [c] = await db().select({ id: schema.cliente.id }).from(schema.cliente).where(eq(schema.cliente.documento, d.documento));
    const r = await painel.editarCliente(c.id, { nome: "Com Conta", email: "outro@exemplo.com", whatsapp: d.whatsapp, nascimento: "", grupoId: null }, quem);
    expect(r).toMatchObject({ ok: false });
    // o resto muda
    expect(await painel.editarCliente(c.id, { nome: "Com Conta Silva", email: d.email, whatsapp: "48977776666", nascimento: "1991-03-04", grupoId: null }, quem)).toEqual({ ok: true });
    const [depois] = await db().select().from(schema.cliente).where(eq(schema.cliente.id, c.id));
    expect(depois).toMatchObject({ nome: "Com Conta Silva", email: d.email, whatsapp: "48977776666", nascimento: "1991-03-04" });
  });

  it("grupo: nome único, Varejo reservado; apagar devolve os clientes ao Varejo", async () => {
    const nome = `Equipe ${unico()}`;
    const g = await painel.salvarGrupo({ nome, descricao: "pedal de sábado" }, quem);
    if (!g.ok) throw new Error(g.erro);
    expect(await painel.salvarGrupo({ nome: nome.toUpperCase(), descricao: "" }, quem)).toMatchObject({ ok: false });
    expect(await painel.salvarGrupo({ nome: "varejo", descricao: "" }, quem)).toMatchObject({ ok: false });
    const r = await painel.criarCliente({ nome: "Membro Equipe", documento: cpf(), email: "membro@exemplo.com", whatsapp: "48988887777", nascimento: "", grupoId: g.id }, quem);
    if (!r.ok) throw new Error(r.erro);
    expect(await painel.apagarGrupo(g.id, quem)).toEqual({ ok: true, clientes: 1 });
    const [c] = await db().select({ grupoId: schema.cliente.grupoId }).from(schema.cliente).where(eq(schema.cliente.id, r.id));
    expect(c.grupoId).toBeNull();
  });

  it("observações ficam com autor e vão para a auditoria", async () => {
    const r = await painel.criarCliente({ nome: "Com Obs", documento: cpf(), email: "obs@exemplo.com", whatsapp: "48988887777", nascimento: "", grupoId: null }, quem);
    if (!r.ok) throw new Error(r.erro);
    expect(await painel.salvarObservacoes(r.id, "Prefere retirar na loja", quem)).toEqual({ ok: true });
    const p = await painel.perfilCliente(r.id, quem);
    expect(p).toMatchObject({ observacoes: "Prefere retirar na loja", observacoesPor: quem.nome });
    const acoes = await auditoriaDe(u.id);
    expect(acoes).toContain("cliente.observacoes");
    expect(acoes).toContain("cliente.perfil_aberto");
  });
});

describe("LGPD no painel", () => {
  it("exclusão a pedido: confirma pelo nome, apaga os dados, conclui o pedido, avisa e libera o CPF", async () => {
    const d = { nome: "Quer Sair", documento: cpf(), email: `sair.${unico()}@exemplo.com`, whatsapp: "48999992222", nascimento: "1990-01-01", senha: "pedal-forte-2026", marketingEmail: true, marketingWhatsapp: true };
    await repo.criarConta(d, enviar);
    await repo.confirmarCodigo(d.documento, caixa.get(d.email)!, "cadastro");
    const [c] = await db().select({ id: schema.cliente.id }).from(schema.cliente).where(eq(schema.cliente.documento, d.documento));
    const { numero } = await comprar(d.documento, d.nome, d.email);
    await repo.salvarEndereco(c.id, { apelido: "Casa", destinatario: d.nome, cep: "88701000", logradouro: "Rua A", numero: "1", complemento: "", bairro: "Centro", cidade: "Tubarão", uf: "SC", principal: true });
    await repo.alternarFavorito(c.id, produtoId);
    await repo.pedirExclusao(c.id);
    expect((await painel.exclusoesAbertas()).map((s) => s.clienteId)).toContain(c.id);

    expect(await painel.anonimizarCliente(c.id, "Outro Nome", quem, {}, aviso)).toMatchObject({ ok: false });
    expect(await painel.anonimizarCliente(c.id, "quer sair", quem, {}, aviso)).toEqual({ ok: true });

    const [depois] = await db().select().from(schema.cliente).where(eq(schema.cliente.id, c.id));
    expect(depois).toMatchObject({ nome: "Cliente removido", email: "", whatsapp: "", nascimento: null, senhaHash: null, marketingEmail: false, marketingWhatsapp: false });
    expect(depois.documento).not.toContain(d.documento);
    expect(depois.anonimizadoEm).toBeInstanceOf(Date);
    expect(await db().select().from(schema.clienteEndereco).where(eq(schema.clienteEndereco.clienteId, c.id))).toHaveLength(0);
    expect(await db().select().from(schema.favorito).where(eq(schema.favorito.clienteId, c.id))).toHaveLength(0);
    const [sol] = await db()
      .select()
      .from(schema.clienteSolicitacao)
      .where(and(eq(schema.clienteSolicitacao.clienteId, c.id), eq(schema.clienteSolicitacao.tipo, "excluir")));
    expect(sol).toMatchObject({ status: "concluida", concluidoPor: u.id });
    // o histórico de consentimento registra a saída das ofertas
    const consent = await db().select().from(schema.clienteConsentimento).where(and(eq(schema.clienteConsentimento.clienteId, c.id), eq(schema.clienteConsentimento.origem, "painel")));
    expect(consent.map((x) => [x.tipo, x.aceito]).sort()).toEqual([
      ["marketing_email", false],
      ["marketing_whatsapp", false],
    ]);
    // avisado no e-mail que tinha
    expect(avisos.find((a) => a.para === d.email)?.titulo).toBe("Seus dados foram removidos");
    // não entra mais e some da lista; o pedido continua
    expect(await repo.entrarComSenha(d.email, d.senha)).toMatchObject({ ok: false });
    expect((await painel.listarClientes({ q: d.documento })).total).toBe(0);
    const [ped] = await db().select({ clienteId: schema.pedido.clienteId }).from(schema.pedido).where(eq(schema.pedido.numero, numero));
    expect(ped.clienteId).toBe(c.id);
    // comprar de novo com o mesmo CPF abre um cadastro novo
    const nova = await comprar(d.documento, d.nome, d.email);
    expect(nova.clienteId).not.toBe(c.id);
    // auditoria sem o nome
    const [reg] = await db().select().from(schema.auditoria).where(and(eq(schema.auditoria.acao, "cliente.anonimizado"), eq(schema.auditoria.alvo, `cliente:${c.id}`)));
    expect(reg.descricao).not.toContain("Quer Sair");
  });

  it("recusar exige motivo e avisa o cliente com ele", async () => {
    const d = { nome: "Tem Troca", documento: cpf(), email: `troca.${unico()}@exemplo.com`, whatsapp: "48999993333", nascimento: "", senha: "pedal-forte-2026", marketingEmail: false, marketingWhatsapp: false };
    await repo.criarConta(d, enviar);
    await repo.confirmarCodigo(d.documento, caixa.get(d.email)!, "cadastro");
    const [c] = await db().select({ id: schema.cliente.id }).from(schema.cliente).where(eq(schema.cliente.documento, d.documento));
    await repo.pedirExclusao(c.id);
    const [sol] = await db().select({ id: schema.clienteSolicitacao.id }).from(schema.clienteSolicitacao).where(eq(schema.clienteSolicitacao.clienteId, c.id));
    expect(await painel.recusarExclusao(sol.id, "não", quem, {}, aviso)).toMatchObject({ ok: false });
    expect(await painel.recusarExclusao(sol.id, "Troca em andamento", quem, {}, aviso)).toEqual({ ok: true });
    expect(avisos.find((a) => a.para === d.email)?.texto).toContain("Troca em andamento");
    expect(await painel.recusarExclusao(sol.id, "de novo", quem, {}, aviso)).toMatchObject({ ok: false });
  });

  it("exportação pelo painel leva todos os pedidos e fica registrada", async () => {
    const doc = cpf();
    const { clienteId } = await comprar(doc, "Exporta Tudo", "exporta@exemplo.com");
    const dados = await painel.exportarCliente(clienteId, quem);
    expect(dados?.pedidos).toHaveLength(1);
    const [sol] = await db().select().from(schema.clienteSolicitacao).where(eq(schema.clienteSolicitacao.clienteId, clienteId));
    expect(sol).toMatchObject({ tipo: "exportar", status: "concluida", concluidoPor: u.id });
    expect(await auditoriaDe(u.id)).toContain("cliente.dados_exportados");
  });
});
