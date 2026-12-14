/*
 * Cartão pela e.Rede (Passo 17): regras puras, com teste. Porta de `lib/rede.js` e `lib/checkout.js`
 * da SB Place, em TypeScript. O cliente HTTP fica em ./rede.ts; o fluxo do pedido em ./repositorio.ts.
 *
 * Nada aqui guarda nem escreve o cartão: o número, o CVV e a validade só passam em memória a caminho
 * da Rede (CLAUDE.md). Do cartão ficam os 6 primeiros + 4 últimos (rede de vínculos) e se o titular
 * confere com o comprador.
 */

import { PARCELA_MINIMA_CENTAVOS } from "@/modules/precos/parcelamento";

/* ================================================================ configuração */

export type AmbienteRede = "sandbox" | "producao";

const AMBIENTES: Record<AmbienteRede, { tokenUrls: string[]; apiUrl: string }> = {
  sandbox: {
    tokenUrls: ["https://rl7-sandbox-api.useredecloud.com.br/oauth2/token"],
    apiUrl: "https://sandbox-erede.useredecloud.com.br/v2/transactions",
  },
  producao: {
    // A documentação cita /redelabs/oauth2/token; alguns SDKs usam /erede/oauth2/token.
    // O cliente tenta as duas e guarda a que funcionar (como na SB Place).
    tokenUrls: ["https://api.userede.com.br/redelabs/oauth2/token", "https://api.userede.com.br/erede/oauth2/token"],
    apiUrl: "https://api.userede.com.br/erede/v2/transactions",
  },
};

export type ConfigRede = {
  ambiente: AmbienteRede;
  pv: string;
  token: string;
  tokenUrls: string[];
  apiUrl: string;
  /** nome na fatura; só vai se configurado (conta sem o recurso recusa a transação) */
  softDescriptor: string;
  tresDS: boolean;
};

type Env = Record<string, string | undefined>;

export function configRede(env: Env = process.env): ConfigRede {
  const ambiente: AmbienteRede = env.REDE_AMBIENTE === "producao" ? "producao" : "sandbox";
  return {
    ambiente,
    pv: (env.REDE_PV ?? "").trim(),
    token: (env.REDE_TOKEN ?? "").trim(),
    tokenUrls: env.REDE_TOKEN_URL ? [env.REDE_TOKEN_URL] : AMBIENTES[ambiente].tokenUrls,
    apiUrl: (env.REDE_API_URL || AMBIENTES[ambiente].apiUrl).replace(/\/+$/, ""),
    softDescriptor: (env.REDE_SOFT_DESCRIPTOR ?? "").replace(/[^A-Za-z0-9 ]/g, "").slice(0, 13),
    // 3DS 2 ligado por padrão (a conta precisa ter o recurso na Rede); REDE_3DS=nao desliga
    tresDS: !["nao", "false", "0"].includes((env.REDE_3DS ?? "").trim().toLowerCase()),
  };
}

/** Pagamento com cartão só aparece na loja com PV e token configurados. */
export const redeConfigurada = (c: ConfigRede) => Boolean(c.pv && c.token);

/* ================================================================ cartão */

export type CartaoEntrada = { numero: string; cvv: string; mes: string; ano: string; titular: string };
export type Cartao = { numero: string; cvv: string; mes: number; ano: number; titular: string };

const digitos = (s: string) => String(s ?? "").replace(/\D/g, "");

/** Dígito verificador (Luhn). */
export function luhn(numero: string): boolean {
  const d = digitos(numero);
  if (d.length < 13 || d.length > 19) return false;
  let soma = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    soma += n;
  }
  return soma % 10 === 0;
}

/** Nome impresso sem acento e em maiúsculas (como a Rede espera). */
export const normalizarTitular = (s: string) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, 40);

