/*
 * Avisos ao cliente por e-mail (Passo 24). Regras puras: quais avisos existem, quando vencem e o texto de cada um.
 * O repositório acha quem precisa de cada aviso, monta os dados e chama daqui. O WhatsApp da NX entra depois,
 * com os templates aprovados na Meta, usando os mesmos eventos.
 */

export const EVENTOS = ["pagamento_aprovado", "pix_lembrete", "pedido_expirado", "reserva_retirada", "pronto_retirada", "pedido_enviado", "carrinho_abandonado"] as const;
export type Evento = (typeof EVENTOS)[number];

/** Rótulo e momento de cada aviso (tela Notificações). `recuperacao` aparece também em Recuperação de vendas. */
export const INFO_EVENTO: Record<Evento, { rotulo: string; quando: string; recuperacao?: boolean }> = {
  pagamento_aprovado: { rotulo: "Pagamento aprovado", quando: "Quando o pagamento é confirmado e o antifraude aprova (não vale para pagar na retirada)" },
  pix_lembrete: { rotulo: "Lembrete do Pix", quando: "10 min depois de gerar o Pix, se ainda não foi pago e faltam 5 min ou mais para vencer", recuperacao: true },
  pedido_expirado: { rotulo: "Pedido cancelado sem pagamento", quando: "Quando o prazo de pagamento acaba e a rotina cancela o pedido", recuperacao: true },
  reserva_retirada: { rotulo: "Reserva para pagar na retirada", quando: "Logo depois do pedido com pagamento na loja" },
  pronto_retirada: { rotulo: "Pronto para retirada", quando: "Quando a expedição marca o pedido como pronto para retirar" },
  pedido_enviado: { rotulo: "Pedido enviado", quando: "Quando a expedição despacha o pedido (com o código de rastreio)" },
  carrinho_abandonado: { rotulo: "Carrinho abandonado", quando: "1 h depois da última mudança no carrinho; só cliente logado que aceitou ofertas por e-mail", recuperacao: true },
};

/** Só avisa o que aconteceu nas últimas 24 h: ligar um aviso (ou subir a versão) não manda e-mail de pedido antigo. */
export const JANELA_HORAS = 24;
export const PIX_LEMBRETE_MINUTOS = 10;
/** Não lembra de um Pix que vence antes de o cliente conseguir abrir o e-mail. */
export const PIX_MINIMO_RESTANTE_MINUTOS = 5;
/** TODO(confirmar): espera do lembrete de carrinho e intervalo entre lembretes com a ShopBike. */
export const CARRINHO_ESPERA_HORAS = 1;
export const CARRINHO_INTERVALO_DIAS = 7;
/** Falha no envio: tenta de novo até 3 vezes, com 5 min entre as tentativas. */
export const MAX_TENTATIVAS = 3;
export const RETENTAR_MINUTOS = 5;
/** Um pedido "recuperado" é pago em até 7 dias depois do lembrete. */
export const RECUPERADO_DIAS = 7;

/* ---------------------------------------------------------------- configuração (painel) */

export type ConfigNotificacoes = { email: Record<Evento, boolean> };

/** Lê a configuração gravada; o que faltar fica ligado. */
export function lerConfigNotificacoes(valor: unknown): ConfigNotificacoes {
  const bruto = (valor && typeof valor === "object" && "email" in valor ? (valor as { email: unknown }).email : null) as Record<string, unknown> | null;
  const email = Object.fromEntries(EVENTOS.map((e) => [e, typeof bruto?.[e] === "boolean" ? (bruto[e] as boolean) : true])) as Record<Evento, boolean>;
  return { email };
}

export const ehEvento = (v: unknown): v is Evento => typeof v === "string" && (EVENTOS as readonly string[]).includes(v);

/* ---------------------------------------------------------------- textos */

export type ItemAviso = { nome: string; variacao: string; qtd: number; totalCentavos?: number };

export type DadosPedidoAviso = {
  nome: string;
  numero: number;
  /** tela do pedido (/pedido/<token>) */
  link: string;
  lojaUrl: string;
  totalCentavos: number;
  /** pix | cartao | retirada */
  forma: string;
  retirada: boolean;
  freteNome: string;
  prazo: string;
  itens: ItemAviso[];
  /** lembrete do Pix */
  pix?: { valorCentavos: number; venceEm: Date; comCartao: boolean };
  /** pagar na retirada: até quando vale a reserva */
  reservaAte?: Date | null;
  envio?: { transportadora: string | null; codigo: string | null; nf: string | null };
};

