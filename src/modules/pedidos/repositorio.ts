/*
 * Carrinho e pedido no banco (Passo 16).
 *
 * Carrinho: no servidor, identificado por um cookie httpOnly; não segura estoque.
 * Pedido: nasce numa transação que trava as variações, confere o disponível (estoque − reservado),
 * reserva, cria o cliente por trás (compra sem cadastro) e esvazia o carrinho. Cancelar ou expirar
 * devolve a reserva; confirmar o pagamento baixa o estoque (CLAUDE.md: estoque nunca negativo,
 * tudo em transação). Preço, cupom, frete e total são sempre recalculados aqui.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, lt, or, sql, type SQL } from "drizzle-orm";
import { banco, schema } from "@/db";
import type { ContatoPedido, EnderecoPedido } from "@/db/schema";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import type { Faixa } from "@/modules/antifraude";
import { acoesPermitidas, conferirMotivo, liberadoNoPagamento, minutosDeEspera, ROTULO_ACAO_FEITA, type AcaoRisco } from "@/modules/antifraude/decisao";
import { analisar, bloquearDadosDoPedido, carregarRegras, criarPedidoDocumento, documentoAbertoDoPedido, encerrarDocumentos, entradaDoPedido, gravarAnalise, pedidosComDado, registrarVinculos } from "@/modules/antifraude/repositorio";
import { variacoesParaPedido, type VariacaoParaPedido } from "@/modules/loja/repositorio";
import { obterConfig } from "@/modules/precos/repositorio";
import { parcelasPermitidas, valorParcela } from "@/modules/precos/parcelamento";
import { cupomPorCodigo, cuponsAutomaticos, historicoDoDocumento, paraRegra, usosDosCupons, type CupomBanco } from "./cupons";
import { formasAtivas, regrasGratisAtivas } from "./frete";
import { codigoVale, saldoDoVale } from "@/modules/trocas";
import { enviarEmail, moldeEmail, smtpConfigurado } from "@/modules/email";
import { linkRastreio } from "@/modules/expedicao";
import {
  avaliarCupom,
  cepNumero,
  cepValido,
  expiraEm,
  MOTIVO_EXPIRADO,
  formaAceita,
  nadaAPagar,
  formatarCep,
  MAX_LINHAS_CARRINHO,
  MAX_PEDIDOS_POR_IP_HORA,
  MAX_PENDENTES_POR_DOCUMENTO,
  MAX_QTD_ITEM,
  normalizarCodigo,
  opcoesDeFrete,
  podeCancelar,
  simulacaoDoStatus,
  ROTULO_STATUS,
  soDigitos,
  STATUS_COM_RESERVA,
  tipoDocumento,
  totaisDoPedido,
  type FormaPagamento,
  type ItemCalculo,
  type OpcaoFrete,
  type StatusPedido,
  type Totais,
} from "./regras";

const { carrinho, carrinhoItem, pedido, pedidoItem, pedidoHistorico, cliente, variacao, cupom, analiseRisco, decisaoRisco, pagamento } = schema;

/**
 * Captura ou cancela na Rede a autorização do cartão conforme o status novo do pedido (Passo 17).
 * Import tardio: o módulo de pagamentos usa este. Falha aqui não desfaz a decisão: a rotina tenta de novo.
 */
async function acertarCartaoDepois(id: string) {
  try {
    const { acertarCartao } = await import("@/modules/pagamentos/repositorio");
    await acertarCartao(id);
  } catch (e) {
    console.log(JSON.stringify({ nivel: "erro", evento: "rede.acerto_falhou", motivo: e instanceof Error ? e.message : String(e) }));
  }
}

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}
type Banco = ReturnType<typeof db>;
type Tx = Parameters<Parameters<Banco["transaction"]>[0]>[0];
type Executor = Banco | Tx;
type Quem = Pick<UsuarioSessao, "id" | "nome">;
const ehUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);

/* ================================================================ carrinho */

export async function criarCarrinho() {
  const [c] = await db().insert(carrinho).values({}).returning({ id: carrinho.id });
  return c.id;
}

export async function carrinhoExiste(id: string | null | undefined) {
  if (!ehUuid(id)) return false;
  const [c] = await db().select({ id: carrinho.id }).from(carrinho).where(eq(carrinho.id, id)).limit(1);
  return !!c;
}

/** Cliente logado mexeu no carrinho: guarda o vínculo para o lembrete de carrinho (Passo 24). */
export async function vincularCarrinho(carrinhoId: string, clienteId: string) {
  if (!ehUuid(carrinhoId)) return;
  await db().update(carrinho).set({ clienteId }).where(eq(carrinho.id, carrinhoId));
}

/** Link do e-mail de carrinho: só abre carrinho que existe e é de um cliente (não serve para adivinhar carrinho de visitante). */
export async function carrinhoParaVoltar(id: string) {
  if (!ehUuid(id)) return false;
  const [c] = await db().select({ id: carrinho.id }).from(carrinho).where(and(eq(carrinho.id, id), isNotNull(carrinho.clienteId))).limit(1);
  return !!c;
}

const tocar = (ex: Executor, id: string) => ex.update(carrinho).set({ atualizadoEm: new Date() }).where(eq(carrinho.id, id));

async function linhasDoCarrinho(id: string, ex: Executor = db()) {
  return ex.select({ variacaoId: carrinhoItem.variacaoId, qtd: carrinhoItem.qtd }).from(carrinhoItem).where(eq(carrinhoItem.carrinhoId, id)).orderBy(asc(carrinhoItem.adicionadoEm));
}

type Mudanca = { ok: true; aviso: string | null } | { ok: false; erro: string };
const unidades = (n: number) => (n === 1 ? "1 unidade" : `${n} unidades`);

/** Soma ao que já está no carrinho, sem passar do disponível. */
export async function adicionarItem(carrinhoId: string, variacaoId: string, qtd: number): Promise<Mudanca> {
  const [v] = await variacoesParaPedido([variacaoId]);
  if (!v) return { ok: false, erro: "Este produto não está mais à venda." };
  if (v.sobConsulta) return { ok: false, erro: "Este produto é sob consulta: fale com a gente no WhatsApp." };
  if (v.disponivel <= 0) return { ok: false, erro: "Esgotou." };
  const linhas = await linhasDoCarrinho(carrinhoId);
  const atual = linhas.find((l) => l.variacaoId === variacaoId)?.qtd ?? 0;
  if (!atual && linhas.length >= MAX_LINHAS_CARRINHO) return { ok: false, erro: `O carrinho aceita até ${MAX_LINHAS_CARRINHO} produtos diferentes.` };
  const limite = Math.min(v.disponivel, MAX_QTD_ITEM);
  const nova = Math.min(atual + Math.max(1, Math.floor(qtd)), limite);
  if (nova <= atual) return { ok: false, erro: `Você já tem ${unidades(atual)} no carrinho, o máximo para este item.` };
  await db()
    .insert(carrinhoItem)
    .values({ carrinhoId, variacaoId, qtd: nova })
    .onConflictDoUpdate({ target: [carrinhoItem.carrinhoId, carrinhoItem.variacaoId], set: { qtd: nova } });
  await tocar(db(), carrinhoId);
  return { ok: true, aviso: nova < atual + qtd ? `Só temos ${unidades(limite)}; ajustamos a quantidade.` : null };
}

export async function alterarItem(carrinhoId: string, variacaoId: string, qtd: number): Promise<Mudanca> {
  if (qtd <= 0) return removerItem(carrinhoId, variacaoId);
  const [v] = await variacoesParaPedido([variacaoId]);
  const limite = Math.min(v?.disponivel ?? 0, MAX_QTD_ITEM);
  const nova = Math.max(1, Math.min(Math.floor(qtd), Math.max(1, limite)));
  await db()
    .update(carrinhoItem)
    .set({ qtd: nova })
    .where(and(eq(carrinhoItem.carrinhoId, carrinhoId), eq(carrinhoItem.variacaoId, variacaoId)));
  await tocar(db(), carrinhoId);
  return { ok: true, aviso: nova < qtd ? `Só temos ${unidades(limite)}.` : null };
}

