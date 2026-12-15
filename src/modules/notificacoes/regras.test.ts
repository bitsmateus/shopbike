import { describe, expect, it } from "vitest";
import {
  aplicarTextos,
  diaEHora,
  ehEvento,
  emailDoCarrinho,
  emailDoPedido,
  EVENTOS,
  exemploDoEvento,
  hora,
  INFO_EVENTO,
  lerConfigNotificacoes,
  lerTextosAviso,
  limparErro,
  listaItens,
  primeiroNome,
  type DadosPedidoAviso,
} from "./regras";

const base: DadosPedidoAviso = {
  nome: "Ana Maria Souza",
  numero: 100123,
  link: "https://loja.test/pedido/abc",
  lojaUrl: "https://loja.test",
  totalCentavos: 40_960,
  forma: "pix",
  retirada: false,
  freteNome: "Correios PAC",
  prazo: "até 6 dias úteis",
  itens: [{ nome: "Pneu 29", variacao: "Preto", qtd: 2, totalCentavos: 31_980 }],
};
const texto = (e: { paragrafos: string[] }) => e.paragrafos.join("\n");

describe("configuração dos avisos", () => {
  it("o que não está gravado fica ligado; valor que não é booleano é ignorado", () => {
    expect(lerConfigNotificacoes(null).email).toEqual(Object.fromEntries(EVENTOS.map((e) => [e, true])));
    const c = lerConfigNotificacoes({ email: { pix_lembrete: false, pedido_enviado: "não", outro: false } });
    expect(c.email.pix_lembrete).toBe(false);
    expect(c.email.pedido_enviado).toBe(true);
    expect("outro" in c.email).toBe(false);
  });
  it("todo evento tem rótulo e momento", () => {
    for (const e of EVENTOS) expect(INFO_EVENTO[e].rotulo && INFO_EVENTO[e].quando).toBeTruthy();
    expect(ehEvento("pix_lembrete")).toBe(true);
    expect(ehEvento("nf_emitida")).toBe(false);
  });
});

describe("textos", () => {
  it("formata nome, hora e itens", () => {
    expect(primeiroNome("  Ana Maria Souza ")).toBe("Ana");
    expect(primeiroNome("")).toBe("cliente");
    const d = new Date("2026-12-14T17:30:00Z");
    expect(hora(d)).toBe("14:30");
    expect(diaEHora(d)).toBe("14/12 às 14:30");
    const itens = Array.from({ length: 7 }, (_, i) => ({ nome: `Item ${i + 1}`, variacao: "", qtd: 1 }));
    expect(listaItens(itens)).toEqual(["1 × Item 1", "1 × Item 2", "1 × Item 3", "1 × Item 4", "1 × Item 5", "e mais 2 itens"]);
    expect(listaItens(base.itens)[0]).toMatch(/^2 × Pneu 29 \(Preto\) · R\$\s?319,80$/);
  });

  it("pagamento aprovado: entrega com prazo ou retirada", () => {
    const e = emailDoPedido("pagamento_aprovado", base);
    expect(e.assunto).toBe("Pedido #100123 confirmado · ShopBike");
    expect(texto(e)).toContain("Olá, Ana.");
    expect(texto(e)).toMatch(/Total: R\$\s?409,60/);
    expect(texto(e)).toContain("Entrega: Correios PAC (até 6 dias úteis)");
    expect(e.botao).toEqual({ texto: "Acompanhar o pedido", url: base.link });
    expect(texto(emailDoPedido("pagamento_aprovado", { ...base, retirada: true }))).toContain("Você vai retirar na loja");
  });

  it("lembrete do Pix: valor, hora de vencimento e o aviso do cartão no Pix + cartão", () => {
    const pix = { valorCentavos: 10_000, venceEm: new Date("2026-12-14T17:30:00Z"), comCartao: false };
    const e = emailDoPedido("pix_lembrete", { ...base, pix });
    expect(texto(e)).toMatch(/o Pix de R\$\s?100,00 ainda não foi pago/);
    expect(texto(e)).toContain("O código vale até as 14:30.");
    expect(texto(e)).not.toContain("cartão");
    expect(e.botao?.texto).toBe("Pagar com Pix");
    expect(texto(emailDoPedido("pix_lembrete", { ...base, pix: { ...pix, comCartao: true } }))).toContain("O cartão só é cobrado quando o Pix for pago.");
  });

  it("cancelado sem pagamento: online e pagar na retirada", () => {
    expect(texto(emailDoPedido("pedido_expirado", base))).toContain("Nenhum valor foi cobrado.");
    const r = emailDoPedido("pedido_expirado", { ...base, forma: "retirada" });
    expect(texto(r)).toContain("A reserva do pedido #100123 acabou sem o pagamento na loja");
    expect(r.botao?.url).toBe("https://loja.test");
  });

  it("retirada: reserva com prazo e pronto para retirar", () => {
    const r = emailDoPedido("reserva_retirada", { ...base, forma: "retirada", retirada: true, reservaAte: new Date("2026-12-16T17:30:00Z") });
    expect(texto(r)).toContain("Venha à loja até 16/12 às 14:30, pague na hora");
    expect(texto(emailDoPedido("reserva_retirada", { ...base, reservaAte: null }))).toContain("Venha à loja, pague na hora");
    expect(emailDoPedido("pronto_retirada", base).titulo).toBe("Pode vir buscar");
  });

  it("enviado: transportadora, código, prazo e nota; sem código não inventa", () => {
    const e = emailDoPedido("pedido_enviado", { ...base, envio: { transportadora: "Correios PAC", codigo: "AB123456789BR", nf: "12345" } });
    expect(e.paragrafos).toEqual(expect.arrayContaining(["O pedido #100123 foi despachado por Correios PAC.", "Código de rastreio: AB123456789BR", "Prazo de entrega: até 6 dias úteis.", "Nota fiscal: 12345"]));
    const s = emailDoPedido("pedido_enviado", { ...base, prazo: "", envio: { transportadora: "Transportadora X", codigo: null, nf: null } });
    expect(texto(s)).not.toMatch(/Código de rastreio|Nota fiscal|Prazo/);
    expect(texto(s)).toContain("despachado por Transportadora X");
  });

  it("carrinho: itens sem preço e como parar de receber", () => {
    const e = emailDoCarrinho({ nome: "Bruno", itens: [{ nome: "Selim", variacao: "", qtd: 1 }], link: "https://loja.test/carrinho/voltar/x" });
    expect(e.paragrafos).toContain("1 × Selim");
    expect(texto(e)).not.toContain("R$");
    expect(e.rodape).toContain("desmarque em Minha conta › Meus dados");
    expect(e.botao?.url).toBe("https://loja.test/carrinho/voltar/x");
  });

  it("todo evento tem prévia", () => {
    for (const ev of EVENTOS) {
      const e = exemploDoEvento(ev);
      expect(e.assunto.length).toBeGreaterThan(5);
      expect(e.paragrafos.length).toBeGreaterThan(1);
    }
  });
});

