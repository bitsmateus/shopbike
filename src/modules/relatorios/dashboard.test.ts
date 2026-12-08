import { describe, expect, it } from "vitest";
import { baseVazia, diaDeIso, type Base, type ClienteR, type VendaR } from "./dados";
import { resumoDashboard } from "./dashboard";
import { executarRelatorio, relatorioPorSlug } from "./definicoes";

const cli = (id: string): ClienteR => ({ id, nome: `Cliente ${id}`, tipo: "PF", grupo: "Sem grupo", cidade: "Tubarão", uf: "SC", regiao: "Sul", email: "", telefone: "", nascimento: "", temEndereco: true, marketing: false, desde: 0 });
const venda = (o: Partial<VendaR> & { dia: number; total: number }): VendaR => ({
  numero: String(Math.random()),
  cliente: cli("a"),
  clienteNovo: false,
  canal: "Site",
  origem: "Site",
  dispositivo: "Celular",
  pagamento: "Pix",
  parcelas: 1,
  frete: { servico: "PAC", valor: 0, prazo: 5 },
  desconto: 0,
  subtotal: o.total,
  status: "Pago",
  itens: [],
  ...o,
});

function base(): Base {
  // hoje: 10/12/2026 → mês atual de 01/12 a 10/12; anterior de 01/11 a 10/11
  const hoje = diaDeIso("2026-12-10");
  const b = baseVazia();
  return {
    ...b,
    hoje,
    inicio: diaDeIso("2026-10-01"),
    vendas: [
      venda({ dia: diaDeIso("2026-12-02"), total: 100_000, clienteNovo: true, itens: [{ produtoId: "p1", nome: "Bike", marca: "M", categoria: "", qtd: 1, preco: 100_000 }] }),
      venda({ dia: diaDeIso("2026-12-09"), total: 50_000, canal: "Link do vendedor", vendedor: "Carla", itens: [{ produtoId: "p2", nome: "Capacete", marca: "M", categoria: "", qtd: 3, preco: 16_666 }] }),
      venda({ dia: diaDeIso("2026-12-09"), total: 999_999, status: "Cancelado" }),
      venda({ dia: diaDeIso("2026-11-05"), total: 75_000 }),
      // fora da janela de comparação (depois do dia 10 de novembro)
      venda({ dia: diaDeIso("2026-11-20"), total: 500_000 }),
    ],
  };
}

describe("dashboard", () => {
  it("vendas do mês até hoje contra os mesmos dias do mês anterior, sem cancelados", () => {
    const r = resumoDashboard(base());
    expect(r.kpis.map((k) => [k.rotulo, k.valor])).toEqual([
      ["Vendas", 150_000],
      ["Pedidos pagos", 2],
      ["Ticket médio", 75_000],
      ["Clientes novos", 1],
    ]);
    expect(r.kpis[0].variacao).toBe(100);
    expect(r.serie).toHaveLength(10);
    expect(r.serie[1]).toEqual({ dia: 2, site: 100_000, link: 0, ia: 0 });
    expect(r.serie[8].link).toBe(50_000);
    expect(r.canais.find((c) => c.canal === "Link do vendedor")).toEqual({ canal: "Link do vendedor", valor: 50_000, pedidos: 1 });
    expect(r.equipe).toEqual([{ nome: "Carla", vendas: 50_000, pedidos: 1 }]);
    expect(r.maisVendidos[0]).toEqual({ nome: "Capacete", qtd: 3 });
    // 150.000 em 10 dias → 31 dias
    expect(r.projecaoMes).toBe(465_000);
  });

  it("base vazia não quebra", () => {
    const r = resumoDashboard(baseVazia(Date.UTC(2026, 11, 10, 15)));
    expect(r.kpis[0].valor).toBe(0);
    expect(r.projecaoMes).toBe(0);
    expect(r.maisVendidos).toEqual([]);
  });
});

describe("relatórios sobre a base do banco", () => {
  it("estatísticas de cadastro agrupam pela categoria da base e usam a nota gravada", () => {
    const b: Base = {
      ...baseVazia(),
      categorias: [{ slug: "c1", nome: "Mountain bike" }, { slug: "", nome: "Sem categoria" }],
      produtos: [
        { id: "1", nome: "A", marca: "X", ativo: true, categoria: "c1", preco: 1000, precoDe: null, variacoes: [{ estoque: 2 }, { estoque: 0 }], nota: 90 },
        { id: "2", nome: "B", marca: "X", ativo: false, categoria: "", preco: 500, precoDe: null, variacoes: [{ estoque: 0 }], nota: 40 },
      ],
    };
    const e = executarRelatorio(relatorioPorSlug("estatisticas-de-cadastro")!, {}, b);
    expect(e.linhas.map((l) => [l.item, l.produtos, l.skusZerados, l.nota])).toEqual(
      expect.arrayContaining([
        ["Mountain bike", 1, 1, 90],
        ["Sem categoria", 1, 1, 40],
      ]),
    );
    const est = executarRelatorio(relatorioPorSlug("estoque-agrupado")!, { agrupar: "categoria" }, b);
    expect(est.kpis[0].valor).toBe(2);
  });

  it("relatório de clientes usa os grupos cadastrados mais 'Sem grupo'", () => {
    const b: Base = { ...base(), grupos: ["Lojista"], clientes: [cli("a"), { ...cli("b"), grupo: "Lojista" }] };
    const e = executarRelatorio(relatorioPorSlug("relatorio-de-clientes")!, { periodo: "mes" }, b);
    expect(e.linhas.map((l) => [l.item, l.clientes])).toEqual(
      expect.arrayContaining([
        ["Lojista", 1],
        ["Sem grupo", 1],
      ]),
    );
  });
});
