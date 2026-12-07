/*
 * Antifraude no banco (Passo 20): regras e faixas, lista de bloqueio, rede de vínculos e análises.
 * A decisão (quais regras disparam, nota e faixa) é pura e fica em detectar.ts e nota.ts;
 * aqui só se levantam os fatos e se grava o resultado. O efeito no status do pedido fica no
 * módulo de pedidos (pedidos/repositorio.ts), que chama estas funções dentro da própria transação.
 */
import "server-only";
import { and, asc, desc, eq, gte, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { banco, schema } from "@/db";
import type { EnderecoPedido } from "@/db/schema";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { STATUS_VENDIDOS, type StatusPedido } from "@/modules/pedidos";
import { DIAS_CLIENTE_RECORRENTE, detectarSinais } from "./detectar";
import { calcularNota, CONFIG_RISCO_PADRAO, configValida, REGRAS_PADRAO, type ConfigRisco, type Faixa, type Motivo, type RegraRisco, type Sinal } from "./nota";
import { chaveEndereco, dadosDoPedido, normalizarDado, ROTULO_DADO, rotuloDado, TIPOS_DADO, type Dado, type TipoDado } from "./vinculos";

const { configuracao, regraRisco, bloqueio, vinculo, analiseRisco, pedido, cliente } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}
type Banco = ReturnType<typeof db>;
type Tx = Parameters<Parameters<Banco["transaction"]>[0]>[0];
export type Executor = Banco | Tx;
type Quem = Pick<UsuarioSessao, "id" | "nome">;

/** Pedido que ainda não saiu da loja: a nota dele ainda pode mudar o que acontece. */
export const STATUS_ANTES_DO_ENVIO: StatusPedido[] = ["aguardando_pagamento", "em_analise", "pago", "em_separacao", "faturado", "autorizado"];

/* ================================================================ regras e faixas */

export type RegrasRisco = { regras: RegraRisco[]; config: ConfigRisco };

/** Regras do código com o que o painel mudou por cima (peso, liga/desliga, parâmetro). */
export async function carregarRegras(ex: Executor = db()): Promise<RegrasRisco> {
  const [linhas, [cfg]] = await Promise.all([ex.select().from(regraRisco), ex.select().from(configuracao).where(eq(configuracao.chave, "antifraude")).limit(1)]);
  const porCodigo = new Map(linhas.map((l) => [l.codigo, l]));
  const regras = REGRAS_PADRAO.map((r) => {
    const l = porCodigo.get(r.codigo);
    return l ? { ...r, peso: l.peso, ativa: l.ativa, parametro: r.parametro === undefined ? undefined : (l.parametro ?? r.parametro) } : r;
  });
  const c = { ...CONFIG_RISCO_PADRAO, ...((cfg?.valor as Partial<ConfigRisco>) ?? {}) };
  return { regras, config: configValida(c) ? CONFIG_RISCO_PADRAO : c };
}

export type EntradaRegras = { regras: { codigo: string; peso: number; ativa: boolean; parametro?: number | null }[]; config: ConfigRisco };

