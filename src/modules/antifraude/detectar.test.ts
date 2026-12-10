import { describe, expect, it } from "vitest";
import { detectarSinais, type FatosRisco } from "./detectar";
import { calcularNota, REGRAS_PADRAO } from "./nota";

const base: FatosRisco = { nome: "Ana Souza", email: "ana.souza@gmail.com", totalCentavos: 100_000, bloqueados: [], outrosDocumentosNoEndereco: 0, comprasPagas: 0, comprasPagasAntigas: 0 };
const codigos = (f: Partial<FatosRisco>) => detectarSinais({ ...base, ...f }).map((s) => s.codigo);

describe("detecção dos sinais", () => {
  it("cliente comum, primeira compra pequena: nenhum sinal, nota na base", () => {
    expect(codigos({})).toEqual([]);
    expect(calcularNota(detectarSinais(base)).faixa).toBe("aprova");
  });

  it("dado na lista de bloqueio bloqueia e diz qual dado", () => {
    const s = detectarSinais({ ...base, bloqueados: [{ tipo: "telefone", valor: "48999990000", motivo: "golpe de 11/2026" }] });
    expect(s[0]).toEqual({ codigo: "lista_bloqueio", detalhe: "Telefone (48) 99999-0000 (golpe de 11/2026)" });
    expect(calcularNota(s).faixa).toBe("bloqueia");
  });

  it("endereço usado por outros CPFs", () => {
    expect(detectarSinais({ ...base, outrosDocumentosNoEndereco: 2 })).toContainEqual({ codigo: "endereco_compartilhado", detalhe: "Usado por outros 2 CPFs/CNPJs" });
  });

  it("primeira compra acima do limite da regra (que é editável)", () => {
    expect(codigos({ totalCentavos: 300_001 })).toContain("primeira_compra_alta");
    expect(codigos({ totalCentavos: 300_000 })).not.toContain("primeira_compra_alta");
    expect(codigos({ totalCentavos: 500_000, comprasPagas: 1 })).not.toContain("primeira_compra_alta");
    const regras = REGRAS_PADRAO.map((r) => (r.codigo === "primeira_compra_alta" ? { ...r, parametro: 1_000_000 } : r));
    expect(detectarSinais({ ...base, totalCentavos: 500_000 }, regras).map((s) => s.codigo)).not.toContain("primeira_compra_alta");
  });

  it("sinais do e-mail", () => {
    expect(codigos({ email: "xk7q2pz9@mailinator.com" })).toEqual(expect.arrayContaining(["email_descartavel", "email_gerado", "email_nome_diferente"]));
  });

  it("cliente antigo reduz, mas não quando há dado bloqueado", () => {
    expect(codigos({ comprasPagas: 2, comprasPagasAntigas: 1 })).toContain("cliente_recorrente");
    expect(codigos({ comprasPagas: 1, comprasPagasAntigas: 0 })).not.toContain("cliente_recorrente");
    expect(codigos({ comprasPagasAntigas: 3, bloqueados: [{ tipo: "documento", valor: "52998224725" }] })).not.toContain("cliente_recorrente");
  });

  it("sem cartão, as regras de cartão não disparam; regras sem fonte (Pix, IP) nunca disparam aqui", () => {
    const tudo = codigos({ email: "x@mailinator.com", totalCentavos: 900_000, outrosDocumentosNoEndereco: 5, bloqueados: [{ tipo: "email", valor: "x@mailinator.com" }] });
    for (const c of ["titular_diferente", "muitos_cartoes", "pix_cpf_diferente", "estado_diferente", "vpn_proxy", "autenticado_3ds"]) expect(tudo).not.toContain(c);
  });

  it("cartão (Passo 17): titular diferente, mais de 2 cartões e 3DS", () => {
    expect(codigos({ cartao: { titularConfere: true, tresDS: false }, cartoesTentados: 1 })).toEqual([]);
    expect(codigos({ cartao: { titularConfere: false, tresDS: false } })).toEqual(["titular_diferente"]);
    expect(codigos({ cartoesTentados: 2 })).not.toContain("muitos_cartoes");
    expect(detectarSinais({ ...base, cartoesTentados: 3 })).toContainEqual({ codigo: "muitos_cartoes", detalhe: "3 cartões tentados no pedido ou no aparelho" });
    const tresDS = detectarSinais({ ...base, totalCentavos: 400_000, cartao: { titularConfere: false, tresDS: true } });
    expect(tresDS.map((s) => s.codigo)).toEqual(["primeira_compra_alta", "titular_diferente", "autenticado_3ds"]);
    // 8 + 15 + 25 − 30 = 18: o 3DS segura a compra alta com titular diferente na faixa de aprovação
    expect(calcularNota(tresDS)).toMatchObject({ nota: 18, faixa: "aprova" });
  });
});