export async function removerItem(carrinhoId: string, variacaoId: string): Promise<Mudanca> {
  await db()
    .delete(carrinhoItem)
    .where(and(eq(carrinhoItem.carrinhoId, carrinhoId), eq(carrinhoItem.variacaoId, variacaoId)));
  await tocar(db(), carrinhoId);
  return { ok: true, aviso: null };
}

/** Guarda o cupom digitado; a validade é conferida a cada cálculo (e de novo ao finalizar). */
export async function definirCupom(carrinhoId: string, codigo: string | null): Promise<Mudanca> {
  const c = codigo ? normalizarCodigo(codigo) : null;
  if (c && !(await cupomPorCodigo(c))) return { ok: false, erro: "Cupom não encontrado." };
  await db().update(carrinho).set({ cupomCodigo: c, atualizadoEm: new Date() }).where(eq(carrinho.id, carrinhoId));
  return { ok: true, aviso: null };
}

export async function definirCep(carrinhoId: string, cep: string | null): Promise<Mudanca> {
  if (cep && !cepValido(cep)) return { ok: false, erro: "CEP inválido." };
  await db()
    .update(carrinho)
    .set({ cep: cep ? soDigitos(cep) : null, atualizadoEm: new Date() })
    .where(eq(carrinho.id, carrinhoId));
  return { ok: true, aviso: null };
}

/* ================================================================ cálculo (carrinho e pedido usam o mesmo) */

export type ItemVisao = {
  variacaoId: string;
  sku: string;
  slug: string;
  nome: string;
  variacaoTexto: string;
  imagem: string | null;
  precoCentavos: number;
  precoDeCentavos: number | null;
  qtd: number;
  disponivel: number;
  totalCentavos: number;
  aviso: string | null;
};

export type Escolha = { freteFormaId?: string | null; forma?: FormaPagamento; parcelas?: number };

export type VisaoCarrinho = {
  itens: ItemVisao[];
  /** itens que saíram da loja desde que entraram no carrinho (já foram tirados) */
  removidos: number;
  quantidade: number;
  subtotalCentavos: number;
  /** `automatico`: a loja aplicou sozinha (o cliente pode digitar outro código) */
  cupom: { codigo: string; ok: boolean; mensagem: string | null; descontoCentavos: number; freteGratis: boolean; automatico: boolean } | null;
  cep: string | null;
  frete: OpcaoFrete[] | null;
  freteEscolhido: OpcaoFrete | null;
  freteGratis: { faltaCentavos: number; alvoCentavos: number } | { atingido: true } | null;
  forma: FormaPagamento;
  parcelas: number;
  totais: Totais;
  /** total de cada jeito de pagar, para mostrar nas opções */
  porForma: { pix: number; cartao: number; retirada: number };
  /** "Pagar na retirada" só aparece com a entrega "retirada na loja" */
  aceitaRetirada: boolean;
  opcoesParcelas: { parcelas: number; valorCentavos: number; totalCentavos: number }[];
  descontoPix: number;
  bloqueio: string | null;
};

type Linha = { variacaoId: string; qtd: number };

async function calcular(p: { linhas: Linha[]; cupomRow: CupomBanco | null; cep: string | null; escolha: Escolha; documento: string | null; ex?: Executor }) {
  const ex = p.ex ?? db();
  const [vs, cfg] = await Promise.all([variacoesParaPedido(p.linhas.map((l) => l.variacaoId)), obterConfig()]);
  const porId = new Map(vs.map((v) => [v.variacaoId, v]));
  const presentes = p.linhas.filter((l) => porId.has(l.variacaoId));
  const itens = presentes.map((l) => ({ l, v: porId.get(l.variacaoId)! }));
  const calc: ItemCalculo[] = itens.map(({ l, v }) => ({
    produtoId: v.produtoId,
    marcaId: v.marcaId,
    categorias: v.categorias,
    ehBike: v.ehBike,
    precoCentavos: v.precoCentavos,
    qtd: l.qtd,
    pesoGramas: v.pesoGramas,
    manuseioDias: v.manuseioDias,
  }));
  const subtotal = calc.reduce((s, i) => s + i.precoCentavos * i.qtd, 0);
  const agora = new Date();

  // cupom
  let cupomVisao: VisaoCarrinho["cupom"] = null;
  let descontoCupom = 0;
  let descontoPorItem = itens.map(() => 0);
  let freteGratisCupom = false;
  let acumulaPix = true;
  let cupomValido = false;
  let cupomEfetivo: CupomBanco | null = null;
  if (p.cupomRow && itens.length) {
    const usos = (await usosDosCupons([p.cupomRow.id], ex)).get(p.cupomRow.id) ?? 0;
    const doc = p.documento ? await historicoDoDocumento(p.documento, p.cupomRow.id, ex) : null;
    const r = avaliarCupom(paraRegra(p.cupomRow, usos, doc), calc, agora);
    if (r.ok) {
      cupomValido = true;
      descontoCupom = r.desconto;
      descontoPorItem = r.descontoPorItem;
      freteGratisCupom = r.freteGratis;
      acumulaPix = r.acumulaPix;
      cupomEfetivo = p.cupomRow;
    }
    cupomVisao = { codigo: p.cupomRow.codigo, ok: r.ok, mensagem: r.ok ? r.aviso : r.erro, descontoCentavos: r.ok ? r.desconto : 0, freteGratis: r.ok && r.freteGratis, automatico: false };
  } else if (itens.length) {
    // sem código digitado: o automático que vale e dá mais desconto (empate: o de frete grátis)
    const autos = await cuponsAutomaticos(ex);
    if (autos.length) {
      const usos = await usosDosCupons(
        autos.map((a) => a.id),
        ex,
      );
      let melhor: { a: CupomBanco; r: Extract<ReturnType<typeof avaliarCupom>, { ok: true }> } | null = null;
      for (const a of autos) {
        const doc = p.documento ? await historicoDoDocumento(p.documento, a.id, ex) : null;
        const r = avaliarCupom(paraRegra(a, usos.get(a.id) ?? 0, doc), calc, agora);
        if (r.ok && (!melhor || r.desconto > melhor.r.desconto || (r.desconto === melhor.r.desconto && r.freteGratis && !melhor.r.freteGratis))) melhor = { a, r };
      }
      if (melhor) {
        cupomValido = true;
        cupomEfetivo = melhor.a;
        descontoCupom = melhor.r.desconto;
        descontoPorItem = melhor.r.descontoPorItem;
        freteGratisCupom = melhor.r.freteGratis;
        acumulaPix = melhor.r.acumulaPix;
        cupomVisao = { codigo: melhor.a.codigo, ok: true, mensagem: melhor.r.aviso, descontoCentavos: melhor.r.desconto, freteGratis: melhor.r.freteGratis, automatico: true };
      }
    }
  }
  const aposCupom = subtotal - descontoCupom;

  // frete
  const [formas, gratis] = await Promise.all([formasAtivas(), regrasGratisAtivas()]);
  const cepOk = p.cep && cepValido(p.cep) ? cepNumero(p.cep) : null;
  const frete = cepOk !== null && itens.length ? opcoesDeFrete({ formas, gratis, cep: cepOk, itens: calc, subtotalCentavos: aposCupom, cupomFreteGratis: freteGratisCupom }) : null;
  const freteEscolhido = frete?.find((o) => o.formaId === p.escolha.freteFormaId) ?? null;
  const temBike = calc.some((i) => i.ehBike);
  const candidatas = gratis.filter((g) => (!g.somenteBicicletas || temBike) && (g.cepInicio === null || (cepOk !== null && cepOk >= g.cepInicio && cepOk <= g.cepFim!)));
  const freteGratis: VisaoCarrinho["freteGratis"] = !candidatas.length
    ? null
    : candidatas.some((g) => aposCupom >= g.minimoCentavos)
      ? { atingido: true }
      : (() => {
          const alvo = Math.min(...candidatas.map((g) => g.minimoCentavos));
          return { faltaCentavos: alvo - aposCupom, alvoCentavos: alvo };
        })();

  // pagamento
  const maxParcelas = Math.min(cfg.limiteParcelas, ...itens.map(({ v }) => v.parcelas.maxParcelas));
  const parcelaMinima = Math.max(cfg.parcelaMinimaCentavos, ...itens.map(({ v }) => v.parcelas.parcelaMinimaCentavos));
  const valorFrete = freteEscolhido?.valorCentavos ?? 0;
  const base = { subtotal, descontoCupom, cupomAcumulaPix: acumulaPix, descontoPix: cfg.descontoPix, descontoCartao1x: cfg.descontoCartao1x, frete: valorFrete };
  const parcelado = totaisDoPedido({ ...base, forma: "cartao", parcelas: 2 }).total;
  const n = parcelasPermitidas(parcelado, maxParcelas, { limiteLoja: maxParcelas, parcelaMinimaCentavos: parcelaMinima });
  const opcoesParcelas = Array.from({ length: n }, (_, i) => {
    const total = i === 0 ? totaisDoPedido({ ...base, forma: "cartao", parcelas: 1 }).total : parcelado;
    return { parcelas: i + 1, valorCentavos: valorParcela(total, i + 1), totalCentavos: total };
  });
  const pedida: FormaPagamento = p.escolha.forma ?? "pix";
  const forma: FormaPagamento = formaAceita(pedida, freteEscolhido?.tipo) ? pedida : "pix";
  const parcelas = forma !== "cartao" ? 1 : Math.min(Math.max(1, Math.floor(p.escolha.parcelas ?? 1)), n);
  const totais = totaisDoPedido({ ...base, forma, parcelas });
  if (!totais.cupomAplicado) descontoPorItem = itens.map(() => 0);

  const itensVisao: ItemVisao[] = itens.map(({ l, v }) => ({
    variacaoId: v.variacaoId,
    sku: v.sku,
    slug: v.slug,
    nome: v.nome,
    variacaoTexto: v.variacaoTexto,
    imagem: v.imagem,
    precoCentavos: v.precoCentavos,
    precoDeCentavos: v.precoDeCentavos,
    qtd: l.qtd,
    disponivel: v.disponivel,
    totalCentavos: v.precoCentavos * l.qtd,
    aviso: v.sobConsulta ? "Sob consulta: fale com a gente no WhatsApp." : v.disponivel <= 0 ? "Esgotou." : l.qtd > v.disponivel ? `Só temos ${unidades(v.disponivel)}.` : null,
  }));
  const bloqueio = !itens.length
    ? "Seu carrinho está vazio."
    : itensVisao.some((i) => i.aviso)
      ? "Ajuste os itens marcados no carrinho."
      : p.cupomRow && !cupomValido
        ? "O cupom não vale para este pedido: remova para continuar."
        : null;

  const visao: VisaoCarrinho = {
    itens: itensVisao,
    removidos: p.linhas.length - presentes.length,
    quantidade: itensVisao.reduce((s, i) => s + i.qtd, 0),
    subtotalCentavos: subtotal,
    cupom: cupomVisao,
    cep: cepOk !== null ? formatarCep(cepOk) : null,
    frete,
    freteEscolhido,
    freteGratis,
    forma,
    parcelas,
    totais,
    porForma: { pix: totaisDoPedido({ ...base, forma: "pix", parcelas: 1 }).total, cartao: parcelado, retirada: totaisDoPedido({ ...base, forma: "retirada", parcelas: 1 }).total },
    aceitaRetirada: freteEscolhido?.tipo === "retirada",
    opcoesParcelas,
    descontoPix: cfg.descontoPix,
    bloqueio,
  };
  return { visao, itens: itens.map(({ l, v }, k) => ({ l, v, desconto: descontoPorItem[k] })), cupomValido, cupomEfetivo };
}