/** Salva pesos, liga/desliga e faixas (auditado com o antes e o depois) e recalcula as notas abertas. */
export async function salvarRegras(e: EntradaRegras, u: Quem, ctx: Contexto): Promise<{ ok: true; recalculados: number } | { ok: false; erro: string }> {
  const erroCfg = configValida(e.config);
  if (erroCfg) return { ok: false, erro: erroCfg };
  const conhecidas = new Map(REGRAS_PADRAO.map((r) => [r.codigo, r]));
  for (const r of e.regras) {
    if (!conhecidas.has(r.codigo)) return { ok: false, erro: "Regra desconhecida." };
    if (!Number.isInteger(r.peso) || r.peso < -100 || r.peso > 100) return { ok: false, erro: `Peso de "${conhecidas.get(r.codigo)!.descricao}" precisa ser inteiro entre -100 e 100.` };
    if (r.parametro != null && (!Number.isInteger(r.parametro) || r.parametro < 0)) return { ok: false, erro: "Valor da regra inválido." };
  }
  const antes = await carregarRegras();
  const mudancas: string[] = [];
  await db().transaction(async (tx) => {
    for (const r of e.regras) {
      const a = antes.regras.find((x) => x.codigo === r.codigo)!;
      const parametro = a.parametro === undefined ? null : (r.parametro ?? a.parametro ?? null);
      if (a.peso === r.peso && a.ativa === r.ativa && (a.parametro ?? null) === parametro) continue;
      const d: string[] = [];
      if (a.ativa !== r.ativa) d.push(r.ativa ? "ligada" : "desligada");
      if (a.peso !== r.peso) d.push(`peso ${a.peso} → ${r.peso}`);
      if ((a.parametro ?? null) !== parametro) d.push(`valor ${a.parametro} → ${parametro}`);
      mudancas.push(`${a.descricao}: ${d.join(", ")}`);
      await tx
        .insert(regraRisco)
        .values({ codigo: r.codigo, descricao: a.descricao, peso: r.peso, ativa: r.ativa, parametro, ordem: REGRAS_PADRAO.findIndex((x) => x.codigo === r.codigo), atualizadoPor: u.nome })
        .onConflictDoUpdate({ target: regraRisco.codigo, set: { peso: r.peso, ativa: r.ativa, parametro, atualizadoEm: new Date(), atualizadoPor: u.nome } });
    }
    const c = e.config;
    if (c.base !== antes.config.base || c.aprova !== antes.config.aprova || c.revisao !== antes.config.revisao) {
      mudancas.push(`faixas: base ${antes.config.base} → ${c.base}, aprova até ${antes.config.aprova} → ${c.aprova}, revisão até ${antes.config.revisao} → ${c.revisao}`);
      await tx
        .insert(configuracao)
        .values({ chave: "antifraude", valor: c, atualizadoPor: u.nome })
        .onConflictDoUpdate({ target: configuracao.chave, set: { valor: c, atualizadoEm: new Date(), atualizadoPor: u.nome } });
    }
  });
  if (!mudancas.length) return { ok: true, recalculados: 0 };
  await registrar({ categoria: "acao", acao: "antifraude.regras", descricao: `Alterou as regras do antifraude: ${mudancas.join("; ")}`, usuario: u, alvo: "Regras do antifraude", detalhe: { antes, depois: e }, ip: ctx.ip });
  const recalculados = await recalcularNotas(u.nome);
  return { ok: true, recalculados };
}

/**
 * Peso ou faixa mudou: refaz a nota dos pedidos que ainda não saíram da loja a partir dos sinais
 * guardados (sem detectar de novo). Só muda a nota; o que acontece com o pedido é decidido no
 * próximo passo dele (pagamento, revisão, expedição).
 */
export async function recalcularNotas(quem: string): Promise<number> {
  const { regras, config } = await carregarRegras();
  const ultimas = await db()
    .selectDistinctOn([analiseRisco.pedidoId], { pedidoId: analiseRisco.pedidoId, sinais: analiseRisco.sinais, nota: pedido.notaRisco, faixa: pedido.faixaRisco })
    .from(analiseRisco)
    .innerJoin(pedido, eq(pedido.id, analiseRisco.pedidoId))
    .where(inArray(pedido.status, [...STATUS_ANTES_DO_ENVIO, "bloqueado"]))
    .orderBy(analiseRisco.pedidoId, desc(analiseRisco.criadoEm));
  let n = 0;
  for (const u of ultimas) {
    const r = calcularNota(u.sinais, regras, config);
    if (r.nota === u.nota && r.faixa === u.faixa) continue;
    await gravarAnalise(db(), u.pedidoId, "regras", { sinais: u.sinais, ...r }, null, quem);
    n++;
  }
  return n;
}

/* ================================================================ análise */