/** Confere o que o cliente digitou. `agora` decide se o cartão está vencido (mês/ano de São Paulo). */
export function validarCartao(e: CartaoEntrada, agora = new Date()): { ok: true; cartao: Cartao } | { ok: false; erro: string } {
  const numero = digitos(e.numero);
  const cvv = digitos(e.cvv);
  const mes = Number(digitos(e.mes));
  const anoTxt = digitos(e.ano);
  const ano = anoTxt.length === 2 ? 2000 + Number(anoTxt) : Number(anoTxt);
  const titular = normalizarTitular(e.titular);
  if (!luhn(numero)) return { ok: false, erro: "Número do cartão inválido." };
  if (cvv.length < 3 || cvv.length > 4) return { ok: false, erro: "Código de segurança (CVV) inválido." };
  if (!(mes >= 1 && mes <= 12) || !(anoTxt.length === 2 || anoTxt.length === 4)) return { ok: false, erro: "Validade do cartão inválida." };
  const [anoAgora, mesAgora] = agora
    .toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })
    .split("-")
    .map(Number);
  if (ano < anoAgora || (ano === anoAgora && mes < mesAgora)) return { ok: false, erro: "Cartão vencido." };
  if (ano > anoAgora + 20) return { ok: false, erro: "Validade do cartão inválida." };
  if (titular.length < 3) return { ok: false, erro: "Informe o nome impresso no cartão." };
  return { ok: true, cartao: { numero, cvv, mes, ano, titular } };
}

/** O que fica do cartão: 6 primeiros e 4 últimos. */
export const binEFinal = (numero: string) => ({ bin: digitos(numero).slice(0, 6), final: digitos(numero).slice(-4) });

const palavrasDoNome = (s: string) =>
  normalizarTitular(s)
    .split(" ")
    .filter((p) => p.length > 2 && !["DOS", "DAS", "DES"].includes(p));

/**
 * Titular confere com o comprador: o primeiro nome e o último sobrenome do cartão aparecem no nome do
 * pedido (o cartão abrevia o meio: "MARIA S OLIVEIRA" confere com "Maria da Silva Oliveira").
 * Cartão em nome de empresa ou de outra pessoa não confere; é só um sinal do antifraude, não recusa.
 */
export function titularConfere(titular: string, comprador: string): boolean {
  const t = palavrasDoNome(titular);
  const c = new Set(palavrasDoNome(comprador));
  if (!t.length || !c.size) return false;
  return c.has(t[0]) && c.has(t[t.length - 1]);
}

/* ================================================================ 3DS */

export type Aparelho3DS = { colorDepth?: unknown; screenHeight?: unknown; screenWidth?: unknown; timeZoneOffset?: unknown };

/** Dados do navegador que o 3DS 2 pede. Valor fora do esperado cai num padrão seguro. */
export function aparelho3DS(d: Aparelho3DS = {}) {
  const int = (v: unknown, padrao: number, min: number, max: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= min && n <= max ? n : padrao;
  };
  return {
    colorDepth: int(d.colorDepth, 24, 1, 64),
    deviceType3ds: "BROWSER",
    javaEnabled: false,
    language: "BR",
    screenHeight: int(d.screenHeight, 800, 100, 10_000),
    screenWidth: int(d.screenWidth, 1280, 100, 10_000),
    timeZoneOffset: int(d.timeZoneOffset, 3, -14, 14),
  };
}

/* ================================================================ respostas da Rede */

export type DadosTransacao = { tid: string; nsu: string; autorizacao: string; codigo: string; mensagem: string };

export type Autorizacao =
  | { resultado: "aprovado"; dados: DadosTransacao }
  | { resultado: "autenticar"; dados: DadosTransacao; url: string }
  | { resultado: "recusado"; dados: DadosTransacao; erroConfig?: string }
  | { resultado: "desconhecido"; dados: DadosTransacao };

type Corpo = Record<string, unknown> | null | undefined;
const txt = (v: unknown, max = 200) => (v == null ? "" : String(v).slice(0, max));

function dadosDe(b: Corpo): DadosTransacao {
  return { tid: txt(b?.tid, 40), nsu: txt(b?.nsu, 40), autorizacao: txt(b?.authorizationCode, 40), codigo: txt(b?.returnCode, 10), mensagem: txt(b?.returnMessage) };
}

