import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema } from "@/db";
import { db } from "@/test/apoio";
import { admin, ctx } from "@/test/loja";
import { DADOS_LOJA_PADRAO } from "./dados";
import { obterDadosLoja, retratoConfiguracoes, salvarDadosLoja } from "./dados-repositorio";

describe("Configurações › Loja (dados da loja)", () => {
  it("salva, audita o que mudou e recusa CNPJ inválido sem mexer no salvo", async () => {
    const u = await admin();
    const novo = { ...DADOS_LOJA_PADRAO, razaoSocial: "ShopBike Comércio Ltda", cnpj: "11.222.333/0001-81", whatsapp: "(48) 99999-0000", avisoCheckout: "Pedidos do feriado saem na segunda." };
    const r = await salvarDadosLoja(novo, u, ctx);
    expect(r).toMatchObject({ ok: true, dados: { cnpj: "11222333000181", whatsapp: "48999990000" } });
    expect(await obterDadosLoja()).toMatchObject({ razaoSocial: "ShopBike Comércio Ltda", avisoCheckout: "Pedidos do feriado saem na segunda." });
    const [a] = await db()
      .select()
      .from(schema.auditoria)
      .where(and(eq(schema.auditoria.usuarioId, u.id), eq(schema.auditoria.acao, "loja.dados")));
    expect(a.descricao).toBe("Alterou os dados da loja: razão social, CNPJ, WhatsApp, aviso do checkout");

    expect(await salvarDadosLoja({ ...novo, cnpj: "11.222.333/0001-82" }, u, ctx)).toEqual({ ok: false, erro: "CNPJ inválido." });
    expect((await obterDadosLoja()).cnpj).toBe("11222333000181");
    // salvar igual não gera auditoria
    await salvarDadosLoja(novo, u, ctx);
    expect(
      await db()
        .select()
        .from(schema.auditoria)
        .where(and(eq(schema.auditoria.usuarioId, u.id), eq(schema.auditoria.acao, "loja.dados"))),
    ).toHaveLength(1);
    await salvarDadosLoja(DADOS_LOJA_PADRAO, u, ctx);
  });

  it("retrato da tela lê o estado real sem expor segredos", async () => {
    const r = await retratoConfiguracoes();
    expect(r.pagamentos.parcelasMax).toBeLessThanOrEqual(12);
    expect(typeof r.seo.produtos).toBe("number");
    expect(JSON.stringify(r)).not.toMatch(/token|senha/i);
  });
});