export type EntradaAnalise = {
  /** ao reanalisar: o próprio pedido não conta como "compra anterior" nem como "outro CPF" */
  pedidoId?: string;
  documento: string;
  nome: string;
  email: string;
  whatsapp: string;
  entrega: EnderecoPedido | null;
  cobranca: EnderecoPedido | null;
  aparelho?: string | null;
  totalCentavos: number;
};

export type ResultadoAnalise = { sinais: Sinal[]; nota: number; faixa: Faixa; motivos: Motivo[]; dados: Dado[]; ms: number };

/** Levanta os fatos no banco e calcula a nota. Roda dentro da transação do pedido. */
export async function analisar(ex: Executor, e: EntradaAnalise, rr?: RegrasRisco): Promise<ResultadoAnalise> {
  const inicio = performance.now();
  const { regras, config } = rr ?? (await carregarRegras(ex));
  const dados = dadosDoPedido(e);
  const outroPedido = e.pedidoId ? ne(vinculo.pedidoId, e.pedidoId) : undefined;

  const naLista = dados.length
    ? await ex
        .select({ tipo: bloqueio.tipo, valor: bloqueio.valor, motivo: bloqueio.motivo })
        .from(bloqueio)
        .where(or(...dados.map((d) => and(eq(bloqueio.tipo, d.tipo), eq(bloqueio.valor, d.valor)))))
    : [];

  const chaveEntrega = e.entrega ? chaveEndereco(e.entrega) : null;
  const [{ outros }] = chaveEntrega
    ? await ex
        .select({ outros: sql<number>`count(distinct ${vinculo.documento})::int` })
        .from(vinculo)
        .where(and(eq(vinculo.tipo, "endereco"), eq(vinculo.valor, chaveEntrega), ne(vinculo.documento, e.documento), outroPedido))
    : [{ outros: 0 }];

  const corte = new Date(Date.now() - DIAS_CLIENTE_RECORRENTE * 86_400_000);
  const [compras] = await ex
    .select({
      pagas: sql<number>`count(*)::int`,
      antigas: sql<number>`(count(*) filter (where ${pedido.pagoEm} < ${corte.toISOString()}::timestamptz))::int`,
    })
    .from(pedido)
    .innerJoin(cliente, eq(cliente.id, pedido.clienteId))
    .where(and(eq(cliente.documento, e.documento), inArray(pedido.status, STATUS_VENDIDOS), e.pedidoId ? ne(pedido.id, e.pedidoId) : undefined));

  const sinais = detectarSinais(
    {
      nome: e.nome,
      email: e.email,
      totalCentavos: e.totalCentavos,
      bloqueados: naLista.map((b) => ({ tipo: b.tipo as TipoDado, valor: b.valor, motivo: b.motivo || null })),
      outrosDocumentosNoEndereco: outros,
      comprasPagas: compras.pagas,
      comprasPagasAntigas: compras.antigas,
    },
    regras,
  );
  const r = calcularNota(sinais, regras, config);
  return { sinais, ...r, dados, ms: Math.round(performance.now() - inicio) };
}

/** Grava a análise e a última nota no pedido. */
export async function gravarAnalise(ex: Executor, pedidoId: string, momento: "checkout" | "pagamento" | "regras" | "bloqueio", r: Pick<ResultadoAnalise, "sinais" | "nota" | "faixa" | "motivos">, ms: number | null, quem = "sistema") {
  await ex.insert(analiseRisco).values({ pedidoId, momento, nota: r.nota, faixa: r.faixa, sinais: r.sinais, motivos: r.motivos, ms, quem });
  await ex.update(pedido).set({ notaRisco: r.nota, faixaRisco: r.faixa }).where(eq(pedido.id, pedidoId));
}

export async function registrarVinculos(ex: Executor, pedidoId: string, documento: string, dados: Dado[]) {
  if (dados.length) await ex.insert(vinculo).values(dados.map((d) => ({ pedidoId, documento, tipo: d.tipo, valor: d.valor }))).onConflictDoNothing();
}