/** Resposta do POST /transactions (autorização). */
export function lerAutorizacao(httpStatus: number, b: Corpo): Autorizacao {
  const dados = dadosDe(b);
  if (dados.codigo === "00") return { resultado: "aprovado", dados };
  // 220: o banco quer autenticar (3DS): o cliente vai para a página do banco
  if (dados.codigo === "220") {
    const url = txt((b?.threeDSecure as Corpo)?.url, 2000);
    return /^https:\/\//.test(url) || /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url) ? { resultado: "autenticar", dados, url } : { resultado: "desconhecido", dados };
  }
  // a Rede respondeu com um código: a cobrança não aconteceu
  if (dados.codigo) return { resultado: "recusado", dados };
  if (httpStatus === 401 || httpStatus === 403) return { resultado: "recusado", dados, erroConfig: `A Rede recusou o acesso (HTTP ${httpStatus}). Confira REDE_PV, REDE_TOKEN e REDE_AMBIENTE.` };
  // sem código (5xx, resposta fora do padrão): não dá para saber se cobrou
  return { resultado: "desconhecido", dados };
}

export type Consulta =
  | { achou: true; aprovado: boolean; pendente: boolean; status: string; dados: DadosTransacao; tresDS?: { codigo: string; mensagem: string } }
  | { achou: false };

/** Resposta do GET /transactions/{tid} ou ?reference=. */
export function lerConsulta(httpStatus: number, b: Corpo): Consulta | { erro: string } {
  if (httpStatus === 404) return { achou: false };
  if (httpStatus < 200 || httpStatus >= 300 || !b) return { erro: `A Rede respondeu HTTP ${httpStatus}.` };
  // a consulta devolve { authorization: {...}, threeDSecure: {...} } ou os campos na raiz
  const a = ((b.authorization as Corpo) ?? b) as Record<string, unknown>;
  const dados = { ...dadosDe(a), tid: txt(a.tid ?? b.tid, 40) };
  const status = txt(a.status ?? b.status, 30).toLowerCase();
  const t = ((b.threeDSecure as Corpo) ?? (a.threeDSecure as Corpo)) as Record<string, unknown> | undefined;
  return {
    achou: true,
    aprovado: dados.codigo === "00" && status !== "denied" && status !== "canceled",
    pendente: dados.codigo === "220" || status === "pending",
    status,
    dados,
    ...(t?.returnCode != null ? { tresDS: { codigo: txt(t.returnCode, 10), mensagem: txt(t.returnMessage) } } : {}),
  };
}

/** Resposta do PUT /transactions/{tid} (captura). TODO(confirmar): conferir no sandbox da ShopBike. */
export function lerCaptura(httpStatus: number, b: Corpo): { ok: boolean; codigo: string; mensagem: string } {
  const d = dadosDe(b);
  return { ok: httpStatus >= 200 && httpStatus < 300 && d.codigo === "00", codigo: d.codigo, mensagem: d.mensagem };
}

/**
 * Resposta do POST /transactions/{tid}/refunds (cancelamento). 359: cancelado; 360: pedido de
 * cancelamento aceito; 355: já estava cancelada. TODO(confirmar): conferir os códigos no sandbox.
 */
export function lerCancelamento(httpStatus: number, b: Corpo): { ok: boolean; codigo: string; mensagem: string } {
  const d = dadosDe(b);
  return { ok: httpStatus < 500 && ["359", "360", "355"].includes(d.codigo), codigo: d.codigo, mensagem: d.mensagem };
}

/* ================================================================ recusas e mensagens */

/** Recusa pelo número de parcelas: a Rede não publica a lista, então reconhecemos pela mensagem. */
const RECUSA_PARCELAS = /\binstall?ments?\b|parcel/i;
export function recusaPorParcelas(mensagem: string, parcelas: number) {
  return parcelas > 1 && RECUSA_PARCELAS.test(mensagem);
}

export function mensagemRecusaCliente(parcelas: number, porParcelas: boolean) {
  if (porParcelas) return `A operadora não aceitou o pagamento em ${parcelas}x. Nada foi cobrado. Tente em menos parcelas ou fale com a gente no WhatsApp.`;
  return "O pagamento não foi autorizado. Nada foi cobrado. Confira os dados do cartão ou tente outro cartão.";
}

/** Texto do histórico do pedido (equipe) com o motivo da Rede; nunca dado do cartão. */
export function textoRecusa(prefixo: string, d: Pick<DadosTransacao, "codigo" | "mensagem">, tresDS?: { codigo: string; mensagem: string }) {
  const codigos = [d.codigo && `código ${d.codigo}`, tresDS?.codigo && `3DS ${tresDS.codigo}`].filter(Boolean).join(", ");
  const por = d.mensagem || tresDS?.mensagem || "";
  return `${prefixo}${por ? `: ${por}` : ""}${codigos ? ` (${codigos})` : ""}`;
}

