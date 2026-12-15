import { afterAll, describe, expect, it } from "vitest";
import { and, eq, like } from "drizzle-orm";
import { schema } from "@/db";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import { PERFIS_PADRAO } from "@/modules/auth/permissoes";
import { adicionarItem, confirmarPagamento, criarCarrinho, criarPedido } from "@/modules/pedidos/repositorio";
import { criarUsuario, db } from "@/test/apoio";
import { admin, ctx, entrada, formaTabela, ipUnico, novoProduto, unico } from "@/test/loja";
import {
  alertasDoUsuario,
  detectarAlertas,
  enviarAlertasPendentes,
  ligarAlertaEmail,
  marcarAlertasLidos,
  mudarLimiteEstoque,
  mudarPreferenciaAlertas,
  obterConfigAlertas,
  type EnviarAlerta,
} from "./repositorio";

type Enviado = { para: string; assunto: string; url?: string };
const enviados: Enviado[] = [];
const falso: EnviarAlerta = async (para, e) => {
  enviados.push({ para, assunto: e.assunto, url: e.botao?.url });
  return { bloqueado: false };
};
const alertasDo = (pedidoId: string) => db().select().from(schema.alerta).where(eq(schema.alerta.pedidoId, pedidoId));
const doAssunto = (trecho: string) => enviados.filter((x) => x.assunto.includes(trecho));

async function usuarioDoPerfil(perfil: string): Promise<UsuarioSessao & { email: string }> {
  const u = await criarUsuario({ perfil });
  const permissoes = PERFIS_PADRAO.find((p) => p.nome === perfil)!.permissoes;
  return { id: u.id, nome: u.nome, email: u.email, perfil, permissoes, deveTrocarSenha: false, sessaoId: "00000000-0000-0000-0000-000000000000" };
}

/** Pedido de 2 unidades; `email` descartável faz o antifraude segurar o pagamento em análise. */
async function novoPedido(o: { estoque?: number; email?: string; preco?: number } = {}) {
  const u = await admin();
  const { variacaoId, produtoId } = await novoProduto(u, { preco: o.preco ?? 100_000, estoque: o.estoque ?? 10 });
  const formaId = await formaTabela(u);
  const car = await criarCarrinho();
  const a = await adicionarItem(car, variacaoId, 2);
  if (!a.ok) throw new Error(a.erro);
  const e = await entrada(car, formaId);
  // comprador único (telefone, endereço e aparelho), como no teste do antifraude: não soma sinais de outros testes
  const k = unico();
  if (o.email) {
    e.contato = { ...e.contato, email: o.email, whatsapp: `489${String(Date.now()).slice(-8)}` };
    e.endereco = { ...e.endereco, numero: k };
  }
  const r = await criarPedido(car, e, { ip: ipUnico(), navegador: "Mozilla/5.0 Teste", ...(o.email ? { aparelho: `ap${k}`.padEnd(22, "x").slice(0, 22) } : {}) });
  if (!r.ok) throw new Error(r.erro);
  const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.numero, r.numero));
  return { p, u, variacaoId, produtoId };
}

const configAntes = obterConfigAlertas();
afterAll(async () => {
  // devolve a configuração global como estava (outros testes leem o padrão)
  const c = await configAntes;
  const u = await admin();
  await mudarLimiteEstoque(c.estoqueLimite, u, ctx);
  for (const [t, v] of Object.entries(c.email)) await ligarAlertaEmail(t as keyof typeof c.email, v, u, ctx);
});