const VAZIO: Omit<VisaoCarrinho, "totais" | "porForma" | "opcoesParcelas" | "descontoPix"> = {
  itens: [],
  removidos: 0,
  quantidade: 0,
  subtotalCentavos: 0,
  cupom: null,
  cep: null,
  frete: null,
  freteEscolhido: null,
  freteGratis: null,
  forma: "pix",
  parcelas: 1,
  aceitaRetirada: false,
  bloqueio: "Seu carrinho está vazio.",
};

/** Tudo que a tela do carrinho e do checkout mostram, já calculado. */
export async function visaoDoCarrinho(carrinhoId: string | null, escolha: Escolha = {}, cepInformado?: string | null): Promise<VisaoCarrinho> {
  const [car] = ehUuid(carrinhoId) ? await db().select().from(carrinho).where(eq(carrinho.id, carrinhoId)).limit(1) : [];
  if (!car) {
    const cfg = await obterConfig();
    return { ...VAZIO, totais: totaisDoPedido({ subtotal: 0, descontoCupom: 0, cupomAcumulaPix: true, forma: "pix", parcelas: 1, descontoPix: cfg.descontoPix, descontoCartao1x: cfg.descontoCartao1x, frete: 0 }), porForma: { pix: 0, cartao: 0, retirada: 0 }, opcoesParcelas: [], descontoPix: cfg.descontoPix };
  }
  const linhas = await linhasDoCarrinho(car.id);
  const cupomRow = car.cupomCodigo ? await cupomPorCodigo(car.cupomCodigo) : null;
  const { visao } = await calcular({ linhas, cupomRow, cep: cepInformado ?? car.cep, escolha, documento: null });
  // quem saiu da loja sai do carrinho (a tela avisa uma vez)
  if (visao.removidos) {
    const ficam = new Set(visao.itens.map((i) => i.variacaoId));
    const sair = linhas.filter((l) => !ficam.has(l.variacaoId)).map((l) => l.variacaoId);
    await db()
      .delete(carrinhoItem)
      .where(and(eq(carrinhoItem.carrinhoId, car.id), inArray(carrinhoItem.variacaoId, sair)));
  }
  return visao;
}

/** Frete na página do produto (sem carrinho): as mesmas regras, para 1 item. */
export async function simularFrete(variacaoId: string, qtd: number, cep: string) {
  if (!ehUuid(variacaoId) || !cepValido(cep)) return [];
  const { visao } = await calcular({ linhas: [{ variacaoId, qtd: Math.max(1, Math.min(qtd, MAX_QTD_ITEM)) }], cupomRow: null, cep, escolha: {}, documento: null });
  return visao.frete ?? [];
}

/* ================================================================ pedido */

export type EntradaPedido = {
  contato: ContatoPedido;
  aceitaWhatsapp: boolean;
  /** endereço do comprador (cobrança); também o de entrega, a não ser que venha `entrega` */
  endereco: EnderecoPedido;
  entrega: EnderecoPedido | null;
  freteFormaId: string;
  forma: FormaPagamento;
  parcelas: number;
  /** o total que o cliente viu: se mudou (preço, cupom, frete), não cria e mostra o novo */
  totalEsperado: number;
};

export type ResultadoPedido = { ok: true; token: string; numero: number } | { ok: false; erro: string; mudou?: boolean };

/** Pedido barrado pelo antifraude: a mensagem não conta o motivo (não ensina quem está testando). */
export const MENSAGEM_BLOQUEIO = "Não conseguimos concluir este pedido pelo site. Fale com a gente no WhatsApp que finalizamos por lá.";

/** Dados de quem compra que não estão no formulário (cookie do aparelho). */
export type ContextoPedido = Contexto & { aparelho?: string | null; rastreio?: { consentiu: boolean; fbp?: string; fbc?: string; gaCliente?: string } | null };

const novoToken = () => randomBytes(24).toString("base64url");