describe("erro do envio", () => {
  it("tira o endereço de e-mail e limita o tamanho", () => {
    expect(limparErro("550 5.1.1 <ana.souza@exemplo.com.br>: Recipient address rejected")).toBe("550 5.1.1 <[e-mail]>: Recipient address rejected");
    expect(limparErro("falhou para ana@x.com e bia@y.com")).toBe("falhou para [e-mail] e [e-mail]");
    expect(limparErro("x".repeat(500))).toHaveLength(200);
    expect(limparErro("   ")).toBe("Falha no envio");
  });
});

describe("textos editáveis dos avisos", () => {
  it("vazio usa o padrão; marcadores trocam nome e número; a mensagem da loja vem depois do automático", () => {
    const padrao = emailDoPedido("pagamento_aprovado", base);
    expect(emailDoPedido("pagamento_aprovado", base, {})).toEqual(padrao);
    const e = emailDoPedido("pagamento_aprovado", base, { assunto: "{nome}, o pedido #{numero} foi aprovado", titulo: "Tudo certo", botao: "Ver pedido", extra: "Linha 1\n\nLinha 2" });
    expect(e.assunto).toBe("Ana, o pedido #100123 foi aprovado");
    expect(e.titulo).toBe("Tudo certo");
    expect(e.botao).toEqual({ texto: "Ver pedido", url: padrao.botao!.url });
    expect(e.paragrafos).toEqual([...padrao.paragrafos, "Linha 1", "Linha 2"]);
    expect(e.rodape).toBe(padrao.rodape);
    // carrinho não tem número: {numero} some
    expect(emailDoCarrinho({ nome: "Bruno Lima", itens: [], link: "x" }, { titulo: "Oi {nome}{numero}" }).titulo).toBe("Oi Bruno");
  });

  it("limpa e corta o texto gravado; lê configuração antiga sem textos", () => {
    expect(lerTextosAviso({ assunto: "  A\u0007ssunto\n", titulo: "", extra: "x".repeat(700), outro: "y" })).toEqual({ assunto: "A ssunto", extra: "x".repeat(600) });
    expect(lerTextosAviso({ extra: "a\r\n\r\n\r\n\r\nb" })).toEqual({ extra: "a\n\nb" });
    expect(lerConfigNotificacoes({ email: { pix_lembrete: false } })).toMatchObject({ textos: {}, email: { pix_lembrete: false, pagamento_aprovado: true } });
    expect(lerConfigNotificacoes({ textos: { pix_lembrete: { titulo: "Oi" }, inventado: { titulo: "x" } } }).textos).toEqual({ pix_lembrete: { titulo: "Oi" } });
    expect(aplicarTextos({ assunto: "a", titulo: "t", paragrafos: [], rodape: "r" }, { botao: "B" }, { nome: "x" }).botao).toBeUndefined();
  });
});
