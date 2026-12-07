import { describe, expect, it } from "vitest";
import { BASE_NOTA, calcularNota, configValida, faixaDaNota, REGRAS_PADRAO } from "./nota";

describe("nota de risco", () => {
  it("sem regra disparada fica na base e aprova", () => {
    expect(calcularNota([])).toMatchObject({ nota: BASE_NOTA, faixa: "aprova", motivos: [] });
  });

  it("faixas: 0–29 aprova, 30–59 revisão, 60+ bloqueia", () => {
    expect(faixaDaNota(0)).toBe("aprova");
    expect(faixaDaNota(29)).toBe("aprova");
    expect(faixaDaNota(30)).toBe("revisao");
    expect(faixaDaNota(59)).toBe("revisao");
    expect(faixaDaNota(60)).toBe("bloqueia");
    expect(faixaDaNota(100)).toBe("bloqueia");
  });

  it("cada ponto grava o motivo", () => {
    const r = calcularNota(["titular_diferente", "primeira_compra_alta"]);
    expect(r.nota).toBe(BASE_NOTA + 25 + 15);
    expect(r.motivos.map((m) => m.codigo)).toEqual(["titular_diferente", "primeira_compra_alta"]);
    expect(r.motivos.every((m) => m.descricao.length > 0)).toBe(true);
  });

  it("lista de bloqueio leva direto a bloquear", () => {
    expect(calcularNota(["lista_bloqueio"]).faixa).toBe("bloqueia");
  });

  it("3DS e cliente recorrente reduzem, mas a nota nunca fica abaixo de 0", () => {
    expect(calcularNota(["autenticado_3ds", "cliente_recorrente"]).nota).toBe(0);
  });

  it("nota nunca passa de 100", () => {
    expect(calcularNota(REGRAS_PADRAO.filter((r) => r.peso > 0).map((r) => r.codigo)).nota).toBe(100);
  });

  it("regra desligada não pontua", () => {
    const regras = REGRAS_PADRAO.map((r) => (r.codigo === "vpn_proxy" ? { ...r, ativa: false } : r));
    expect(calcularNota(["vpn_proxy"], regras).nota).toBe(BASE_NOTA);
  });

  it("código desconhecido é ignorado", () => {
    expect(calcularNota(["nao_existe"]).nota).toBe(BASE_NOTA);
  });

  it("o motivo leva o detalhe do sinal", () => {
    expect(calcularNota([{ codigo: "endereco_compartilhado", detalhe: "Usado por outro CPF/CNPJ" }]).motivos[0]).toMatchObject({ peso: 20, detalhe: "Usado por outro CPF/CNPJ" });
  });

  it("base e faixas editáveis", () => {
    const config = { base: 0, aprova: 19, revisao: 39 };
    expect(calcularNota(["endereco_compartilhado"], REGRAS_PADRAO, config)).toMatchObject({ nota: 20, faixa: "revisao" });
    expect(calcularNota(["endereco_compartilhado", "primeira_compra_alta", "email_nome_diferente"], REGRAS_PADRAO, config)).toMatchObject({ nota: 40, faixa: "bloqueia" });
    expect(faixaDaNota(25, config)).toBe("revisao");
  });

  it("faixas inválidas são recusadas", () => {
    expect(configValida({ base: 8, aprova: 29, revisao: 59 })).toBeNull();
    expect(configValida({ base: 8, aprova: 60, revisao: 59 })).not.toBeNull();
    expect(configValida({ base: 8, aprova: 29, revisao: 100 })).not.toBeNull();
    expect(configValida({ base: 80, aprova: 29, revisao: 59 })).not.toBeNull();
    expect(configValida({ base: 8.5, aprova: 29, revisao: 59 })).not.toBeNull();
  });
});