export async function criarPedido(carrinhoId: string, e: EntradaPedido, ctx: ContextoPedido): Promise<ResultadoPedido> {
  const documento = soDigitos(e.contato.documento);
  const tipo = tipoDocumento(documento);
  if (!tipo) return { ok: false, erro: "CPF ou CNPJ inválido." };

  // anti-abuso: reserva de estoque não pode virar ferramenta para esgotar a loja
  const [pendentes] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(pedido)
    .innerJoin(cliente, eq(cliente.id, pedido.clienteId))
    .where(and(eq(cliente.documento, documento), inArray(pedido.status, STATUS_COM_RESERVA)));
  if (pendentes.n >= MAX_PENDENTES_POR_DOCUMENTO) return { ok: false, erro: "Você já tem pedidos aguardando pagamento. Pague ou aguarde eles expirarem para fazer outro." };
  if (ctx.ip) {
    const [porIp] = await db()
      .select({ n: sql<number>`count(*)::int` })
      .from(pedido)
      .where(and(eq(pedido.ip, ctx.ip), gte(pedido.criadoEm, new Date(Date.now() - 3_600_000))));
    if (porIp.n >= MAX_PEDIDOS_POR_IP_HORA) return { ok: false, erro: "Muitos pedidos em sequência. Tente de novo mais tarde ou fale com a gente no WhatsApp." };
  }

  type Interno = { ok: true; token: string; numero: number; id: string; total: number } | { ok: false; erro: string; mudou?: boolean } | { ok: false; erro: string; barrado: { numero: number; nota: number } };
  const r = await db().transaction(async (tx): Promise<Interno> => {
    // trava o carrinho: dois cliques em "Finalizar" não viram dois pedidos
    const [car] = await tx.select().from(carrinho).where(eq(carrinho.id, carrinhoId)).for("update");
    if (!car) return { ok: false, erro: "Seu carrinho está vazio." };
    const linhas = await linhasDoCarrinho(car.id, tx);
    if (!linhas.length) return { ok: false, erro: "Seu carrinho está vazio." };
    // trava o cupom: o limite de usos não estoura com pedidos ao mesmo tempo
    const [cupomRow] = car.cupomCodigo ? await tx.select().from(cupom).where(eq(cupom.codigo, car.cupomCodigo)).for("update") : [];
    // sem código: trava os automáticos com limite de usos (mesmo motivo)
    if (!car.cupomCodigo)
      await tx
        .select({ id: cupom.id })
        .from(cupom)
        .where(and(eq(cupom.automatico, true), eq(cupom.ativo, true), isNotNull(cupom.limiteUsos)))
        .orderBy(asc(cupom.id))
        .for("update");
    const cepEntrega = (e.entrega ?? e.endereco).cep;
    const { visao, itens, cupomEfetivo } = await calcular({ linhas, cupomRow: cupomRow ?? null, cep: cepEntrega, escolha: { freteFormaId: e.freteFormaId, forma: e.forma, parcelas: e.parcelas }, documento, ex: tx });
    if (visao.bloqueio) return { ok: false, erro: visao.cupom && !visao.cupom.ok ? (visao.cupom.mensagem ?? visao.bloqueio) : visao.bloqueio, mudou: true };
    if (visao.removidos) return { ok: false, erro: "Algum item saiu da loja. Confira o carrinho.", mudou: true };
    const f = visao.freteEscolhido;
    if (!f) return { ok: false, erro: "Escolha a forma de entrega.", mudou: true };
    if (visao.forma !== e.forma) return { ok: false, erro: "Pagar na retirada só vale com a retirada na loja. Confira a forma de pagamento.", mudou: true };
    if (visao.parcelas !== e.parcelas && e.forma === "cartao") return { ok: false, erro: "O número de parcelas mudou. Confira.", mudou: true };
    if (visao.totais.total !== e.totalEsperado) return { ok: false, erro: "Os valores mudaram desde que você abriu a página. Confira o novo total.", mudou: true };

    // antifraude antes de reservar e de qualquer cobrança (nota parcial: sem cartão ainda)
    const entrega = f.tipo === "retirada" ? null : (e.entrega ?? e.endereco);
    const contato = { nome: e.contato.nome, documento, email: e.contato.email.toLowerCase(), whatsapp: soDigitos(e.contato.whatsapp) };
    const risco = await analisar(tx, { documento, nome: contato.nome, email: contato.email, whatsapp: contato.whatsapp, entrega, cobranca: e.endereco, aparelho: ctx.aparelho, totalCentavos: visao.totais.total }, await carregarRegras(tx));
    const barrado = risco.faixa === "bloqueia";

    // trava as variações sempre na mesma ordem (sem impasse entre dois pedidos) e reserva
    const ids = [...new Set(linhas.map((l) => l.variacaoId))].sort();
    const travadas = await tx
      .select({ id: variacao.id, estoque: variacao.estoque, reservado: variacao.reservado })
      .from(variacao)
      .where(inArray(variacao.id, ids))
      .orderBy(asc(variacao.id))
      .for("update");
    const disp = new Map(travadas.map((v) => [v.id, v.estoque - v.reservado]));
    for (const { l, v } of itens) {
      const d = disp.get(l.variacaoId) ?? 0;
      if (d < l.qtd) return { ok: false, erro: d <= 0 ? `${v.nome} acabou de esgotar.` : `Só temos ${unidades(d)} de ${v.nome}.`, mudou: true };
    }
    // pedido barrado fica registrado (para a fila e para os vínculos), mas não segura estoque
    if (!barrado)
      for (const { l } of [...itens].sort((a, b) => (a.l.variacaoId < b.l.variacaoId ? -1 : 1)))
        await tx
        .update(variacao)
        .set({ reservado: sql`${variacao.reservado} + ${l.qtd}` })
        .where(eq(variacao.id, l.variacaoId));

    // cliente por trás (o primeiro cadastro fica; cada pedido guarda os próprios dados)
    await tx.insert(cliente).values({ tipo, documento, nome: e.contato.nome, email: e.contato.email, whatsapp: soDigitos(e.contato.whatsapp) }).onConflictDoNothing({ target: cliente.documento });
    const [cli] = await tx.select({ id: cliente.id }).from(cliente).where(eq(cliente.documento, documento));

    const token = novoToken();
    const [p] = await tx
      .insert(pedido)
      .values({
        token,
        canal: "site",
        clienteId: cli.id,
        contato,
        entrega,
        cobranca: e.endereco,
        aceitaWhatsapp: e.aceitaWhatsapp,
        freteFormaId: f.formaId,
        freteNome: f.nome,
        freteTipo: f.tipo,
        fretePrazo: f.prazoTexto,
        freteCentavos: visao.totais.frete,
        subtotalCentavos: visao.totais.subtotal,
        descontoCupomCentavos: visao.totais.descontoCupom,
        descontoPagamentoCentavos: visao.totais.descontoPagamento,
        totalCentavos: visao.totais.total,
        cupomId: cupomEfetivo && visao.totais.cupomAplicado ? cupomEfetivo.id : null,
        cupomCodigo: cupomEfetivo && visao.totais.cupomAplicado ? cupomEfetivo.codigo : null,
        // cupom do vendedor: a venda do site fica atribuída a ele
        vendedorId: cupomEfetivo?.vendedorId && visao.totais.cupomAplicado ? cupomEfetivo.vendedorId : null,
        formaPagamento: e.forma,
        parcelas: visao.parcelas,
        status: barrado ? "bloqueado" : "aguardando_pagamento",
        expiraEm: barrado ? null : expiraEm(e.forma),
        ip: ctx.ip ?? null,
        navegador: ctx.navegador?.slice(0, 300) ?? null,
        rastreio: ctx.rastreio ?? null,
      })
      .returning({ id: pedido.id, numero: pedido.numero });
    await tx.insert(pedidoItem).values(
      itens.map(({ l, v, desconto }) => ({
        pedidoId: p.id,
        produtoId: v.produtoId,
        variacaoId: v.variacaoId,
        sku: v.sku,
        nome: v.nome,
        variacaoTexto: v.variacaoTexto,
        qtd: l.qtd,
        precoUnitarioCentavos: v.precoCentavos,
        precoDeCentavos: v.precoDeCentavos,
        descontoCentavos: desconto,
        pesoGramas: v.pesoGramas,
      })),
    );
    await tx.insert(pedidoHistorico).values({ pedidoId: p.id, de: null, para: barrado ? "bloqueado" : "aguardando_pagamento", motivo: barrado ? `Barrado pelo antifraude no checkout (nota ${risco.nota})` : "Pedido feito na loja", quem: barrado ? "antifraude" : "cliente" });
    await gravarAnalise(tx, p.id, "checkout", risco, risco.ms);
    await registrarVinculos(tx, p.id, documento, risco.dados);
    // o carrinho fica como está: o cliente pode falar com a loja e finalizar por lá
    if (barrado) return { ok: false, erro: MENSAGEM_BLOQUEIO, barrado: { numero: p.numero, nota: risco.nota } };
    await tx.delete(carrinhoItem).where(eq(carrinhoItem.carrinhoId, car.id));
    await tx.update(carrinho).set({ cupomCodigo: null, atualizadoEm: new Date() }).where(eq(carrinho.id, car.id));
    return { ok: true, token, numero: p.numero, id: p.id, total: visao.totais.total };
  });
  if (!r.ok && "barrado" in r) {
    console.log(JSON.stringify({ nivel: "aviso", evento: "pedido.barrado", numero: r.barrado.numero, nota: r.barrado.nota }));
    return { ok: false, erro: MENSAGEM_BLOQUEIO };
  }
  if (!r.ok) return r;
  console.log(JSON.stringify({ nivel: "info", evento: "pedido.criado", numero: r.numero }));
  // vale ou cupom cobriu tudo: não há o que cobrar na Rede nem no Pix. Confirma já, pelo mesmo caminho
  // do pagamento (antifraude de novo; pode ficar "Em análise"). Se falhar, o pedido segue aguardando.
  if (nadaAPagar(r.total)) {
    const c = await confirmarPagamento(r.id, "Nada a pagar: total coberto por vale ou cupom", { tipo: "sistema" });
    if (!c.ok) console.log(JSON.stringify({ nivel: "erro", evento: "pedido.total_zero_nao_confirmado", numero: r.numero }));
  }
  return { ok: true, token: r.token, numero: r.numero };
}

