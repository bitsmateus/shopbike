import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { schema } from "@/db";
import { adicionarItem, confirmarPagamento, criarCarrinho, criarPedido } from "@/modules/pedidos/repositorio";
import { auditoriaDe, db } from "@/test/apoio";
import { admin, ctx, entrada, formaTabela, ipUnico, novoProduto } from "@/test/loja";
import { nxFalsa } from "@/test/nx-falsa";
import { enfileirarVendasCrm, enviarLead, enviarVendaCrm, painelCrm, reenviarCrm, rotinaCrm } from "./repositorio";

const API_ID = `api-${Date.now()}`;
const TOKEN = `tok${Date.now()}segredoNx`;
const falsa = nxFalsa(API_ID);
const sufixo = String(Date.now()).slice(-8);

const ENV = { NX_CRM_LIGADO: "1", NX_API_ID: API_ID, NX_API_TOKEN: TOKEN, NX_CRM_FUNIL_ID: "62", NX_CRM_ETAPA_LEAD_ID: "187", NX_CRM_ETAPA_VENDA_ID: "190", NX_CRM_RESPONSAVEL_ID: "797", NX_CRM_TAG_SITE_ID: "1445" };
const antes: Record<string, string | undefined> = {};

beforeAll(async () => {
  await falsa.iniciar();
  for (const [k, v] of Object.entries({ ...ENV, NX_API_URL: falsa.url })) {
    antes[k] = process.env[k];
    process.env[k] = v;
  }
});
afterAll(async () => {
  for (const [k, v] of Object.entries(antes)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await falsa.parar();
});

const novoLead = async (o: Partial<typeof schema.lead.$inferInsert>) =>
  (await db().insert(schema.lead).values({ origem: "popup", consentimento: "Aceito", ...o }).returning())[0];
const leadPorId = async (id: string) => (await db().select().from(schema.lead).where(eq(schema.lead.id, id)))[0];
const chamadasDe = (rota: string) => falsa.estado.chamadas.filter((c) => c.rota === rota);
const logs = async () => db().select().from(schema.integracaoLog).where(eq(schema.integracaoLog.servico, "nx_crm")).orderBy(desc(schema.integracaoLog.criadoEm)).limit(50);

describe("leads no CRM NX", () => {
  it("lead com WhatsApp vira oportunidade aberta com a tag do site; o log não leva dado pessoal", async () => {
    const l = await novoLead({ nome: "Bruna Teste", email: `bruna${sufixo}@exemplo.com`, whatsapp: `489${sufixo}`, interesse: "Bike aro 29", pagina: "/p/bike" });
    falsa.estado.chamadas.length = 0;
    expect(await enviarLead(l.id)).toEqual({ ok: true, situacao: "enviado" });
    const [op] = chamadasDe("createOpportunity");
    expect(op.auth).toBe(`Bearer ${TOKEN}`);
    expect(op.corpo).toMatchObject({ number: `55489${sufixo}`, contactName: "Bruna Teste", status: "open", pipelineId: 62, stageId: 187, responsibleId: 797, value: 0 });
    expect(chamadasDe("addTagContact")[0].corpo).toEqual({ number: `55489${sufixo}`, tagId: 1445 });
    const depois = await leadPorId(l.id);
    expect(depois.crmStatus).toBe("enviado");
    expect(depois.crmEnviadoEm).not.toBeNull();
    // de novo não manda outra vez
    expect(await enviarLead(l.id)).toEqual({ ok: true, situacao: "enviado" });
    expect(chamadasDe("createOpportunity")).toHaveLength(1);
    const texto = JSON.stringify(await logs());
    expect(texto).not.toContain("Bruna");
    expect(texto).not.toContain(sufixo);
    expect(texto).not.toContain(TOKEN);
  });

  it("lead só com e-mail fica 'sem WhatsApp' e não chama o CRM", async () => {
    const l = await novoLead({ email: `so-email${sufixo}@exemplo.com`, origem: "rodape" });
    falsa.estado.chamadas.length = 0;
    expect(await enviarLead(l.id)).toEqual({ ok: true, situacao: "ignorado" });
    expect(falsa.estado.chamadas).toHaveLength(0);
    expect((await leadPorId(l.id)).crmStatus).toBe("ignorado");
  });

  it("CRM fora do ar: erro com nova tentativa; 400 para de tentar sozinho; o botão do painel reenvia e audita", async () => {
    const l = await novoLead({ whatsapp: `488${sufixo}` });
    falsa.estado.falhar = { vezes: 1, status: 503, corpo: { error: "ERR_INTERNAL" } };
    expect(await enviarLead(l.id)).toEqual({ ok: false, situacao: "erro" });
    let d = await leadPorId(l.id);
    expect(d.crmStatus).toBe("erro");
    expect(d.crmErro).toBe("o CRM NX respondeu 503: ERR_INTERNAL");
    expect(d.crmTentativas).toBe(1);
    expect(d.crmProximaTentativa!.getTime()).toBeGreaterThan(Date.now());

    falsa.estado.falhar = { vezes: 1, status: 400, corpo: { error: "ERR_STAGE_NOT_FOUND" } };
    expect(await enviarLead(l.id)).toEqual({ ok: false, situacao: "erro" });
    d = await leadPorId(l.id);
    expect(d.crmProximaTentativa).toBeNull();

    // leads de outros arquivos de teste não ocupam a vez (20 por rodada)
    await db().update(schema.lead).set({ crmStatus: "ignorado" }).where(and(inArray(schema.lead.crmStatus, ["pendente", "erro"]), ne(schema.lead.id, l.id)));
    const u = await admin();
    const r = await reenviarCrm(u, ctx);
    expect(r.ok).toBe(true);
    expect((await leadPorId(l.id)).crmStatus).toBe("enviado");
    expect(await auditoriaDe(u.id)).toContain("integracao.crm_reenviar");
  });
});

describe("vendas no CRM NX", () => {
  it("pedido pago vira oportunidade ganha com valor em reais e itens; desligado, a rotina não faz nada", async () => {
    const u = await admin();
    const { variacaoId } = await novoProduto(u, { preco: 129_990, estoque: 3 });
    const car = await criarCarrinho();
    const a = await adicionarItem(car, variacaoId, 1);
    if (!a.ok) throw new Error(a.erro);
    const r = await criarPedido(car, await entrada(car, await formaTabela(u), { contato: { nome: "Caio Venda", documento: "52998224725", email: "caio@exemplo.com", whatsapp: `487${sufixo}` } }), { ip: ipUnico() });
    if (!r.ok) throw new Error(r.erro);
    const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.numero, r.numero));

    // ainda não pago: não entra na fila
    await enfileirarVendasCrm();
    expect(await db().select().from(schema.crmVenda).where(eq(schema.crmVenda.pedidoId, p.id))).toHaveLength(0);

    expect(await confirmarPagamento(p.id, "Pix recebido", { tipo: "sistema" })).toEqual({ ok: true, status: "pago" });
    await enfileirarVendasCrm();
    falsa.estado.chamadas.length = 0;
    expect(await enviarVendaCrm(p.id)).toEqual({ ok: true, situacao: "enviado" });
    const [op] = chamadasDe("createOpportunity");
    expect(op.corpo).toMatchObject({ number: `55487${sufixo}`, contactName: "Caio Venda", name: `Pedido #${r.numero} (site)`, status: "win", stageId: 190, value: p.totalCentavos / 100 });
    expect(String(op.corpo.description)).toContain(`Pedido #${r.numero} pago em`);
    expect(String(op.corpo.description)).not.toContain("52998224725");
    const [fila] = await db().select().from(schema.crmVenda).where(eq(schema.crmVenda.pedidoId, p.id));
    expect(fila.situacao).toBe("enviado");
    expect(fila.oportunidadeId).toMatch(/^\d+$/);

    const painel = await painelCrm();
    expect(painel.ligado).toBe(true);
    expect(painel.vendas.enviado).toBeGreaterThanOrEqual(1);

    process.env.NX_CRM_LIGADO = "";
    expect(await rotinaCrm()).toBeNull();
    expect((await painelCrm()).ligado).toBe(false);
    process.env.NX_CRM_LIGADO = "1";
  });
});