export type DadosCarrinhoAviso = { nome: string; itens: ItemAviso[]; link: string };

export type EmailAviso = { assunto: string; titulo: string; paragrafos: string[]; botao?: { texto: string; url: string }; rodape: string };

const RODAPE = "ShopBike · Tubarão/SC";
const FUSO = "America/Sao_Paulo";

export const reaisTexto = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const primeiroNome = (nome: string) => (nome ?? "").trim().split(/\s+/)[0] || "cliente";
export const hora = (d: Date) => d.toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
export const diaEHora = (d: Date) => `${d.toLocaleDateString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit" })} às ${hora(d)}`;

export function linhaItem(i: ItemAviso) {
  const nome = i.variacao ? `${i.nome} (${i.variacao})` : i.nome;
  return `${i.qtd} × ${nome}${i.totalCentavos !== undefined ? ` · ${reaisTexto(i.totalCentavos)}` : ""}`;
}

/** Lista curta: até 5 linhas e "mais N itens". */
export function listaItens(itens: ItemAviso[], max = 5) {
  const linhas = itens.slice(0, max).map(linhaItem);
  if (itens.length > max) linhas.push(`e mais ${itens.length - max} ${itens.length - max === 1 ? "item" : "itens"}`);
  return linhas;
}

export function emailDoPedido(evento: Exclude<Evento, "carrinho_abandonado">, d: DadosPedidoAviso): EmailAviso {
  const ola = `Olá, ${primeiroNome(d.nome)}.`;
  const ver = { texto: "Acompanhar o pedido", url: d.link };
  switch (evento) {
    case "pagamento_aprovado":
      return {
        assunto: `Pedido #${d.numero} confirmado · ShopBike`,
        titulo: "Pagamento aprovado",
        paragrafos: [
          ola,
          `Recebemos o pagamento do pedido #${d.numero}. Agora ele vai para a separação.`,
          ...listaItens(d.itens),
          `Total: ${reaisTexto(d.totalCentavos)}`,
          d.retirada
            ? "Você vai retirar na loja: avisamos por e-mail quando estiver pronto. Leve um documento com foto do titular."
            : `Entrega: ${d.freteNome}${d.prazo ? ` (${d.prazo})` : ""}. Mandamos o código de rastreio quando o pedido sair.`,
        ],
        botao: ver,
        rodape: RODAPE,
      };
    case "pix_lembrete": {
      const p = d.pix!;
      return {
        assunto: `Seu Pix do pedido #${d.numero} ainda está em aberto`,
        titulo: "Falta só o Pix",
        paragrafos: [
          ola,
          `O pedido #${d.numero} está reservado, mas o Pix de ${reaisTexto(p.valorCentavos)} ainda não foi pago.`,
          `O código vale até as ${hora(p.venceEm)}. Depois disso o pedido é cancelado e os itens voltam para o estoque.`,
          ...(p.comCartao ? ["O cartão só é cobrado quando o Pix for pago."] : []),
        ],
        botao: { texto: "Pagar com Pix", url: d.link },
        rodape: `Se você já pagou, desconsidere este e-mail. ${RODAPE}`,
      };
    }
    case "pedido_expirado":
      return {
        assunto: `Pedido #${d.numero} cancelado: o pagamento não chegou`,
        titulo: "Seu pedido foi cancelado",
        paragrafos: [
          ola,
          d.forma === "retirada"
            ? `A reserva do pedido #${d.numero} acabou sem o pagamento na loja, então ele foi cancelado.`
            : `Não recebemos o pagamento do pedido #${d.numero} no prazo, então ele foi cancelado. Nenhum valor foi cobrado.`,
          "Se ainda quiser os produtos, é só fazer o pedido de novo.",
        ],
        botao: { texto: "Voltar à loja", url: d.lojaUrl },
        rodape: RODAPE,
      };
    case "reserva_retirada":
      return {
        assunto: `Pedido #${d.numero} reservado para retirada · ShopBike`,
        titulo: "Seu pedido está reservado",
        paragrafos: [
          ola,
          `Os itens do pedido #${d.numero} estão reservados para você.`,
          ...listaItens(d.itens),
          `Total: ${reaisTexto(d.totalCentavos)}`,
          `${d.reservaAte ? `Venha à loja até ${diaEHora(d.reservaAte)}` : "Venha à loja"}, pague na hora (Pix, cartão ou dinheiro) e leve um documento com foto.`,
        ],
        botao: { texto: "Ver o pedido", url: d.link },
        rodape: RODAPE,
      };
    case "pronto_retirada":
      return {
        assunto: `Pedido #${d.numero} pronto para retirar · ShopBike`,
        titulo: "Pode vir buscar",
        paragrafos: [ola, `O pedido #${d.numero} está pronto para retirada na loja.`, "Leve um documento com foto do titular do pedido."],
        botao: { texto: "Ver o pedido", url: d.link },
        rodape: RODAPE,
      };
    case "pedido_enviado": {
      const e = d.envio ?? { transportadora: null, codigo: null, nf: null };
      const quem = e.transportadora || d.freteNome;
      return {
        assunto: `Pedido #${d.numero} a caminho · ShopBike`,
        titulo: "Seu pedido saiu",
        paragrafos: [
          ola,
          `O pedido #${d.numero} foi despachado${quem ? ` por ${quem}` : ""}.`,
          ...(e.codigo ? [`Código de rastreio: ${e.codigo}`] : []),
          ...(d.prazo ? [`Prazo de entrega: ${d.prazo}.`] : []),
          ...(e.nf ? [`Nota fiscal: ${e.nf}`] : []),
          "Na página do pedido você vê o código e o link para rastrear.",
        ],
        botao: ver,
        rodape: RODAPE,
      };
    }
  }
}