type Autor = { tipo: "usuario"; u: Quem; ctx: Contexto } | { tipo: "sistema" } | { tipo: "cliente" };
const nomeAutor = (a: Autor) => (a.tipo === "usuario" ? a.u.nome : a.tipo);

async function devolverReserva(tx: Tx, pedidoId: string) {
  const its = await tx.select({ variacaoId: pedidoItem.variacaoId, qtd: pedidoItem.qtd }).from(pedidoItem).where(and(eq(pedidoItem.pedidoId, pedidoId), isNotNull(pedidoItem.variacaoId))).orderBy(asc(pedidoItem.variacaoId));
  for (const i of its)
    await tx
      .update(variacao)
      .set({ reservado: sql`${variacao.reservado} - ${i.qtd}` })
      .where(eq(variacao.id, i.variacaoId!));
}

/** Cancela um pedido que ainda segura estoque e devolve a reserva. */
export async function cancelarPedido(id: string, motivo: string, autor: Autor): Promise<{ ok: true } | { ok: false; erro: string }> {
  const r = await db().transaction(async (tx) => {
    const [p] = await tx.select({ id: pedido.id, numero: pedido.numero, status: pedido.status }).from(pedido).where(eq(pedido.id, id)).for("update");
    if (!p) return { ok: false as const, erro: "Pedido não encontrado." };
    const de = p.status as StatusPedido;
    if (!podeCancelar(de)) return { ok: false as const, erro: `Pedido ${ROTULO_STATUS[de].toLowerCase()} não pode ser cancelado aqui${de === "cancelado" ? "" : " (depois de pago, o cancelamento passa pelo estorno)"}.` };
    await devolverReserva(tx, p.id);
    await tx.update(pedido).set({ status: "cancelado", expiraEm: null, atualizadoEm: new Date() }).where(eq(pedido.id, p.id));
    await tx.insert(pedidoHistorico).values({ pedidoId: p.id, de, para: "cancelado", motivo, quem: nomeAutor(autor), usuarioId: autor.tipo === "usuario" ? autor.u.id : null });
    return { ok: true as const, numero: p.numero };
  });
  if (r.ok) await acertarCartaoDepois(id);
  if (r.ok && autor.tipo === "usuario")
    await registrar({ categoria: "acao", acao: "pedido.cancelado", descricao: `Cancelou o pedido #${r.numero}: ${motivo}`, usuario: autor.u, alvo: `pedido:${id}`, ip: autor.ctx.ip });
  return r.ok ? { ok: true } : r;
}

/**
 * Pagamento confirmado (Rede ou Pix, Passos 17 e 18). O antifraude refaz a nota (agora com o que o
 * pagamento trouxer): aprovado baixa o estoque e solta a reserva; revisão ou bloqueio deixa o pedido
 * "Em análise", ainda segurando o estoque, até alguém decidir na fila (Passo 21). Nada sai antes disso.
 */
export async function confirmarPagamento(id: string, motivo: string, autor: Autor): Promise<{ ok: true; status: StatusPedido } | { ok: false; erro: string }> {
  let saldo: SaldoVale | null = null;
  const r = await db().transaction(async (tx): Promise<{ ok: true; status: StatusPedido } | { ok: false; erro: string }> => {
    const [p] = await tx.select({ id: pedido.id, status: pedido.status, liberadoAte: pedido.riscoLiberadoAte }).from(pedido).where(eq(pedido.id, id)).for("update");
    if (!p) return { ok: false, erro: "Pedido não encontrado." };
    const de = p.status as StatusPedido;
    if (de !== "aguardando_pagamento") return { ok: false, erro: `Pedido ${ROTULO_STATUS[de].toLowerCase()} não aguarda pagamento.` };
    const entrada = await entradaDoPedido(tx, p.id);
    const risco = await analisar(tx, entrada!);
    await gravarAnalise(tx, p.id, "pagamento", risco, risco.ms);
    // aprovado na fila antes de pagar: passa direto, a não ser que a nota tenha subido
    const liberado = liberadoNoPagamento(risco.nota, p.liberadoAte);
    if (liberado && risco.faixa !== "aprova") motivo = `${motivo}. Já aprovado no antifraude antes do pagamento (nota ${risco.nota})`;
    if (risco.faixa !== "aprova" && !liberado) {
      await tx.update(pedido).set({ status: "em_analise", pagoEm: new Date(), expiraEm: null, atualizadoEm: new Date() }).where(eq(pedido.id, p.id));
      await tx.insert(pedidoHistorico).values({ pedidoId: p.id, de, para: "em_analise", motivo: `${motivo}. Retido para análise do antifraude (nota ${risco.nota})`, quem: nomeAutor(autor), usuarioId: autor.tipo === "usuario" ? autor.u.id : null });
      return { ok: true, status: "em_analise" };
    }
    await baixarEstoque(tx, p.id);
    await tx.update(pedido).set({ status: "pago", pagoEm: new Date(), expiraEm: null, atualizadoEm: new Date() }).where(eq(pedido.id, p.id));
    await tx.insert(pedidoHistorico).values({ pedidoId: p.id, de, para: "pago", motivo, quem: nomeAutor(autor), usuarioId: autor.tipo === "usuario" ? autor.u.id : null });
    saldo = await guardarSaldoDoVale(tx, p.id);
    return { ok: true, status: "pago" };
  });
  if (saldo) await avisarSaldo(saldo);
  return r;
}

type SaldoVale = { codigo: string; saldo: number; fim: Date | null; email: string; numero: number };

/**
 * Vale-compra usado numa compra menor (decisão de 10/12/2026): quando o pedido é pago, o que sobrou
 * vira um vale novo, de uso único, com a mesma validade do original. Roda na transação do pagamento.
 */
async function guardarSaldoDoVale(tx: Tx, pedidoId: string): Promise<SaldoVale | null> {
  const [p] = await tx
    .select({ numero: pedido.numero, desconto: pedido.descontoCupomCentavos, contato: pedido.contato, valor: cupom.valor, tipo: cupom.tipo, vale: cupom.vale, codigo: cupom.codigo, fim: cupom.fim })
    .from(pedido)
    .innerJoin(cupom, eq(cupom.id, pedido.cupomId))
    .where(eq(pedido.id, pedidoId));
  if (!p || !p.vale || p.tipo !== "valor") return null;
  const resto = saldoDoVale(p.valor, p.desconto);
  if (resto <= 0) return null;
  for (let i = 0; i < 5; i++) {
    const codigo = codigoVale();
    const [novo] = await tx
      .insert(cupom)
      .values({ codigo, descricao: `Saldo do vale ${p.codigo} (pedido #${p.numero})`, tipo: "valor", valor: resto, limiteUsos: 1, vale: true, fim: p.fim })
      .onConflictDoNothing({ target: cupom.codigo })
      .returning({ id: cupom.id });
    if (novo) {
      await tx.insert(pedidoHistorico).values({ pedidoId, de: "pago", para: "pago", motivo: `Saldo do vale ${p.codigo}: ${reaisTexto(resto)} no vale novo ${codigo}`, quem: "Sistema" });
      return { codigo, saldo: resto, fim: p.fim, email: p.contato.email, numero: p.numero };
    }
  }
  // sem código livre em 5 tentativas (quase impossível): o pagamento segue e a equipe gera o saldo à mão
  console.log(JSON.stringify({ nivel: "erro", evento: "pedido.saldo_vale_nao_gerado" }));
  return null;
}

