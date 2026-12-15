/*
 * Alertas internos para a equipe (Passo 24): regras puras, sem banco.
 * Sem dado pessoal do cliente: número do pedido, valor, forma de pagamento e produto.
 */
import { ROTULO_FORMA, type FormaPagamento } from "@/modules/pedidos/regras";
import type { Permissao } from "@/modules/auth/permissoes";

export const TIPOS_ALERTA = ["pedido_novo", "pedido_analise", "integracao_parada", "estoque_baixo"] as const;
export type TipoAlerta = (typeof TIPOS_ALERTA)[number];
export const ehTipoAlerta = (v: unknown): v is TipoAlerta => typeof v === "string" && (TIPOS_ALERTA as readonly string[]).includes(v);

export type IconeAlerta = "doc" | "shield" | "sync" | "box";

export const INFO_ALERTA: Record<TipoAlerta, { rotulo: string; quando: string; permissao: Permissao; icone: IconeAlerta }> = {
  pedido_novo: {
    rotulo: "Novo pedido pago",
    quando: "Quando o pagamento de um pedido da loja ou de link é aprovado (não conta o pago no balcão).",
    permissao: "pedidos.ver",
    icone: "doc",
  },
  pedido_analise: {
    rotulo: "Pedido em análise",
    quando: "Quando o antifraude segura um pedido para a equipe revisar.",
    permissao: "antifraude.fila",
    icone: "shield",
  },
  integracao_parada: {
    rotulo: "Integração parada",
    quando: "Quando a leitura de produtos da Bruning fica 3 intervalos sem funcionar, ou um pedido não consegue ir para a Bruning.",
    permissao: "usuarios",
    icone: "sync",
  },
  estoque_baixo: {
    rotulo: "Estoque baixo",
    quando: "Quando uma venda deixa a variação com poucas unidades à venda.",
    permissao: "catalogo",
    icone: "box",
  },
};

/* ---------------------------------------------------------------- configuração */

/** TODO(confirmar): quais alertas vão por e-mail no começo e o limite do estoque baixo. */
export const ESTOQUE_LIMITE_PADRAO = 2;
export const EMAIL_PADRAO: Record<TipoAlerta, boolean> = {
  pedido_novo: false,
  pedido_analise: true,
  integracao_parada: true,
  estoque_baixo: false,
};
export const ESTOQUE_LIMITE_MAX = 50;

export type ConfigAlertas = {
  email: Record<TipoAlerta, boolean>;
  estoqueLimite: number;
};

export function lerConfigAlertas(valor: unknown): ConfigAlertas {
  const v = (valor && typeof valor === "object" ? valor : {}) as {
    email?: Record<string, unknown>;
    estoqueLimite?: unknown;
  };
  const email = Object.fromEntries(TIPOS_ALERTA.map((t) => [t, typeof v.email?.[t] === "boolean" ? (v.email[t] as boolean) : EMAIL_PADRAO[t]])) as Record<TipoAlerta, boolean>;
  const n = Number(v.estoqueLimite);
  const estoqueLimite = Number.isInteger(n) && n >= 0 && n <= ESTOQUE_LIMITE_MAX ? n : ESTOQUE_LIMITE_PADRAO;
  return { email, estoqueLimite };
}

/* ---------------------------------------------------------------- regras de disparo */

export const JANELA_ALERTA_HORAS = 24;
export const MAX_TENTATIVAS_ALERTA = 3;
export const RETENTAR_ALERTA_MINUTOS = 5;
/** a integração está parada depois de 3 intervalos sem leitura boa (o mesmo da tela Integrações) */
export const INTERVALOS_PARADA = 3;

export function integracaoParada(ultimaOk: Date | null, intervaloMin: number, agora: Date) {
  if (!ultimaOk) return true;
  return agora.getTime() - ultimaOk.getTime() > intervaloMin * INTERVALOS_PARADA * 60_000;
}

/* ---------------------------------------------------------------- textos */

const reais = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const dataHora = (d: Date) =>
  d
    .toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
    .replace(",", " às");

export type TextoAlerta = { titulo: string; texto: string; link: string };