/* ================================================================ limites */

/** Tentativas de cartão por pedido: quem testa cartão em sequência para aqui (o pedido continua). */
export const MAX_TENTATIVAS_PEDIDO = 5;
/** Por IP, como na SB Place: 6 a cada 10 minutos é folgado para um cliente real. */
export const MAX_TENTATIVAS_IP = 6;
export const JANELA_IP_MS = 10 * 60_000;
/** Autenticação no banco sem resposta depois disso: abandonada (nada foi cobrado). */
export const AUTENTICACAO_MINUTOS = 20;
/** Captura ou cancelamento que falhou: espera 2, 4, 8, 16, 32 min… até 1 h entre as tentativas. */
export const esperaAcertoMin = (tentativas: number) => Math.min(60, 2 ** Math.max(1, tentativas));
/** Depois disso, um cancelamento que não sai vira "estorno pendente" para a equipe. */
export const MAX_ACERTOS_AUTOMATICOS = 6;

/** Janela deslizante por chave (IP), em memória. Devolve true quando passou do limite. */
export function limitador(max = MAX_TENTATIVAS_IP, janela = JANELA_IP_MS) {
  const vistos = new Map<string, number[]>();
  return (chave: string, agora = Date.now()) => {
    const recentes = (vistos.get(chave) ?? []).filter((t) => agora - t < janela);
    if (recentes.length >= max) {
      vistos.set(chave, recentes);
      return true;
    }
    recentes.push(agora);
    vistos.set(chave, recentes);
    if (vistos.size > 5000) for (const [k, l] of vistos) if (l.every((t) => agora - t >= janela)) vistos.delete(k);
    return false;
  };
}

export const ROTULO_STATUS_PAGAMENTO: Record<string, string> = {
  enviando: "Enviando",
  autenticando: "Autenticando no banco",
  autorizado: "Autorizado (não capturado)",
  capturado: "Capturado",
  cancelado: "Autorização cancelada",
  recusado: "Recusado",
  desconhecido: "Sem resposta da Rede",
  abandonado: "Autenticação abandonada",
  erro: "Erro de configuração",
};

/* ================================================================ 2 cartões (Passo 19) */

/** Liga a divisão em 2 cartões na página do pedido. Desligada por padrão: as páginas institucionais ainda dizem que não há. */
export const doisCartoesLigado = (env: Env = process.env) => env.REDE_DOIS_CARTOES === "sim";

/** Menor valor de cada parte. */
export const PARTE_MINIMA_CENTAVOS = 1_000;

export type Parte = { valorCentavos: number; parcelas: number };

/**
 * Divide o total do pedido em 2 cartões. Cada parte usa as parcelas do pedido, limitadas pela parcela
 * mínima no valor da parte (R$ 300 em 10x no pedido vira 6x numa parte de R$ 300; nunca menos de 1x).
 */
export function dividirEmDoisCartoes(totalCentavos: number, primeiraCentavos: number, parcelasPedido: number): { ok: true; partes: [Parte, Parte] } | { ok: false; erro: string } {
  const p1 = Math.round(primeiraCentavos);
  const p2 = totalCentavos - p1;
  if (!Number.isInteger(totalCentavos) || totalCentavos < 2 * PARTE_MINIMA_CENTAVOS) return { ok: false, erro: "Este pedido não pode ser dividido em 2 cartões." };
  if (!(p1 >= PARTE_MINIMA_CENTAVOS && p2 >= PARTE_MINIMA_CENTAVOS)) return { ok: false, erro: `Cada cartão precisa pagar pelo menos ${(PARTE_MINIMA_CENTAVOS / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}.` };
  const parcelas = (v: number) => Math.max(1, Math.min(parcelasPedido, Math.floor(v / PARCELA_MINIMA_CENTAVOS)));
  return { ok: true, partes: [{ valorCentavos: p1, parcelas: parcelas(p1) }, { valorCentavos: p2, parcelas: parcelas(p2) }] };
}

/* ================================================================ Pix + cartão (Passo 19) */

/** Liga "Pix + cartão" na página do pedido (com o Pix ligado). Desligado por padrão, como os 2 cartões. */
export const pixCartaoLigado = (env: Env = process.env) => env.REDE_PIX_CARTAO === "sim";