const reaisTexto = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Manda o código do saldo ao cliente. Falha no envio não desfaz o pagamento (o código fica no histórico do pedido). */
async function avisarSaldo(s: SaldoVale) {
  try {
    if (!smtpConfigurado() || !s.email) return;
    const validade = s.fim ? ` Vale até ${s.fim.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.` : "";
    const { html, texto } = moldeEmail({ titulo: "O saldo do seu vale-compra", paragrafos: [`No pedido #${s.numero} sobrou ${reaisTexto(s.saldo)} do seu vale-compra.`, `O saldo virou um vale novo: ${s.codigo}. Use no carrinho, em uma compra.${validade}`], rodape: "ShopBike · Tubarão/SC", painel: false });
    await enviarEmail({ para: s.email, assunto: "O saldo do seu vale-compra · ShopBike", texto, html });
  } catch {
    console.log(JSON.stringify({ nivel: "aviso", evento: "pedido.saldo_vale_aviso_nao_enviado" }));
  }
}

/** Homologação: marca o pedido como enviado ou entregue (sem Correios). Quem chama confere o ambiente. */
export async function simularAvanco(id: string, para: "enviado" | "entregue", autor: Autor): Promise<{ ok: true; numero: number } | { ok: false; erro: string }> {
  return db().transaction(async (tx) => {
    const [p] = await tx.select({ id: pedido.id, numero: pedido.numero, status: pedido.status }).from(pedido).where(eq(pedido.id, id)).for("update");
    if (!p) return { ok: false, erro: "Pedido não encontrado." };
    const de = p.status as StatusPedido;
    if (simulacaoDoStatus(de) !== (para === "enviado" ? "envio" : "entrega")) return { ok: false, erro: `Pedido ${ROTULO_STATUS[de].toLowerCase()} não pode ser marcado como ${ROTULO_STATUS[para].toLowerCase()}.` };
    await tx.update(pedido).set({ status: para, atualizadoEm: new Date() }).where(eq(pedido.id, p.id));
    await tx.insert(pedidoHistorico).values({ pedidoId: p.id, de, para, motivo: "Simulação da homologação", quem: nomeAutor(autor), usuarioId: autor.tipo === "usuario" ? autor.u.id : null });
    return { ok: true, numero: p.numero };
  });
}

/** Reserva vira venda: baixa o estoque e solta a reserva, na mesma ordem de trava do pedido. */
async function baixarEstoque(tx: Tx, pedidoId: string) {
  const its = await tx.select({ variacaoId: pedidoItem.variacaoId, qtd: pedidoItem.qtd }).from(pedidoItem).where(and(eq(pedidoItem.pedidoId, pedidoId), isNotNull(pedidoItem.variacaoId))).orderBy(asc(pedidoItem.variacaoId));
  for (const i of its)
    await tx
      .update(variacao)
      .set({ estoque: sql`${variacao.estoque} - ${i.qtd}`, reservado: sql`${variacao.reservado} - ${i.qtd}` })
      .where(eq(variacao.id, i.variacaoId!));
}

/**
 * Um dado entrou ou saiu da lista de bloqueio: refaz a nota dos pedidos ligados que ainda não saíram.
 * Quem ainda não pagou e caiu em bloqueio é barrado na hora (devolve a reserva). Pedido já pago fica
 * com a nota nova e é decidido na fila (Passo 21); a expedição não despacha nota de bloqueio (Passo 22).
 */
export async function reavaliarPedidos(ids: string[], quem: string): Promise<{ reavaliados: number; barrados: number }> {
  let barrados = 0;
  for (const id of ids) {
    const b = await db().transaction(async (tx) => {
      const [p] = await tx.select({ id: pedido.id, status: pedido.status }).from(pedido).where(eq(pedido.id, id)).for("update");
      if (!p) return false;
      const entrada = await entradaDoPedido(tx, p.id);
      const risco = await analisar(tx, entrada!);
      await gravarAnalise(tx, p.id, "bloqueio", risco, risco.ms, quem);
      if (p.status !== "aguardando_pagamento" || risco.faixa !== "bloqueia") return false;
      await devolverReserva(tx, p.id);
      await tx.update(pedido).set({ status: "bloqueado", expiraEm: null, atualizadoEm: new Date() }).where(eq(pedido.id, p.id));
      await tx.insert(pedidoHistorico).values({ pedidoId: p.id, de: "aguardando_pagamento", para: "bloqueado", motivo: `Barrado pelo antifraude: dado ligado na lista de bloqueio (nota ${risco.nota})`, quem: "antifraude" });
      return true;
    });
    if (b) barrados++;
  }
  return { reavaliados: ids.length, barrados };
}

export type ResultadoDecisao =
  | { ok: true; numero: number; status: StatusPedido; documento?: { link: string; expiraEm: Date; email: string; nome: string }; efeito?: { incluidos: number; reavaliados: number; barrados: number } }
  | { ok: false; erro: string };

/**
 * Decisão humana na fila do antifraude (Passo 21). Tudo numa transação, com a decisão gravada
 * (quem, nota, quanto esperou), histórico do pedido e auditoria:
 * - Aprovar: pago e retido → baixa o estoque e vira "Pago"; aguardando pagamento → libera (no
 *   pagamento só volta para a fila se a nota subir).
 * - Pedir documento: gera o link seguro (o painel mostra e o e-mail leva ao cliente).
 * - Recusar: devolve a reserva e cancela; se já estava pago, marca o estorno como pendente.
 * - Recusar e bloquear: o mesmo, e todos os dados do pedido vão para a lista de bloqueio
 *   (os pedidos ligados têm a nota refeita). Num pedido já barrado, só bloqueia os dados.
 * - Cartão (Passo 17): aprovar captura a autorização na Rede e recusar cancela (nada é cobrado).
 * TODO(passo 18): no Pix, o estorno sai pela API do provedor. Até lá, o estorno é manual.
 */