export function emailDoCarrinho(d: DadosCarrinhoAviso): EmailAviso {
  return {
    assunto: "Seus itens ainda estão no carrinho · ShopBike",
    titulo: "Esqueceu alguma coisa?",
    paragrafos: [
      `Olá, ${primeiroNome(d.nome)}.`,
      "Você deixou estes itens no carrinho da ShopBike:",
      ...listaItens(d.itens),
      "O preço e o estoque são conferidos de novo quando você abre o carrinho.",
    ],
    botao: { texto: "Ver meu carrinho", url: d.link },
    rodape: `Você recebeu este e-mail porque aceitou receber ofertas da ShopBike. Para não receber mais, desmarque em Minha conta › Meus dados. ${RODAPE}`,
  };
}

/** Exemplo para a prévia no painel (dados fictícios). */
export function exemploDoEvento(evento: Evento, lojaUrl = "https://www.shopbike.com.br"): EmailAviso {
  const agora = new Date();
  const itens: ItemAviso[] = [
    { nome: "Pneu MTB 29 x 2.20", variacao: "Preto", qtd: 2, totalCentavos: 31_980 },
    { nome: "Câmara de ar 29", variacao: "", qtd: 2, totalCentavos: 5_980 },
  ];
  if (evento === "carrinho_abandonado") return emailDoCarrinho({ nome: "Ana Souza", itens: itens.map((i) => ({ nome: i.nome, variacao: i.variacao, qtd: i.qtd })), link: `${lojaUrl}/carrinho` });
  const retirada = ["reserva_retirada", "pronto_retirada"].includes(evento);
  return emailDoPedido(evento, {
    nome: "Ana Souza",
    numero: 100123,
    link: `${lojaUrl}/pedido/exemplo`,
    lojaUrl,
    totalCentavos: retirada ? 37_960 : 40_960,
    forma: evento === "reserva_retirada" ? "retirada" : "pix",
    retirada,
    freteNome: retirada ? "Retirar na loja" : "Correios PAC",
    prazo: retirada ? "" : "até 6 dias úteis",
    itens,
    pix: { valorCentavos: 40_960, venceEm: new Date(agora.getTime() + 20 * 60_000), comCartao: false },
    reservaAte: new Date(agora.getTime() + 48 * 3_600_000),
    envio: { transportadora: "Correios PAC", codigo: "AB123456789BR", nf: "12345" },
  });
}

/** Mensagem de erro do SMTP sem endereço de e-mail (vai para o banco e para a tela). */
export function limparErro(msg: string) {
  return msg.replace(/[^\s<>"'()]+@[^\s<>"'()]+/g, "[e-mail]").replace(/\s+/g, " ").trim().slice(0, 200) || "Falha no envio";
}