describe("alertas internos (Passo 24)", () => {
  it("novo pedido pago: um alerta, sem dado pessoal; o e-mail desligado por padrão deixa só no sino", async () => {
    const { p } = await novoPedido();
    expect(await confirmarPagamento(p.id, "Pix recebido", { tipo: "sistema" })).toEqual({ ok: true, status: "pago" });
    await detectarAlertas({ limite: 1000 });
    await detectarAlertas({ limite: 1000 });
    const [a, ...resto] = (await alertasDo(p.id)).filter((x) => x.tipo === "pedido_novo");
    expect(resto).toHaveLength(0);
    expect(a).toMatchObject({ titulo: `Novo pedido #${p.numero}`, link: `/admin/pedidos?pedido=${p.numero}`, permissao: "pedidos.ver", emailStatus: null });
    expect(a.texto).toMatch(/^R\$\s?[\d.]+,\d\d · Pix · 2 itens · entrega$/);
    expect(`${a.titulo} ${a.texto}`).not.toMatch(/Ana|ana@|Souza/);
  });

  it("pedido em análise: alerta com a nota e e-mail para quem tem a fila do antifraude", async () => {
    const analista = await usuarioDoPerfil("Analista de risco");
    const catalogo = await usuarioDoPerfil("Cadastro/catálogo");
    const semEmail = await usuarioDoPerfil("Analista de risco");
    await mudarPreferenciaAlertas(semEmail, false, ctx);
    const { p } = await novoPedido({ email: `xk7q2pz9@${unico()}.mailinator.com`, preco: 50_000 });
    expect(await confirmarPagamento(p.id, "Pix recebido", { tipo: "sistema" })).toEqual({ ok: true, status: "em_analise" });
    await detectarAlertas({ limite: 1000 });
    const [a] = (await alertasDo(p.id)).filter((x) => x.tipo === "pedido_analise");
    expect(a).toMatchObject({ titulo: `Pedido #${p.numero} em análise`, link: `/admin/antifraude?pedido=${p.numero}`, emailStatus: "enviando" });
    expect(a.texto).toMatch(/nota de risco \d+/);
    expect((await alertasDo(p.id)).some((x) => x.tipo === "pedido_novo")).toBe(false);

    await enviarAlertasPendentes({ enviar: falso, limite: 1000 });
    const meus = doAssunto(`Pedido #${p.numero} em análise`);
    expect(meus.map((x) => x.para)).toContain(analista.email);
    expect(meus.map((x) => x.para)).not.toContain(catalogo.email);
    expect(meus.map((x) => x.para)).not.toContain(semEmail.email);
    expect(meus[0].url).toMatch(new RegExp(`/admin/antifraude\\?pedido=${p.numero}$`));
    const [depois] = await db().select().from(schema.alerta).where(eq(schema.alerta.id, a.id));
    expect(depois.emailStatus).toBe("enviado");
    expect(depois.emailFeitos).toContain(analista.id);
    // não repete
    await enviarAlertasPendentes({ enviar: falso, limite: 1000 });
    expect(doAssunto(`Pedido #${p.numero} em análise`)).toHaveLength(meus.length);

    // sino: o analista vê, o catálogo não
    const sino = await alertasDoUsuario(analista);
    expect(sino.alertas.find((x) => x.id === a.id)).toMatchObject({ novo: true, quando: "agora" });
    expect(sino.novos).toBeGreaterThanOrEqual(1);
    expect((await alertasDoUsuario(catalogo)).alertas.some((x) => x.id === a.id)).toBe(false);
    await marcarAlertasLidos(analista.id);
    const lido = await alertasDoUsuario(analista);
    expect(lido.novos).toBe(0);
    expect(lido.alertas.find((x) => x.id === a.id)?.novo).toBe(false);
  });

  it("estoque baixo: a venda que deixa a variação com até o limite avisa quem cuida do catálogo", async () => {
    const u = await admin();
    await mudarLimiteEstoque(2, u, ctx);
    const baixo = await novoPedido({ estoque: 3 });
    const folgado = await novoPedido({ estoque: 10 });
    for (const x of [baixo, folgado]) expect(await confirmarPagamento(x.p.id, "Pix recebido", { tipo: "sistema" })).toMatchObject({ ok: true });
    await detectarAlertas({ limite: 1000 });
    const [a] = (await alertasDo(baixo.p.id)).filter((x) => x.tipo === "estoque_baixo");
    expect(a).toMatchObject({ permissao: "catalogo", link: `/admin/catalogo/${baixo.produtoId}` });
    expect(a.texto).toMatch(/1 unidade à venda/);
    expect((await alertasDo(folgado.p.id)).some((x) => x.tipo === "estoque_baixo")).toBe(false);
    // limite maior pega o outro na próxima volta
    await mudarLimiteEstoque(8, u, ctx);
    await detectarAlertas({ limite: 1000 });
    expect((await alertasDo(folgado.p.id)).filter((x) => x.tipo === "estoque_baixo")).toHaveLength(1);
    const audit = await db()
      .select()
      .from(schema.auditoria)
      .where(and(eq(schema.auditoria.usuarioId, u.id), eq(schema.auditoria.acao, "alertas.estoque_limite")));
    expect(audit.map((x) => x.descricao)).toContain("Mudou o limite do alerta de estoque baixo de 2 para 8");
  });

  it("Bruning parada: um alerta por parada; sem BRUNING_TOKEN, nada", async () => {
    const antes = { token: process.env.BRUNING_TOKEN, intervalo: process.env.BRUNING_INTERVALO_MIN };
    const futuro = new Date(Date.now() + 30 * 86_400_000);
    try {
      delete process.env.BRUNING_TOKEN;
      await detectarAlertas({ agora: futuro, limite: 1000 });
      const semToken = await db().select().from(schema.alerta).where(like(schema.alerta.chave, "bruning:produtos:%"));
      process.env.BRUNING_TOKEN = "teste-sem-uso";
      process.env.BRUNING_INTERVALO_MIN = "15";
      await db().insert(schema.integracaoLog).values({ servico: "bruning", operacao: "produtos", resultado: "ok", mensagem: "teste", criadoEm: new Date() });
      await detectarAlertas({ agora: futuro, limite: 1000 });
      await detectarAlertas({ agora: futuro, limite: 1000 });
      const parada = await db().select().from(schema.alerta).where(like(schema.alerta.chave, "bruning:produtos:%"));
      expect(parada.length).toBe(semToken.length + 1);
      const nova = parada.find((x) => !semToken.some((s) => s.id === x.id))!;
      expect(nova).toMatchObject({ tipo: "integracao_parada", permissao: "usuarios", link: "/admin/integracoes" });
      expect(nova.texto).toMatch(/última leitura boa foi em/);
      // voltou e parou de novo: novo alerta
      await db()
        .insert(schema.integracaoLog)
        .values({ servico: "bruning", operacao: "produtos", resultado: "ok", mensagem: "teste", criadoEm: new Date(Date.now() + 1000) });
      await detectarAlertas({ agora: futuro, limite: 1000 });
      expect((await db().select().from(schema.alerta).where(like(schema.alerta.chave, "bruning:produtos:%"))).length).toBe(parada.length + 1);
      // funcionando: nada
      const total = (await db().select().from(schema.alerta)).length;
      await detectarAlertas({ agora: new Date(Date.now() + 5 * 60_000), limite: 1000 });
      expect((await db().select().from(schema.alerta).where(like(schema.alerta.chave, "bruning:produtos:%"))).length).toBe(parada.length + 1);
      expect(total).toBeGreaterThan(0);
    } finally {
      if (antes.token === undefined) delete process.env.BRUNING_TOKEN;
      else process.env.BRUNING_TOKEN = antes.token;
      if (antes.intervalo === undefined) delete process.env.BRUNING_INTERVALO_MIN;
      else process.env.BRUNING_INTERVALO_MIN = antes.intervalo;
    }
  });

  it("e-mail que falha: guarda o erro sem endereço e a nova tentativa não repete para quem já recebeu", async () => {
    const u = await admin();
    await ligarAlertaEmail("pedido_novo", true, u, ctx);
    const r1 = await usuarioDoPerfil("Operação/expedição");
    const r2 = await usuarioDoPerfil("Operação/expedição");
    const { p } = await novoPedido();
    await confirmarPagamento(p.id, "Pix recebido", { tipo: "sistema" });
    await detectarAlertas({ limite: 1000 });
    const assunto = `Novo pedido #${p.numero} ·`;
    // falha ao chegar no segundo destinatário deste alerta
    const quebra: EnviarAlerta = async (para, e) => {
      if (e.assunto.startsWith(assunto) && para === r2.email) throw new Error(`550 caixa ${para} cheia`);
      return falso(para, e);
    };
    // pode precisar de mais de uma volta: outros alertas pendentes do banco de teste vêm antes
    for (let i = 0; i < 5; i++) {
      const [a] = (await alertasDo(p.id)).filter((x) => x.tipo === "pedido_novo");
      if (a.emailStatus !== "enviando") break;
      await enviarAlertasPendentes({ enviar: quebra, limite: 1000 });
    }
    const [falhou] = (await alertasDo(p.id)).filter((x) => x.tipo === "pedido_novo");
    expect(falhou).toMatchObject({ emailStatus: "erro", emailTentativas: 1, emailErro: "550 caixa [e-mail] cheia" });
    expect(falhou.emailFeitos).toContain(r1.id);
    expect(falhou.emailFeitos).not.toContain(r2.id);
    const r1Antes = doAssunto(assunto).filter((x) => x.para === r1.email).length;
    expect(r1Antes).toBe(1);

    // passados 5 min, tenta de novo só para quem faltou
    await db()
      .update(schema.alerta)
      .set({ emailAtualizadoEm: new Date(Date.now() - 10 * 60_000) })
      .where(eq(schema.alerta.id, falhou.id));
    await enviarAlertasPendentes({ enviar: falso, limite: 1000 });
    const [ok] = await db().select().from(schema.alerta).where(eq(schema.alerta.id, falhou.id));
    expect(ok).toMatchObject({ emailStatus: "enviado", emailTentativas: 2, emailErro: null });
    expect(doAssunto(assunto).filter((x) => x.para === r1.email)).toHaveLength(1);
    expect(doAssunto(assunto).filter((x) => x.para === r2.email)).toHaveLength(1);

    const audit = await db()
      .select()
      .from(schema.auditoria)
      .where(and(eq(schema.auditoria.usuarioId, u.id), eq(schema.auditoria.acao, "alertas.email")));
    expect(audit.map((x) => x.descricao)).toContain('Ligou o e-mail do alerta "Novo pedido pago"');
  });
});