export async function decidirPedido(id: string, acao: AcaoRisco, motivoBruto: string, u: Quem, ctx: Contexto): Promise<ResultadoDecisao> {
  const erroMotivo = conferirMotivo(acao, motivoBruto);
  if (erroMotivo) return { ok: false, erro: erroMotivo };
  const motivo = motivoBruto.trim();
  let saldo: SaldoVale | null = null;
  const r = await db().transaction(async (tx) => {
    const [p] = await tx
      .select({ id: pedido.id, numero: pedido.numero, status: pedido.status, nota: pedido.notaRisco, pagoEm: pedido.pagoEm, criadoEm: pedido.criadoEm, contato: pedido.contato })
      .from(pedido)
      .where(eq(pedido.id, id))
      .for("update");
    if (!p) return { ok: false as const, erro: "Pedido não encontrado." };
    const de = p.status as StatusPedido;
    if (!acoesPermitidas(de).includes(acao)) return { ok: false as const, erro: `Pedido ${ROTULO_STATUS[de].toLowerCase()}: "${ROTULO_ACAO_FEITA[acao].toLowerCase()}" não se aplica.` };
    const agora = new Date();
    await tx.insert(decisaoRisco).values({ pedidoId: p.id, acao, motivo, nota: p.nota, statusAntes: de, esperaMin: minutosDeEspera(de === "em_analise" && p.pagoEm ? p.pagoEm : p.criadoEm, agora), usuarioId: u.id, usuarioNome: u.nome });
    const historico = (para: StatusPedido, texto: string) => tx.insert(pedidoHistorico).values({ pedidoId: p.id, de, para, motivo: motivo ? `${texto}: ${motivo}` : texto, quem: u.nome, usuarioId: u.id });
    let para: StatusPedido = de;
    let documento: { link: string; expiraEm: Date; email: string; nome: string } | undefined;

    if (acao === "aprovar") {
      if (de === "em_analise") {
        await baixarEstoque(tx, p.id);
        para = "pago";
        await tx.update(pedido).set({ status: "pago", atualizadoEm: agora }).where(eq(pedido.id, p.id));
        await historico("pago", `Aprovado no antifraude (nota ${p.nota ?? "—"})`);
        saldo = await guardarSaldoDoVale(tx, p.id);
      } else {
        await tx.update(pedido).set({ riscoLiberadoAte: p.nota ?? 0, atualizadoEm: agora }).where(eq(pedido.id, p.id));
        await historico(de, `Liberado no antifraude antes do pagamento (nota ${p.nota ?? "—"})`);
      }
      await encerrarDocumentos(tx, p.id, true);
    } else if (acao === "pedir_documento") {
      const d = await criarPedidoDocumento(tx, p.id, u.nome);
      documento = { link: d.link, expiraEm: d.expiraEm, email: p.contato.email, nome: p.contato.nome };
      await historico(de, "Pedido documento com foto e selfie ao cliente");
    } else {
      if (de === "em_analise" || de === "aguardando_pagamento") {
        await devolverReserva(tx, p.id);
        para = "cancelado";
        // cartão só autorizado (não capturado): a autorização é cancelada na Rede, nada a estornar
        const [aberta] = await tx.select({ id: pagamento.id }).from(pagamento).where(and(eq(pagamento.pedidoId, p.id), eq(pagamento.status, "autorizado"))).limit(1);
        // Pix + cartão: o Pix já entrou e volta à mão, mesmo com o cartão só autorizado
        const [pixPago] = await tx.select({ id: schema.pagamentoPix.id }).from(schema.pagamentoPix).where(and(eq(schema.pagamentoPix.pedidoId, p.id), eq(schema.pagamentoPix.status, "pago"))).limit(1);
        const estornar = de === "em_analise" && (!aberta || Boolean(pixPago));
        await tx
          .update(pedido)
          .set({ status: "cancelado", expiraEm: null, estorno: estornar ? "pendente" : null, atualizadoEm: agora })
          .where(eq(pedido.id, p.id));
        await historico("cancelado", `Recusado no antifraude${aberta ? "; a autorização do cartão é cancelada na Rede" : ""}${estornar ? `; estorno pendente${aberta ? " do Pix" : ""}` : ""}`);
      } else {
        await historico(de, "Fraude confirmada no antifraude");
      }
      await encerrarDocumentos(tx, p.id, false);
    }
    return { ok: true as const, numero: p.numero, status: para, de, nota: p.nota, documento };
  });
  if (!r.ok) return r;
  if (saldo) await avisarSaldo(saldo);
  if (r.status !== r.de) await acertarCartaoDepois(id);
  await registrar({
    categoria: "acao",
    acao: `antifraude.${acao}`,
    descricao: `${ROTULO_ACAO_FEITA[acao]} o pedido #${r.numero} no antifraude (nota ${r.nota ?? "—"}, ${ROTULO_STATUS[r.de].toLowerCase()}${r.status !== r.de ? ` → ${ROTULO_STATUS[r.status].toLowerCase()}` : ""})${motivo ? `: ${motivo}` : ""}`,
    usuario: u,
    alvo: `pedido:${id}`,
    ip: ctx.ip,
  });
  let efeito: { incluidos: number; reavaliados: number; barrados: number } | undefined;
  if (acao === "recusar_bloquear") {
    const b = await bloquearDadosDoPedido(id, `Pedido #${r.numero} recusado: ${motivo}`.slice(0, 200), "pedido", u, ctx);
    const ligados = (await pedidosComDado(b.dados)).filter((x) => x !== id);
    const re = await reavaliarPedidos(ligados, u.nome);
    efeito = { incluidos: b.incluidos, ...re };
  }
  return { ok: true, numero: r.numero, status: r.status, documento: r.documento, efeito };
}

/** O dinheiro voltou ao cliente (feito na Rede ou no banco, até os Passos 17 e 18 fazerem sozinhos). Auditado. */
export async function marcarEstornoFeito(id: string, u: Quem, ctx: Contexto): Promise<{ ok: true } | { ok: false; erro: string }> {
  const [p] = await db()
    .update(pedido)
    .set({ estorno: "feito", estornoEm: new Date(), atualizadoEm: new Date() })
    .where(and(eq(pedido.id, id), eq(pedido.estorno, "pendente")))
    .returning({ numero: pedido.numero, total: pedido.totalCentavos, status: pedido.status });
  if (!p) return { ok: false, erro: "Este pedido não tem estorno pendente." };
  await db().insert(pedidoHistorico).values({ pedidoId: id, de: p.status, para: p.status, motivo: "Estorno feito (marcado no painel)", quem: u.nome, usuarioId: u.id });
  await registrar({ categoria: "acao", acao: "pedido.estorno", descricao: `Marcou o estorno do pedido #${p.numero} como feito (${(p.total / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })})`, usuario: u, alvo: `pedido:${id}`, ip: ctx.ip });
  return { ok: true };
}

/** Pedidos sem pagamento no prazo voltam o estoque. Roda a cada minuto (src/instrumentation.ts). */
export async function expirarPedidos(agora = new Date()) {
  const vencidos = await db()
    .select({ id: pedido.id })
    .from(pedido)
    .where(and(inArray(pedido.status, STATUS_COM_RESERVA), lt(pedido.expiraEm, agora)))
    .orderBy(asc(pedido.expiraEm))
    .limit(200);
  let n = 0;
  for (const v of vencidos) if ((await cancelarPedido(v.id, MOTIVO_EXPIRADO, { tipo: "sistema" })).ok) n++;
  if (n) console.log(JSON.stringify({ nivel: "info", evento: "pedido.expirados", quantidade: n }));
  return n;
}

/** Carrinho parado há mais de 60 dias some (sem dado pessoal; a recuperação de carrinho é do Passo 24). */
export async function limparCarrinhosVelhos(dias = 60) {
  await db()
    .delete(carrinho)
    .where(lt(carrinho.atualizadoEm, new Date(Date.now() - dias * 86_400_000)));
}

/* ================================================================ leitura */

async function itensDe(pedidoId: string) {
  return db()
    .select({ sku: pedidoItem.sku, nome: pedidoItem.nome, variacaoTexto: pedidoItem.variacaoTexto, qtd: pedidoItem.qtd, precoUnitarioCentavos: pedidoItem.precoUnitarioCentavos, descontoCentavos: pedidoItem.descontoCentavos })
    .from(pedidoItem)
    .where(eq(pedidoItem.pedidoId, pedidoId))
    .orderBy(asc(pedidoItem.nome));
}

const mascararEmail = (e: string) => e.replace(/^(.)(.*)(@.*)$/, (_, a, meio: string, d) => a + "•".repeat(Math.min(6, meio.length)) + d);

/** Tela pública do pedido (pelo token): sem CPF e com o e-mail mascarado. */
export async function pedidoPorToken(token: string) {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return null;
  const [p] = await db().select().from(pedido).where(eq(pedido.token, token)).limit(1);
  if (!p) return null;
  return {
    numero: p.numero,
    status: p.status as StatusPedido,
    criadoEm: p.criadoEm.toISOString(),
    expiraEm: p.expiraEm?.toISOString() ?? null,
    nome: p.contato.nome.split(/\s+/)[0],
    email: mascararEmail(p.contato.email),
    entrega: p.entrega ? { cidade: p.entrega.cidade, uf: p.entrega.uf, bairro: p.entrega.bairro } : null,
    frete: { nome: p.freteNome, tipo: p.freteTipo, prazo: p.fretePrazo, valorCentavos: p.freteCentavos },
    formaPagamento: p.formaPagamento as FormaPagamento,
    parcelas: p.parcelas,
    subtotalCentavos: p.subtotalCentavos,
    descontoCupomCentavos: p.descontoCupomCentavos,
    cupomCodigo: p.cupomCodigo,
    descontoPagamentoCentavos: p.descontoPagamentoCentavos,
    descontoVendedorCentavos: p.descontoVendedorCentavos,
    totalCentavos: p.totalCentavos,
    itens: await itensDe(p.id),
    /** recusado depois de pago: o dinheiro volta */
    estorno: p.estorno as "pendente" | "feito" | null,
    /** pedido de documento do antifraude em aberto (link da tela de envio) */
    documento: p.status === "em_analise" || p.status === "aguardando_pagamento" ? await documentoAbertoDoPedido(p.id) : null,
    /** expedição (Passo 22): quem leva e o código, só depois de despachado; retirada: pronto na loja */
    envio: await envioPublico(p.id, p.status as StatusPedido),
  };
}