/** Dados de um pedido já gravado, para analisar de novo (aparelho vem dos vínculos). */
export async function entradaDoPedido(ex: Executor, pedidoId: string): Promise<EntradaAnalise | null> {
  const [p] = await ex.select().from(pedido).where(eq(pedido.id, pedidoId)).limit(1);
  if (!p) return null;
  const [ap] = await ex
    .select({ valor: vinculo.valor })
    .from(vinculo)
    .where(and(eq(vinculo.pedidoId, pedidoId), eq(vinculo.tipo, "aparelho")))
    .limit(1);
  return {
    pedidoId,
    documento: p.contato.documento,
    nome: p.contato.nome,
    email: p.contato.email,
    whatsapp: p.contato.whatsapp,
    entrega: p.entrega,
    cobranca: p.cobranca,
    aparelho: ap?.valor ?? null,
    totalCentavos: p.totalCentavos,
  };
}

/** Pedidos que ainda não saíram e usam algum destes dados. */
export async function pedidosComDado(dados: Dado[], status: StatusPedido[] = STATUS_ANTES_DO_ENVIO): Promise<string[]> {
  if (!dados.length) return [];
  const linhas = await db()
    .selectDistinct({ id: vinculo.pedidoId })
    .from(vinculo)
    .innerJoin(pedido, eq(pedido.id, vinculo.pedidoId))
    .where(and(inArray(pedido.status, status), or(...dados.map((d) => and(eq(vinculo.tipo, d.tipo), eq(vinculo.valor, d.valor))))));
  return linhas.map((l) => l.id);
}

/* ================================================================ lista de bloqueio */

export type BloqueioLista = Awaited<ReturnType<typeof listarBloqueios>>[number];

export async function listarBloqueios(busca = "") {
  const b = busca.trim().toLowerCase().slice(0, 80);
  const linhas = await db()
    .select({
      id: bloqueio.id,
      tipo: bloqueio.tipo,
      valor: bloqueio.valor,
      motivo: bloqueio.motivo,
      origem: bloqueio.origem,
      quem: bloqueio.usuarioNome,
      criadoEm: bloqueio.criadoEm,
      pedidoNumero: pedido.numero,
    })
    .from(bloqueio)
    .leftJoin(pedido, eq(pedido.id, bloqueio.pedidoId))
    .orderBy(desc(bloqueio.criadoEm))
    .limit(500);
  const digitos = b.replace(/\D/g, "");
  return linhas
    .map((l) => ({ ...l, tipo: l.tipo as TipoDado, rotulo: rotuloDado(l.tipo as TipoDado, l.valor) }))
    .filter((l) => !b || l.rotulo.toLowerCase().includes(b) || l.valor.includes(b) || l.motivo.toLowerCase().includes(b) || (digitos.length >= 3 && l.valor.includes(digitos)));
}

export type EntradaBloqueio = { tipo: TipoDado; valor: string; motivo: string; pedidoId?: string | null; origem?: "manual" | "pedido" | "chargeback" };

/** Inclui um dado na lista (auditado). Devolve a chave para reanalisar os pedidos ligados. */
export async function adicionarBloqueio(e: EntradaBloqueio, u: Quem, ctx: Contexto): Promise<{ ok: true; dado: Dado } | { ok: false; erro: string }> {
  if (!TIPOS_DADO.includes(e.tipo)) return { ok: false, erro: "Tipo inválido." };
  const valor = normalizarDado(e.tipo, e.valor);
  if (!valor) return { ok: false, erro: `${ROTULO_DADO[e.tipo]} inválido.` };
  const motivo = e.motivo.trim().slice(0, 200);
  if (motivo.length < 3) return { ok: false, erro: "Escreva o motivo do bloqueio." };
  const [novo] = await db()
    .insert(bloqueio)
    .values({ tipo: e.tipo, valor, motivo, origem: e.origem ?? (e.pedidoId ? "pedido" : "manual"), pedidoId: e.pedidoId ?? null, usuarioId: u.id, usuarioNome: u.nome })
    .onConflictDoNothing()
    .returning({ id: bloqueio.id });
  if (!novo) return { ok: false, erro: "Este dado já está na lista." };
  await registrar({
    categoria: "acao",
    acao: "antifraude.bloqueio_incluido",
    descricao: `Incluiu na lista de bloqueio: ${ROTULO_DADO[e.tipo]} ${rotuloDado(e.tipo, valor)} (${motivo})`,
    usuario: u,
    alvo: `bloqueio:${novo.id}`,
    ip: ctx.ip,
  });
  return { ok: true, dado: { tipo: e.tipo, valor } };
}