/**
 * Divide o pedido em cartão + Pix: o cliente diz quanto vai no cartão, o resto vai no Pix. Cada parte com
 * pelo menos R$ 10,00; o cartão usa as parcelas do pedido, limitadas pela parcela mínima no valor dele.
 * TODO(confirmar): a parte do Pix não ganha o desconto à vista (o total é o do pedido no cartão).
 */
export function dividirPixECartao(totalCentavos: number, cartaoCentavos: number, parcelasPedido: number): { ok: true; cartao: Parte; pixCentavos: number } | { ok: false; erro: string } {
  const c = Math.round(cartaoCentavos);
  const pix = totalCentavos - c;
  const minimo = (PARTE_MINIMA_CENTAVOS / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  if (!Number.isInteger(totalCentavos) || totalCentavos < 2 * PARTE_MINIMA_CENTAVOS) return { ok: false, erro: "Este pedido não pode ser dividido em Pix + cartão." };
  if (!(c >= PARTE_MINIMA_CENTAVOS && pix >= PARTE_MINIMA_CENTAVOS)) return { ok: false, erro: `O cartão e o Pix precisam ter pelo menos ${minimo} cada.` };
  return { ok: true, cartao: { valorCentavos: c, parcelas: Math.max(1, Math.min(parcelasPedido, Math.floor(c / PARCELA_MINIMA_CENTAVOS))) }, pixCentavos: pix };
}

/**
 * Pix + 2 cartões: o cliente diz quanto vai em cada cartão; o resto vai no Pix. As três partes com pelo
 * menos R$ 10,00; cada cartão com as parcelas que cabem no valor dele (como nos 2 cartões).
 */
export function dividirPixEDoisCartoes(totalCentavos: number, primeiraCentavos: number, segundaCentavos: number, parcelasPedido: number): { ok: true; partes: [Parte, Parte]; pixCentavos: number } | { ok: false; erro: string } {
  const c1 = Math.round(primeiraCentavos);
  const c2 = Math.round(segundaCentavos);
  const pix = totalCentavos - c1 - c2;
  const minimo = (PARTE_MINIMA_CENTAVOS / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  if (!Number.isInteger(totalCentavos) || totalCentavos < 3 * PARTE_MINIMA_CENTAVOS) return { ok: false, erro: "Este pedido não pode ser dividido em Pix + 2 cartões." };
  if (!(c1 >= PARTE_MINIMA_CENTAVOS && c2 >= PARTE_MINIMA_CENTAVOS && pix >= PARTE_MINIMA_CENTAVOS)) return { ok: false, erro: `Cada cartão e o Pix precisam ter pelo menos ${minimo}.` };
  const parcelas = (v: number) => Math.max(1, Math.min(parcelasPedido, Math.floor(v / PARCELA_MINIMA_CENTAVOS)));
  return { ok: true, partes: [{ valorCentavos: c1, parcelas: parcelas(c1) }, { valorCentavos: c2, parcelas: parcelas(c2) }], pixCentavos: pix };
}

/** Status que encerram uma parte sem cobrança: o grupo inteiro é desfeito. */
export const STATUS_FALHOS = ["recusado", "abandonado", "erro", "cancelado"] as const;

/**
 * Situação de uma cobrança (1 ou 2 cartões) pelo status das partes: falhou se alguma parte falhou
 * (as autorizadas são canceladas), completa se todas estão autorizadas ou capturadas, senão aguardando.
 */
export function situacaoDoGrupo(status: string[]): "falhou" | "completa" | "aguardando" {
  if (status.some((s) => (STATUS_FALHOS as readonly string[]).includes(s))) return "falhou";
  if (status.length && status.every((s) => s === "autorizado" || s === "capturado")) return "completa";
  return "aguardando";
}

/** Para o antifraude: com 2 cartões, o titular confere só se confere nos dois, e o 3DS vale só se os dois passaram. */
export function cartaoDaCobranca(partes: { bin: string; final: string; titularConfere: boolean; tresDS: boolean }[]) {
  if (!partes.length) return null;
  return { chaves: partes.map((p) => `${p.bin}|${p.final}`), titularConfere: partes.every((p) => p.titularConfere), tresDS: partes.every((p) => p.tresDS) };
}