async function envioPublico(pedidoId: string, status: StatusPedido) {
  if (!["faturado", "enviado", "entregue"].includes(status)) return null;
  const [e] = await db().select({ transportadora: schema.envio.transportadora, codigo: schema.envio.codigo, prontoEm: schema.envio.prontoEm }).from(schema.envio).where(eq(schema.envio.pedidoId, pedidoId)).limit(1);
  if (!e) return null;
  const despachado = status !== "faturado" && Boolean(e.codigo);
  return { pronto: Boolean(e.prontoEm), transportadora: despachado ? e.transportadora : null, codigo: despachado ? e.codigo : null, link: despachado ? linkRastreio(e.transportadora, e.codigo) : null };
}
export type PedidoPublico = NonNullable<Awaited<ReturnType<typeof pedidoPorToken>>>;

export type FiltroPedidos = { status?: StatusPedido | "todos"; busca?: string; limite?: number };

export async function listarPedidos(f: FiltroPedidos = {}) {
  const conds: SQL[] = [];
  if (f.status && f.status !== "todos") conds.push(eq(pedido.status, f.status));
  const b = (f.busca ?? "").trim().slice(0, 80);
  if (b) {
    const digitos = soDigitos(b);
    const ou: (SQL | undefined)[] = [ilike(sql`${pedido.contato}->>'nome'`, `%${b}%`), ilike(sql`${pedido.contato}->>'email'`, `%${b}%`)];
    if (digitos && digitos.length <= 9) ou.push(eq(pedido.numero, Number(digitos)));
    if (digitos.length >= 11) ou.push(eq(sql`${pedido.contato}->>'documento'`, digitos));
    conds.push(or(...ou)!);
  }
  const rs = await db()
    .select({
      id: pedido.id,
      numero: pedido.numero,
      criadoEm: pedido.criadoEm,
      nome: sql<string>`${pedido.contato}->>'nome'`,
      canal: pedido.canal,
      formaPagamento: pedido.formaPagamento,
      parcelas: pedido.parcelas,
      totalCentavos: pedido.totalCentavos,
      status: pedido.status,
      expiraEm: pedido.expiraEm,
      notaRisco: pedido.notaRisco,
      faixaRisco: pedido.faixaRisco,
      // colunas qualificadas à mão: dentro do sql``, o Drizzle escreve só "id", que aqui seria o do pedido_item
      itens: sql<number>`(select coalesce(sum(pi.qtd), 0)::int from pedido_item pi where pi.pedido_id = "pedido"."id")`,
    })
    .from(pedido)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(pedido.criadoEm))
    .limit(Math.min(f.limite ?? 100, 500));
  return rs.map((r) => ({ ...r, criadoEm: r.criadoEm.toISOString(), expiraEm: r.expiraEm?.toISOString() ?? null, status: r.status as StatusPedido, formaPagamento: r.formaPagamento as FormaPagamento }));
}
export type PedidoLista = Awaited<ReturnType<typeof listarPedidos>>[number];

export async function resumoPedidos() {
  const [r] = await db()
    .select({
      aguardando: sql<number>`count(*) filter (where ${pedido.status} in ('aguardando_pagamento', 'em_analise'))::int`,
      hoje: sql<number>`count(*) filter (where (${pedido.criadoEm} at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date)::int`,
      pagos30d: sql<number>`coalesce(sum(${pedido.totalCentavos}) filter (where ${pedido.pagoEm} >= now() - interval '30 days'), 0)::bigint`,
    })
    .from(pedido);
  return { aguardando: r.aguardando, hoje: r.hoje, pagos30d: Number(r.pagos30d) };
}

export async function detalhePedido(id: string) {
  if (!ehUuid(id)) return null;
  const [p] = await db().select().from(pedido).where(eq(pedido.id, id)).limit(1);
  if (!p) return null;
  const [itens, historico, [analise], [vendedor], cartoes, pixes] = await Promise.all([
    itensDe(p.id),
    db().select({ de: pedidoHistorico.de, para: pedidoHistorico.para, motivo: pedidoHistorico.motivo, quem: pedidoHistorico.quem, quando: pedidoHistorico.quando }).from(pedidoHistorico).where(eq(pedidoHistorico.pedidoId, p.id)).orderBy(asc(pedidoHistorico.quando)),
    db().select({ motivos: analiseRisco.motivos }).from(analiseRisco).where(eq(analiseRisco.pedidoId, p.id)).orderBy(desc(analiseRisco.criadoEm)).limit(1),
    p.vendedorId ? db().select({ nome: schema.usuario.nome }).from(schema.usuario).where(eq(schema.usuario.id, p.vendedorId)).limit(1) : Promise.resolve([]),
    // tentativas de cartão na Rede (Passo 17): só 6 primeiros + 4 últimos e os códigos da Rede
    db()
      .select({ referencia: pagamento.referencia, status: pagamento.status, parcelas: pagamento.parcelas, bin: pagamento.bin, final: pagamento.final, titularConfere: pagamento.titularConfere, tresDS: pagamento.tresDS, tid: pagamento.tid, nsu: pagamento.nsu, autorizacao: pagamento.autorizacao, codigo: pagamento.codigoRetorno, mensagem: pagamento.mensagemRetorno, valorCentavos: pagamento.valorCentavos, pixCentavos: pagamento.pixCentavos, estornadoCentavos: pagamento.estornadoCentavos, criadoEm: pagamento.criadoEm })
      .from(pagamento)
      .where(eq(pagamento.pedidoId, p.id))
      .orderBy(asc(pagamento.criadoEm), sql`length(${pagamento.referencia})`, asc(pagamento.referencia)),
    // QR do Pix gerados na Rede (Passo 18): status, TID e códigos, nada do pagador
    db()
      .select({ referencia: schema.pagamentoPix.referencia, grupo: schema.pagamentoPix.grupo, status: schema.pagamentoPix.status, valorCentavos: schema.pagamentoPix.valorCentavos, tid: schema.pagamentoPix.tid, venceEm: schema.pagamentoPix.venceEm, pagoEm: schema.pagamentoPix.pagoEm, codigo: schema.pagamentoPix.codigoRetorno, mensagem: schema.pagamentoPix.mensagemRetorno, criadoEm: schema.pagamentoPix.criadoEm })
      .from(schema.pagamentoPix)
      .where(eq(schema.pagamentoPix.pedidoId, p.id))
      .orderBy(asc(schema.pagamentoPix.criadoEm)),
  ]);
  return {
    id: p.id,
    numero: p.numero,
    token: p.token,
    status: p.status as StatusPedido,
    canal: p.canal,
    /** venda atribuída (link de pagamento) */
    vendedor: vendedor?.nome ?? null,
    criadoEm: p.criadoEm.toISOString(),
    expiraEm: p.expiraEm?.toISOString() ?? null,
    contato: p.contato,
    entrega: p.entrega,
    cobranca: p.cobranca,
    aceitaWhatsapp: p.aceitaWhatsapp,
    frete: { nome: p.freteNome, tipo: p.freteTipo, prazo: p.fretePrazo, valorCentavos: p.freteCentavos },
    formaPagamento: p.formaPagamento as FormaPagamento,
    parcelas: p.parcelas,
    subtotalCentavos: p.subtotalCentavos,
    descontoCupomCentavos: p.descontoCupomCentavos,
    cupomCodigo: p.cupomCodigo,
    descontoPagamentoCentavos: p.descontoPagamentoCentavos,
    descontoVendedorCentavos: p.descontoVendedorCentavos,
    totalCentavos: p.totalCentavos,
    itens,
    historico: historico.map((h) => ({ ...h, quando: h.quando.toISOString() })),
    risco: p.notaRisco === null ? null : { nota: p.notaRisco, faixa: p.faixaRisco as Faixa, motivos: analise?.motivos ?? [] },
    estorno: p.estorno as "pendente" | "feito" | null,
    estornoEm: p.estornoEm?.toISOString() ?? null,
    cartoes: cartoes.map((c) => ({ ...c, criadoEm: c.criadoEm.toISOString() })),
    pix: pixes.map((x) => ({ ...x, venceEm: x.venceEm.toISOString(), pagoEm: x.pagoEm?.toISOString() ?? null, criadoEm: x.criadoEm.toISOString() })),
  };
}
export type PedidoDetalhe = NonNullable<Awaited<ReturnType<typeof detalhePedido>>>;

export type { VariacaoParaPedido };
