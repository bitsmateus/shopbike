/*
 * Compra pelo servidor (Passo 26): pedido pago de quem aceitou os cookies de marketing vai para a
 * Meta (API de Conversões) e para o GA4 (Measurement Protocol), cada um na sua fila.
 * Log em integracao_log (servico "meta" ou "ga4"), só com o número do pedido e o resultado.
 */
import "server-only";
import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { postarGa4, postarMeta } from "./cliente";
import { configRastreio, eventoGa4Compra, eventoMetaCompra, ga4ServidorLigado, metaServidorLigado, proximaTentativaRastreio, type CompraParaRastreio } from "./regras";

const { pedido, pedidoItem, produto, marca, conversaoEnvio, integracaoLog } = schema;

/** "Até agora" pelo maior relógio (app ou banco): a fila grava com now() do banco logo antes de ler. */
const ateAgora = (agora: Date) => sql`greatest(now(), ${agora.toISOString()}::timestamptz)`;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

type Destino = "meta" | "ga4";
const STATUS_VENDIDO = ["pago", "em_separacao", "faturado", "autorizado", "enviado", "entregue"];
/** A Meta só aceita eventos de até 7 dias; o GA4, de até 72 h. Fica a janela menor dos dois na fila. */
const HORAS_FILA = 70;

function destinosLigados(): Destino[] {
  const c = configRastreio();
  return [...(metaServidorLigado(c) ? (["meta"] as const) : []), ...(ga4ServidorLigado(c) ? (["ga4"] as const) : [])];
}

/** Põe na fila os pedidos pagos nas últimas 70 h, de quem consentiu, para cada destino ligado. */
export async function enfileirarConversoes(agora = new Date()) {
  const destinos = destinosLigados();
  if (!destinos.length) return 0;
  const desde = new Date(agora.getTime() - HORAS_FILA * 3_600_000).toISOString();
  let n = 0;
  for (const d of destinos) {
    const r = await db().execute(sql`
      insert into "conversao_envio" ("pedido_id", "destino")
      select "pedido"."id", ${d} from "pedido"
      where "pedido"."status" in (${sql.join(
        STATUS_VENDIDO.map((s) => sql`${s}`),
        sql`, `,
      )})
        and "pedido"."pago_em" >= ${desde}
        and ("pedido"."rastreio"->>'consentiu') = 'true'
      on conflict do nothing`);
    n += (r as unknown as { count?: number }).count ?? 0;
  }
  return n;
}

async function compraDoPedido(pedidoId: string): Promise<CompraParaRastreio | null> {
  const [p] = await db().select().from(pedido).where(eq(pedido.id, pedidoId)).limit(1);
  if (!p || !p.rastreio?.consentiu) return null;
  const itens = await db()
    .select({ slug: produto.slug, sku: pedidoItem.sku, nome: pedidoItem.nome, marca: marca.nome, preco: pedidoItem.precoUnitarioCentavos, desconto: pedidoItem.descontoCentavos, qtd: pedidoItem.qtd })
    .from(pedidoItem)
    .leftJoin(produto, eq(produto.id, pedidoItem.produtoId))
    .leftJoin(marca, eq(marca.id, produto.marcaId))
    .where(eq(pedidoItem.pedidoId, pedidoId))
    .orderBy(asc(pedidoItem.nome));
  const end = p.entrega ?? p.cobranca;
  return {
    pedidoId: p.id,
    numero: p.numero,
    pagoEm: p.pagoEm ?? p.criadoEm,
    totalCentavos: p.totalCentavos,
    freteCentavos: p.freteCentavos,
    cupomCodigo: p.cupomCodigo,
    clienteId: p.clienteId,
    contato: p.contato,
    endereco: end ? { cidade: end.cidade, uf: end.uf, cep: end.cep } : null,
    ip: p.ip,
    navegador: p.navegador,
    rastreio: p.rastreio,
    // o mesmo id do navegador (slug do produto), para a Meta e o GA4 casarem os itens
    itens: itens.map((i) => ({ id: i.slug ?? i.sku, nome: i.nome, marca: i.marca ?? "", precoCentavos: i.preco - Math.round(i.desconto / Math.max(1, i.qtd)), qtd: i.qtd })),
  };
}

async function registrarLog(servico: Destino, resultado: "ok" | "erro", mensagem: string, pedidoId: string, ms: number | null, quem = "sistema") {
  try {
    await db().insert(integracaoLog).values({ servico, operacao: "compra", resultado, mensagem: mensagem.slice(0, 300), pedidoId, ms, quem });
  } catch (e) {
    console.log(JSON.stringify({ nivel: "erro", evento: "rastreio.log_falhou", motivo: (e as Error).message }));
  }
  if (resultado === "erro") console.log(JSON.stringify({ nivel: "aviso", evento: `${servico}.compra_erro`, msg: mensagem.slice(0, 300) }));
}

