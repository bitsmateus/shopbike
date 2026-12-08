import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import * as clientes from "@/modules/clientes/repositorio";
import { adicionarItem, criarCarrinho, criarPedido } from "@/modules/pedidos/repositorio";
import { auditoriaDe, db } from "@/test/apoio";
import { admin, cpf, entrada, estoqueDe, formaTabela, ipUnico, novoProduto, unico } from "@/test/loja";
import * as repo from "./repositorio";

let u: UsuarioSessao;
let quem: { id: string; nome: string };
let formaId = "";
let motivos: { id: string; nome: string }[] = [];

const avisos: { para: string; titulo: string; texto: string }[] = [];
const aviso: repo.Aviso = async (para, titulo, paragrafos) => {
  avisos.push({ para, titulo, texto: paragrafos.join(" ") });
};
const motivo = (nome: string) => motivos.find((m) => m.nome === nome)!.id;

/** Produto com duas variações (M e G) sem ERP; pedido pago de `qtd` peças da M, marcado com `status`. */
async function cenario(o: { qtd?: number; status?: string; email?: string; documento?: string } = {}) {
  const p = await novoProduto(u, { estoque: 10, preco: 10_000 });
  const [g] = await db()
    .insert(schema.variacao)
    .values({ produtoId: p.produtoId, sku: `sku-g-${unico()}`, tamanho: "G", cor: "Preto", estoque: 2 })
    .returning({ id: schema.variacao.id });
  const car = await criarCarrinho();
  const a = await adicionarItem(car, p.variacaoId, o.qtd ?? 2);
  if (!a.ok) throw new Error(a.erro);
  const e = await entrada(car, formaId, { documento: o.documento ?? cpf() });
  const email = o.email ?? `troca.${unico()}@exemplo.com`;
  const r = await criarPedido(car, { ...e, contato: { ...e.contato, email } }, { ip: ipUnico() });
  if (!r.ok) throw new Error(r.erro);
  // pago e entregue (a baixa do estoque não importa aqui; acertamos o estoque da M para conferir depois)
  await db().update(schema.pedido).set({ status: o.status ?? "entregue" }).where(eq(schema.pedido.numero, r.numero));
  await db().update(schema.variacao).set({ estoque: 5, reservado: 0 }).where(eq(schema.variacao.id, p.variacaoId));
  const [ped] = await db().select().from(schema.pedido).where(eq(schema.pedido.numero, r.numero));
  const [item] = await db().select().from(schema.pedidoItem).where(eq(schema.pedidoItem.pedidoId, ped.id));
  return { numero: r.numero, pedidoId: ped.id, item, m: p.variacaoId, g: g.id, produtoId: p.produtoId, email, clienteId: ped.clienteId };
}

beforeAll(async () => {
  u = await admin();
  quem = { id: u.id, nome: u.nome };
  formaId = await formaTabela(u);
  motivos = (await repo.listarMotivos(true)).map((m) => ({ id: m.id, nome: m.nome }));
});