export async function removerBloqueio(id: string, u: Quem, ctx: Contexto): Promise<{ ok: true; dado: Dado } | { ok: false; erro: string }> {
  const [b] = await db().delete(bloqueio).where(eq(bloqueio.id, id)).returning();
  if (!b) return { ok: false, erro: "Item não encontrado." };
  const tipo = b.tipo as TipoDado;
  await registrar({
    categoria: "acao",
    acao: "antifraude.bloqueio_removido",
    descricao: `Tirou da lista de bloqueio: ${ROTULO_DADO[tipo]} ${rotuloDado(tipo, b.valor)} (incluído por ${b.usuarioNome ?? "sistema"}: ${b.motivo})`,
    usuario: u,
    alvo: `bloqueio:${b.id}`,
    detalhe: { tipo, motivo: b.motivo, origem: b.origem, incluidoEm: b.criadoEm },
    ip: ctx.ip,
  });
  return { ok: true, dado: { tipo, valor: b.valor } };
}

/* ================================================================ fila e detalhe */

export type ItemFila = Awaited<ReturnType<typeof listarFila>>[number];

/**
 * Pedidos que pedem olho humano: pagos e retidos (em análise), aguardando pagamento com nota de
 * revisão ou bloqueio, e os bloqueados no checkout nos últimos 30 dias. Mais antigo primeiro.
 */
export async function listarFila() {
  const desde = new Date(Date.now() - 30 * 86_400_000);
  const cond: SQL = or(
    eq(pedido.status, "em_analise"),
    and(eq(pedido.status, "aguardando_pagamento"), inArray(pedido.faixaRisco, ["revisao", "bloqueia"])),
    and(eq(pedido.status, "bloqueado"), gte(pedido.criadoEm, desde)),
  )!;
  return db()
    .select({
      id: pedido.id,
      numero: pedido.numero,
      nome: sql<string>`${pedido.contato}->>'nome'`,
      status: pedido.status,
      nota: pedido.notaRisco,
      faixa: pedido.faixaRisco,
      totalCentavos: pedido.totalCentavos,
      formaPagamento: pedido.formaPagamento,
      criadoEm: pedido.criadoEm,
    })
    .from(pedido)
    .where(cond)
    .orderBy(asc(pedido.criadoEm))
    .limit(300);
}

export async function resumoAntifraude() {
  const desde = new Date(Date.now() - 30 * 86_400_000);
  const [r] = await db()
    .select({
      emAnalise: sql<number>`(count(*) filter (where ${pedido.status} = 'em_analise' or (${pedido.status} = 'aguardando_pagamento' and ${pedido.faixaRisco} in ('revisao', 'bloqueia'))))::int`,
      bloqueados: sql<number>`(count(*) filter (where ${pedido.status} = 'bloqueado' and ${pedido.criadoEm} >= ${desde.toISOString()}::timestamptz))::int`,
      valorBarrado: sql<number>`coalesce(sum(${pedido.totalCentavos}) filter (where ${pedido.status} = 'bloqueado' and ${pedido.criadoEm} >= ${desde.toISOString()}::timestamptz), 0)::int`,
      analisados: sql<number>`(count(*) filter (where ${pedido.notaRisco} is not null and ${pedido.criadoEm} >= ${desde.toISOString()}::timestamptz))::int`,
      aprovadosAuto: sql<number>`(count(*) filter (where ${pedido.faixaRisco} = 'aprova' and ${pedido.criadoEm} >= ${desde.toISOString()}::timestamptz))::int`,
    })
    .from(pedido);
  return r;
}

