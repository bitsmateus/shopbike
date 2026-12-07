import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import { db } from "@/test/apoio";
import { assinaturaDoErro, registrarErro } from "./erros";

describe("registro de erros", () => {
  it("o mesmo erro vira uma linha com contador, sem dados pessoais", async () => {
    const rota = `/admin/teste-${Date.now()}`;
    await registrarErro({ erro: new Error("falhou para ana@exemplo.com no pedido 1"), rota, caminho: rota, tipo: "render" });
    await registrarErro({ erro: new Error("falhou para bia@exemplo.com no pedido 2"), rota, caminho: rota, tipo: "render" });
    const linhas = await db().select().from(schema.erroSistema).where(eq(schema.erroSistema.rota, rota));
    expect(linhas).toHaveLength(1);
    expect(linhas[0].ocorrencias).toBe(2);
    // guarda a mensagem da primeira vez e soma as repetições
    expect(linhas[0].mensagem).toBe("falhou para [e-mail] no pedido 1");
    expect(linhas[0].pilha).not.toMatch(/@exemplo\.com/);
    expect(linhas[0].assinatura).toBe(assinaturaDoErro(rota, "falhou para [e-mail] no pedido 1"));
  });

  it("erro resolvido que acontece de novo volta a ficar em aberto", async () => {
    const rota = `/admin/volta-${Date.now()}`;
    await registrarErro({ erro: new Error("caiu"), rota, caminho: rota, tipo: "route" });
    await db().update(schema.erroSistema).set({ resolvido: true }).where(eq(schema.erroSistema.rota, rota));
    await registrarErro({ erro: new Error("caiu"), rota, caminho: rota, tipo: "route" });
    const [l] = await db().select().from(schema.erroSistema).where(eq(schema.erroSistema.rota, rota));
    expect(l.resolvido).toBe(false);
    expect(l.ocorrencias).toBe(2);
  });

  it("sem rota, usa o caminho sem a busca (que pode ter token)", async () => {
    const caminho = `/admin/redefinir-senha-${Date.now()}`;
    await registrarErro({ erro: "texto solto", rota: "", caminho: `${caminho}?token=segredo`, tipo: "render" });
    const [l] = await db().select().from(schema.erroSistema).where(eq(schema.erroSistema.rota, caminho));
    expect(l.mensagem).toBe("texto solto");
  });
});