describe("trocas", () => {
  it("motivos padrão vêm da migração; motivo novo, nome repetido e desativado", async () => {
    expect(motivos.map((m) => m.nome)).toEqual(expect.arrayContaining(["Tamanho não serviu", "Arrependimento (7 dias)", "Produto com defeito", "Avaria no transporte", "Produto diferente do anunciado"]));
    const nome = `Cor diferente ${unico()}`;
    const r = await repo.salvarMotivo({ nome, ativo: true }, quem);
    if (!r.ok) throw new Error(r.erro);
    expect(await repo.salvarMotivo({ nome: nome.toUpperCase(), ativo: true }, quem)).toMatchObject({ ok: false });
    await repo.salvarMotivo({ id: r.id, nome, ativo: false }, quem);
    expect((await repo.listarMotivos(true)).map((m) => m.nome)).not.toContain(nome);
    expect((await repo.listarMotivos()).map((m) => m.nome)).toContain(nome);
  });

  it("cliente pede pela área: só pedido dele com e-mail confirmado, já enviado, e no máximo o que comprou", async () => {
    const d = { nome: "Cliente Troca", documento: cpf(), email: `area.${unico()}@exemplo.com`, whatsapp: "48999994444", nascimento: "", senha: "pedal-forte-2026", marketingEmail: false, marketingWhatsapp: false };
    const caixa = new Map<string, string>();
    await clientes.criarConta(d, async (para, codigo) => void caixa.set(para, codigo));
    await clientes.confirmarCodigo(d.documento, caixa.get(d.email)!, "cadastro");
    const c = await cenario({ documento: d.documento, email: d.email, qtd: 2 });
    const [cli] = await db().select({ id: schema.cliente.id }).from(schema.cliente).where(eq(schema.cliente.documento, d.documento));
    const pedir = (qtd: number) => repo.abrirPelaArea(cli.id, c.numero, { tipo: "troca", motivoId: motivo("Tamanho não serviu"), descricao: "Ficou grande", itens: [{ pedidoItemId: c.item.id, qtd }] }, aviso);

    const form = await repo.pedidoParaTroca(cli.id, c.numero);
    expect(form).toMatchObject({ pode: true });
    expect(form?.itens[0]).toMatchObject({ qtd: 2, disponivel: 2 });
    expect(await pedir(3)).toMatchObject({ ok: false });
    const r = await pedir(1);
    expect(r).toMatchObject({ ok: true });
    expect(avisos.at(-1)).toMatchObject({ para: d.email });
    expect(await pedir(2)).toMatchObject({ ok: false }); // só sobrou 1
    expect(await pedir(1)).toMatchObject({ ok: true });
    expect((await repo.pedidoParaTroca(cli.id, c.numero))?.itens[0].disponivel).toBe(0);
    expect((await repo.minhasTrocas(cli.id)).length).toBe(2);

    // pedido ainda não enviado não aceita pela área
    const pago = await cenario({ documento: d.documento, email: d.email, status: "pago" });
    expect(await repo.abrirPelaArea(cli.id, pago.numero, { tipo: "troca", motivoId: motivo("Tamanho não serviu"), descricao: "", itens: [{ pedidoItemId: pago.item.id, qtd: 1 }] }, aviso)).toMatchObject({ ok: false });
    // pedido de outra pessoa: não encontrado
    const outro = await cenario();
    expect(await repo.abrirPelaArea(cli.id, outro.numero, { tipo: "troca", motivoId: motivo("Tamanho não serviu"), descricao: "", itens: [{ pedidoItemId: outro.item.id, qtd: 1 }] }, aviso)).toMatchObject({ ok: false, erro: "Pedido não encontrado." });
  });

  it("devolução com estorno: aprovar → receber (volta ao estoque) → concluir só com o estorno feito e até o valor pago", async () => {
    const c = await cenario({ qtd: 2 });
    const r = await repo.abrirPeloPainel(c.numero, { tipo: "devolucao", motivoId: motivo("Arrependimento (7 dias)"), descricao: "", itens: [{ pedidoItemId: c.item.id, qtd: 1 }] }, quem, {}, aviso);
    if (!r.ok) throw new Error(r.erro);
    const det = await repo.detalheTroca(r.id);
    expect(det?.valorCentavos).toBeGreaterThan(0);
    const valor = det!.valorCentavos;

    // fora de ordem não passa
    expect(await repo.concluir(r.id, { resolucao: "estorno", creditoCentavos: valor, estornoFeito: true }, quem, {}, aviso)).toMatchObject({ ok: false });
    expect(await repo.aprovar(r.id, { reversa: "lr123456789br", observacao: "" }, quem, {}, aviso)).toEqual({ ok: true });
    expect(avisos.at(-1)?.texto).toContain("LR123456789BR");
    expect(await repo.receber(r.id, [det!.itens[0].id], quem, {}, aviso)).toEqual({ ok: true, voltaram: 1 });
    expect((await estoqueDe(c.m)).estoque).toBe(6);

    expect(await repo.concluir(r.id, { resolucao: "estorno", creditoCentavos: valor, estornoFeito: false }, quem, {}, aviso)).toMatchObject({ ok: false });
    expect(await repo.concluir(r.id, { resolucao: "estorno", creditoCentavos: valor + 1, estornoFeito: true }, quem, {}, aviso)).toMatchObject({ ok: false });
    expect(await repo.concluir(r.id, { resolucao: "estorno", creditoCentavos: valor, estornoFeito: true }, quem, {}, aviso)).toMatchObject({ ok: true });
    const fim = await repo.detalheTroca(r.id);
    expect(fim).toMatchObject({ status: "concluida", resolucao: "estorno", creditoCentavos: valor, reversa: "LR123456789BR" });
    expect(fim?.historico.map((h) => h.para)).toEqual(["solicitada", "aprovada", "recebida", "recebida", "concluida"]);
    const acoes = await auditoriaDe(u.id);
    expect(acoes).toEqual(expect.arrayContaining(["troca.aberta", "troca.aprovada", "troca.recebida", "troca.concluida", "troca.estorno"]));
    // concluída não muda mais
    expect(await repo.recusar(r.id, "mudei de ideia", quem, {}, aviso)).toMatchObject({ ok: false });
  });

  it("troca por outro tamanho: baixa o estoque da peça nova; outro produto não; sem estoque não", async () => {
    const c = await cenario({ qtd: 1 });
    const outro = await novoProduto(u, { estoque: 5 });
    const r = await repo.abrirPeloPainel(c.numero, { tipo: "troca", motivoId: motivo("Tamanho não serviu"), descricao: "", itens: [{ pedidoItemId: c.item.id, qtd: 1 }] }, quem, {}, aviso);
    if (!r.ok) throw new Error(r.erro);
    await repo.aprovar(r.id, { reversa: "", observacao: "" }, quem, {}, aviso);
    await repo.receber(r.id, [], quem, {}, aviso);
    const det = await repo.detalheTroca(r.id);
    const itemId = det!.itens[0].id;
    expect(det!.itens[0].opcoes.map((o) => o.texto)).toEqual(expect.arrayContaining(["G · Preto"]));

    expect(await repo.concluir(r.id, { resolucao: "troca", substitutas: { [itemId]: outro.variacaoId } }, quem, {}, aviso)).toMatchObject({ ok: false });
    await db().update(schema.variacao).set({ estoque: 1, reservado: 1 }).where(eq(schema.variacao.id, c.g));
    expect(await repo.concluir(r.id, { resolucao: "troca", substitutas: { [itemId]: c.g } }, quem, {}, aviso)).toMatchObject({ ok: false });
    await db().update(schema.variacao).set({ estoque: 2, reservado: 0 }).where(eq(schema.variacao.id, c.g));
    expect(await repo.concluir(r.id, { resolucao: "troca", substitutas: { [itemId]: c.g } }, quem, {}, aviso)).toMatchObject({ ok: true });
    expect((await estoqueDe(c.g)).estoque).toBe(1);
    // a peça devolvida não voltou para venda (não foi marcada)
    expect((await estoqueDe(c.m)).estoque).toBe(5);
    const fim = await repo.detalheTroca(r.id);
    expect(fim?.itens[0]).toMatchObject({ substitutaId: c.g, substitutaTexto: "G · Preto" });
  });

  it("vale-compra: cupom de valor, uso único, com validade", async () => {
    const c = await cenario({ qtd: 1 });
    const r = await repo.abrirPeloPainel(c.numero, { tipo: "devolucao", motivoId: motivo("Produto com defeito"), descricao: "Raio quebrado", itens: [{ pedidoItemId: c.item.id, qtd: 1 }] }, quem, {}, aviso);
    if (!r.ok) throw new Error(r.erro);
    await repo.aprovar(r.id, { reversa: "", observacao: "" }, quem, {}, aviso);
    await repo.receber(r.id, [], quem, {}, aviso);
    const v = await repo.concluir(r.id, { resolucao: "vale", creditoCentavos: 5_000 }, quem, {}, aviso);
    if (!v.ok) throw new Error(v.erro);
    expect(v.cupom).toMatch(/^VALE-/);
    const [cp] = await db().select().from(schema.cupom).where(eq(schema.cupom.codigo, v.cupom!));
    expect(cp).toMatchObject({ tipo: "valor", valor: 5_000, limiteUsos: 1, ativo: true });
    expect(cp.fim!.getTime()).toBeGreaterThan(Date.now() + 300 * 86_400_000);
    expect(avisos.at(-1)?.texto).toContain(v.cupom!);
  });

  it("recusar depois de receber tira de novo do estoque; se a peça já foi vendida, não deixa", async () => {
    const c = await cenario({ qtd: 1 });
    const abrir = async () => {
      const r = await repo.abrirPeloPainel(c.numero, { tipo: "devolucao", motivoId: motivo("Avaria no transporte"), descricao: "", itens: [{ pedidoItemId: c.item.id, qtd: 1 }] }, quem, {}, aviso);
      if (!r.ok) throw new Error(r.erro);
      await repo.aprovar(r.id, { reversa: "", observacao: "" }, quem, {}, aviso);
      const det = await repo.detalheTroca(r.id);
      await repo.receber(r.id, [det!.itens[0].id], quem, {}, aviso);
      return r.id;
    };
    const id = await abrir();
    expect((await estoqueDe(c.m)).estoque).toBe(6);
    expect(await repo.recusar(id, "não", quem, {}, aviso)).toMatchObject({ ok: false });
    expect(await repo.recusar(id, "Peça com sinais de uso", quem, {}, aviso)).toEqual({ ok: true });
    expect((await estoqueDe(c.m)).estoque).toBe(5);
    expect(avisos.at(-1)?.texto).toContain("Peça com sinais de uso");

    // recusada libera a quantidade para outro pedido de troca
    const id2 = await abrir();
    await db().update(schema.variacao).set({ reservado: 6 }).where(eq(schema.variacao.id, c.m));
    expect(await repo.recusar(id2, "Peça com sinais de uso", quem, {}, aviso)).toMatchObject({ ok: false });
    expect((await repo.detalheTroca(id2))?.status).toBe("recebida");
    expect((await estoqueDe(c.m)).estoque).toBe(6);
  });

  it("resumo: abertas, motivos e produtos dos últimos 30 dias", async () => {
    const r = await repo.resumoTrocas();
    expect(r.abertas).toBeGreaterThan(0);
    expect(r.motivos.map((m) => m.motivo)).toEqual(expect.arrayContaining(["Tamanho não serviu", "Produto com defeito"]));
    expect(r.produtos.length).toBeGreaterThan(0);
    expect(r.tempoMedioDias).not.toBeNull();
    const abertas = await repo.listarTrocas("abertas");
    expect(abertas.every((t) => ["solicitada", "aprovada", "recebida"].includes(t.status))).toBe(true);
  });
});