export function alertaPedidoNovo(p: { numero: number; totalCentavos: number; forma: string; parcelas: number; itens: number; retirada: boolean; canal: string }): TextoAlerta {
  const forma = ROTULO_FORMA[p.forma as FormaPagamento] ?? p.forma;
  const pagamento = p.forma === "cartao" && p.parcelas > 1 ? `${forma} em ${p.parcelas}x` : forma;
  return {
    titulo: `Novo pedido #${p.numero}`,
    texto: [
      reais(p.totalCentavos),
      pagamento,
      plural(p.itens, "item", "itens"),
      p.retirada ? "retirada na loja" : "entrega",
      ...(p.canal === "link" ? ["link de pagamento"] : p.canal === "ia" ? ["venda pela IA"] : []),
    ].join(" · "),
    link: `/admin/pedidos?pedido=${p.numero}`,
  };
}

export function alertaPedidoAnalise(p: { numero: number; totalCentavos: number; nota: number | null }): TextoAlerta {
  return {
    titulo: `Pedido #${p.numero} em análise`,
    texto: `${reais(p.totalCentavos)}${p.nota !== null ? ` · nota de risco ${p.nota}` : ""} · revise na fila do antifraude`,
    link: `/admin/antifraude?pedido=${p.numero}`,
  };
}

export function alertaBruningParada(ultimaOk: Date | null): TextoAlerta {
  return {
    titulo: "Bruning: leitura de produtos parada",
    texto: ultimaOk
      ? `A última leitura boa foi em ${dataHora(ultimaOk)}. Preço e estoque da loja podem estar desatualizados.`
      : "A leitura de produtos ainda não funcionou nenhuma vez. Preço e estoque da loja podem estar desatualizados.",
    link: "/admin/integracoes",
  };
}

export function alertaVendaErp(p: { numero: number }): TextoAlerta {
  return {
    titulo: `Pedido #${p.numero} não foi para a Bruning`,
    texto: "O envio da venda falhou nas tentativas automáticas. Confira o erro e reenvie em Integrações.",
    link: "/admin/integracoes",
  };
}

export function alertaEstoqueBaixo(p: { produto: string; variacao: string; restam: number; produtoId: string }): TextoAlerta {
  return {
    titulo: `Estoque baixo: ${p.produto}`,
    texto: `${p.variacao ? `${p.variacao}: ` : ""}${p.restam === 0 ? "esgotou" : `${plural(p.restam, "unidade", "unidades")} à venda`} depois da última venda`,
    link: `/admin/catalogo/${p.produtoId}`,
  };
}

/** "agora", "há 5 min", "há 3 h", "ontem às 14:20", "12/12 às 09:10" (fuso de São Paulo). */
export function quandoAlerta(d: Date, agora: Date) {
  const min = Math.floor((agora.getTime() - d.getTime()) / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  if (min < 6 * 60) return `há ${Math.floor(min / 60)} h`;
  const dia = (x: Date) => x.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const hora = d.toLocaleTimeString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  });
  if (dia(d) === dia(agora)) return `hoje às ${hora}`;
  if (dia(d) === dia(new Date(agora.getTime() - 86_400_000))) return `ontem às ${hora}`;
  return dataHora(d);
}

/** E-mail para a equipe: título, texto e o botão para a tela do painel. */
export function emailDoAlerta(a: { tipo: TipoAlerta; titulo: string; texto: string; link: string | null }, urlPainel: string) {
  return {
    assunto: `${a.titulo} · Painel ShopBike`,
    titulo: a.titulo,
    paragrafos: [a.texto],
    botao: a.link ? { texto: "Abrir no painel", url: `${urlPainel}${a.link}` } : undefined,
    rodape: `Alerta "${INFO_ALERTA[a.tipo].rotulo}". Para não receber por e-mail, desligue em Minha conta no painel.`,
  };
}

/** Erro de envio sem endereço de e-mail e curto. */
export const limparErroAlerta = (m: string) => m.replace(/[^\s@<>"']+@[^\s@<>"']+/g, "[e-mail]").slice(0, 200);
