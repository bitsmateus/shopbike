import { beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema } from "@/db";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import { auditoriaDe, db } from "@/test/apoio";
import { admin, ipUnico, novoProduto, unico } from "@/test/loja";
import * as repo from "./repositorio";

// e-mail de teste: guarda em memória em vez de mandar
const enviados: { para: string; assunto: string }[] = [];
vi.mock("@/modules/email", async (orig) => ({
  ...(await orig<typeof import("@/modules/email")>()),
  smtpConfigurado: () => true,
  enviarEmail: async (e: { para: string; assunto: string }) => {
    enviados.push({ para: e.para, assunto: e.assunto });
    return { id: "teste" };
  },
}));

let adm: UsuarioSessao;
beforeAll(async () => {
  adm = await admin();
});

const leadDe = async (email: string) => (await db().select().from(schema.lead).where(eq(schema.lead.email, email)))[0];

describe("leads", () => {
  it("um registro por contato: cadastrar de novo completa; WhatsApp acha o mesmo lead", async () => {
    const email = `lead.${unico()}@exemplo.com`;
    const zap = `4899${String(Date.now()).slice(-7)}`;
    expect(await repo.capturarLead({ email, origem: "rodape", pagina: "/" }, { ip: ipUnico() })).toEqual({ ok: true });
    expect(await repo.capturarLead({ nome: "Ana Souza", email, whatsapp: zap, origem: "popup" }, { ip: ipUnico() })).toEqual({ ok: true });
    expect(await repo.capturarLead({ whatsapp: `(${zap.slice(0, 2)}) ${zap.slice(2)}`, origem: "popup", interesse: "Speed" }, { ip: ipUnico() })).toEqual({ ok: true });
    const todos = await db().select().from(schema.lead).where(eq(schema.lead.whatsapp, zap));
    expect(todos).toHaveLength(1);
    expect(todos[0]).toMatchObject({ nome: "Ana Souza", email, origem: "rodape", interesse: "Speed", crmStatus: "pendente", consentimento: expect.stringMatching(/Aceito receber/) });

    // painel: contato mascarado; revelar e excluir ficam na auditoria (sem o contato na descrição)
    expect((await repo.resumoLeads()).novos).toBeGreaterThan(0);
    const { linhas } = await repo.listarLeads({ q: email });
    expect(linhas).toEqual([expect.objectContaining({ id: todos[0].id, nome: "Ana Souza", origem: "Rodapé" })]);
    expect(linhas[0].contato).not.toContain(zap);
    expect(await repo.revelarContato(todos[0].id, adm, {})).toMatchObject({ ok: true, email });
    const csv = await repo.exportarLeads({ q: email }, adm, {});
    expect(csv).toContain(email);
    expect(await repo.excluirLead(todos[0].id, adm, {})).toEqual({ ok: true });
    expect(await leadDe(email)).toBeUndefined();
    const acoes = await auditoriaDe(adm.id);
    expect(acoes).toEqual(expect.arrayContaining(["lead.contato_revelado", "lead.exportado", "lead.excluido"]));
    const descr = await db().select({ d: schema.auditoria.descricao }).from(schema.auditoria).where(eq(schema.auditoria.usuarioId, adm.id));
    expect(descr.some((x) => x.d.includes(email) || x.d.includes(zap))).toBe(false);
  });

  it("limite de cadastros por rede em 1 hora", async () => {
    const ip = ipUnico();
    for (let i = 0; i < 5; i++) expect(await repo.capturarLead({ email: `lote.${unico()}@exemplo.com`, origem: "popup" }, { ip })).toEqual({ ok: true });
    expect(await repo.capturarLead({ email: `lote.${unico()}@exemplo.com`, origem: "popup" }, { ip })).toMatchObject({ ok: false, erro: expect.stringMatching(/Muitos cadastros/) });
  });

  it("pop-up: só salva com cupom que existe", async () => {
    const cfg = { ativo: false, titulo: "Ganhe frete", texto: "", campo: "email" as const, botao: "Quero", cupom: "NAOEXISTE" + unico().toUpperCase(), atrasoSegundos: 5, intervaloDias: 3 };
    expect(await repo.salvarPopup(cfg, adm, {})).toMatchObject({ ok: false, erro: expect.stringMatching(/não existe/) });
    expect(await repo.salvarPopup({ ...cfg, cupom: "" }, adm, {})).toEqual({ ok: true });
    expect(await repo.obterPopup()).toMatchObject({ titulo: "Ganhe frete", intervaloDias: 3, ativo: false });
  });
});

describe("avise-me quando chegar", () => {
  it("só sem estoque; manda um aviso único quando volta; com ofertas vira lead", async () => {
    const p = await novoProduto(adm, { estoque: 0 });
    const [v] = await db().select().from(schema.variacao).where(eq(schema.variacao.id, p.variacaoId));
    const email = `avise.${unico()}@exemplo.com`;
    expect(await repo.pedirAviso({ sku: v.sku, email: "x", ofertas: false }, { ip: ipUnico() })).toMatchObject({ ok: false });
    expect(await repo.pedirAviso({ sku: v.sku, email, ofertas: true }, { ip: ipUnico() })).toEqual({ ok: true });
    expect(await repo.pedirAviso({ sku: v.sku, email: email.toUpperCase(), ofertas: false }, { ip: ipUnico() })).toEqual({ ok: true }); // repetido: não duplica
    const pend = await db().select().from(schema.avisoEstoque).where(eq(schema.avisoEstoque.variacaoId, p.variacaoId));
    expect(pend).toHaveLength(1);
    expect(await leadDe(email)).toMatchObject({ origem: "avise_me", interesse: expect.stringContaining("Produto Pedido") });

    // ainda sem estoque: nada sai
    await repo.enviarAvisosDeEstoque();
    expect(enviados.some((e) => e.para === email)).toBe(false);

    await db().update(schema.variacao).set({ estoque: 2 }).where(eq(schema.variacao.id, p.variacaoId));
    expect(await repo.pedirAviso({ sku: v.sku, email: `outro.${unico()}@exemplo.com`, ofertas: false }, {})).toMatchObject({ ok: false, erro: expect.stringMatching(/já está disponível/) });
    await repo.enviarAvisosDeEstoque(500);
    await repo.enviarAvisosDeEstoque(500);
    expect(enviados.filter((e) => e.para === email)).toEqual([{ para: email, assunto: expect.stringMatching(/^Chegou: Produto Pedido/) }]);
    const [a] = await db().select().from(schema.avisoEstoque).where(and(eq(schema.avisoEstoque.variacaoId, p.variacaoId), eq(schema.avisoEstoque.email, email)));
    expect(a.avisadoEm).not.toBeNull();
  });
});