export type RiscoDoPedido = NonNullable<Awaited<ReturnType<typeof riscoDoPedido>>>;

/** Nota, motivos, histórico de análises e os dados do pedido com o que está ligado a cada um. */
export async function riscoDoPedido(pedidoId: string) {
  const [p] = await db().select({ id: pedido.id, nota: pedido.notaRisco, faixa: pedido.faixaRisco }).from(pedido).where(eq(pedido.id, pedidoId)).limit(1);
  if (!p) return null;
  const analises = await db()
    .select({ momento: analiseRisco.momento, nota: analiseRisco.nota, faixa: analiseRisco.faixa, motivos: analiseRisco.motivos, quem: analiseRisco.quem, ms: analiseRisco.ms, criadoEm: analiseRisco.criadoEm })
    .from(analiseRisco)
    .where(eq(analiseRisco.pedidoId, pedidoId))
    .orderBy(desc(analiseRisco.criadoEm))
    .limit(20);
  const meus = await db().select({ tipo: vinculo.tipo, valor: vinculo.valor, documento: vinculo.documento }).from(vinculo).where(eq(vinculo.pedidoId, pedidoId));
  const ligacoes = meus.length
    ? await db()
        .select({
          tipo: vinculo.tipo,
          valor: vinculo.valor,
          documento: vinculo.documento,
          pedidoId: pedido.id,
          numero: pedido.numero,
          status: pedido.status,
          nome: sql<string>`${pedido.contato}->>'nome'`,
          nota: pedido.notaRisco,
          criadoEm: pedido.criadoEm,
        })
        .from(vinculo)
        .innerJoin(pedido, eq(pedido.id, vinculo.pedidoId))
        .where(and(ne(vinculo.pedidoId, pedidoId), or(...meus.map((d) => and(eq(vinculo.tipo, d.tipo), eq(vinculo.valor, d.valor))))))
        .orderBy(desc(pedido.criadoEm))
        .limit(200)
    : [];
  const naLista = meus.length
    ? await db()
        .select({ tipo: bloqueio.tipo, valor: bloqueio.valor, motivo: bloqueio.motivo, quem: bloqueio.usuarioNome, criadoEm: bloqueio.criadoEm })
        .from(bloqueio)
        .where(or(...meus.map((d) => and(eq(bloqueio.tipo, d.tipo), eq(bloqueio.valor, d.valor)))))
    : [];
  const ordem = (t: string) => TIPOS_DADO.indexOf(t as TipoDado);
  const dados = [...meus]
    .sort((a, b) => ordem(a.tipo) - ordem(b.tipo))
    .map((d) => {
      const outros = ligacoes.filter((l) => l.tipo === d.tipo && l.valor === d.valor);
      const bl = naLista.find((b) => b.tipo === d.tipo && b.valor === d.valor);
      return {
        tipo: d.tipo as TipoDado,
        valor: d.valor,
        rotulo: rotuloDado(d.tipo as TipoDado, d.valor),
        bloqueio: bl ? { motivo: bl.motivo, quem: bl.quem, criadoEm: bl.criadoEm } : null,
        outrosDocumentos: new Set(outros.filter((o) => o.documento !== d.documento).map((o) => o.documento)).size,
        pedidos: outros.slice(0, 5).map((o) => ({ id: o.pedidoId, numero: o.numero, status: o.status as StatusPedido, nome: o.nome, nota: o.nota, mesmoDocumento: o.documento === d.documento })),
        totalPedidos: outros.length,
      };
    });
  return { nota: p.nota, faixa: p.faixa as Faixa | null, analises, dados };
}