export async function enviarConversao(pedidoId: string, destino: Destino, quem = "sistema"): Promise<{ ok: boolean }> {
  const [fila] = await db()
    .select()
    .from(conversaoEnvio)
    .where(and(eq(conversaoEnvio.pedidoId, pedidoId), eq(conversaoEnvio.destino, destino)))
    .limit(1);
  if (!fila) return { ok: false };
  if (fila.situacao === "enviado") return { ok: true };
  const agora = new Date();
  const marcar = (s: Partial<typeof conversaoEnvio.$inferInsert>) =>
    db()
      .update(conversaoEnvio)
      .set(s)
      .where(and(eq(conversaoEnvio.pedidoId, pedidoId), eq(conversaoEnvio.destino, destino)));
  const compra = await compraDoPedido(pedidoId);
  if (!compra) {
    await marcar({ situacao: "erro", ultimoErro: "pedido sem consentimento ou removido", proximaTentativa: null });
    return { ok: false };
  }
  const nome = destino === "meta" ? "Meta" : "GA4";
  const r = destino === "meta" ? await postarMeta(eventoMetaCompra(compra, process.env.APP_URL || "https://www.shopbike.com.br", configRastreio())) : await postarGa4(eventoGa4Compra(compra));
  const tentativas = fila.tentativas + 1;
  if (!r.ok) {
    await marcar({ situacao: "erro", tentativas, ultimoErro: `${nome} ${r.erro}`, proximaTentativa: r.tentarDeNovo ? proximaTentativaRastreio(tentativas, agora) : null });
    await registrarLog(destino, "erro", `Pedido #${compra.numero}: ${nome} ${r.erro}`, pedidoId, r.ms, quem);
    return { ok: false };
  }
  await marcar({ situacao: "enviado", tentativas, ultimoErro: null, enviadoEm: agora, proximaTentativa: null });
  await registrarLog(destino, "ok", `Pedido #${compra.numero}: compra enviada (${nome})`, pedidoId, r.ms, quem);
  return { ok: true };
}

let rodando = false;

/** A cada minuto. Sem Pixel + token da CAPI ou GA4 + api_secret, não faz nada. */
export async function rotinaRastreio(agora = new Date()) {
  if (rodando || !destinosLigados().length) return null;
  rodando = true;
  try {
    await enfileirarConversoes(agora);
    const vez = await db()
      .select({ pedidoId: conversaoEnvio.pedidoId, destino: conversaoEnvio.destino })
      .from(conversaoEnvio)
      .where(and(inArray(conversaoEnvio.situacao, ["pendente", "erro"]), lte(conversaoEnvio.proximaTentativa, ateAgora(agora))))
      .orderBy(asc(conversaoEnvio.criadoEm))
      .limit(40);
    let enviados = 0;
    for (const v of vez) if ((await enviarConversao(v.pedidoId, v.destino as Destino)).ok) enviados++;
    return { enviados, erros: vez.length - enviados };
  } finally {
    rodando = false;
  }
}

/** Situação de cada destino para a tela Integrações. */
export async function painelRastreio() {
  const c = configRastreio();
  const contagem = await db()
    .select({ destino: conversaoEnvio.destino, situacao: conversaoEnvio.situacao, n: sql<number>`count(*)`.mapWith(Number) })
    .from(conversaoEnvio)
    .groupBy(conversaoEnvio.destino, conversaoEnvio.situacao);
  const ultimo = async (servico: Destino) =>
    (
      await db()
        .select({ em: integracaoLog.criadoEm, resultado: integracaoLog.resultado, mensagem: integracaoLog.mensagem })
        .from(integracaoLog)
        .where(eq(integracaoLog.servico, servico))
        .orderBy(desc(integracaoLog.criadoEm))
        .limit(1)
    )[0] ?? null;
  const de = (d: Destino) => Object.fromEntries(contagem.filter((x) => x.destino === d).map((x) => [x.situacao, x.n])) as Record<string, number>;
  return {
    ga4: { navegador: Boolean(c.ga4Id), servidor: ga4ServidorLigado(c), fila: de("ga4"), ultimo: await ultimo("ga4") },
    meta: { navegador: Boolean(c.pixelId), servidor: metaServidorLigado(c), teste: Boolean(c.metaTeste), fila: de("meta"), ultimo: await ultimo("meta") },
  };
}
export type PainelRastreio = Awaited<ReturnType<typeof painelRastreio>>;
