/*
 * Integração com a Bruning no banco (Passo 11). Quem chama é a loja (API da própria Bruning):
 * - produtos: lê a lista inteira de tempos em tempos e aplica preço, estoque, ativo e custo; grade
 *   nova vira produto em rascunho para a equipe completar (fotos, descrição, categoria);
 * - vendas: pedido pago (já aprovado no antifraude) entra na fila e é enviado; depois a loja consulta
 *   a situação até a nota ser emitida, quando o pedido passa a "Faturado".
 * Cada chamada vai para integracao_log (sem token nem dado pessoal). As regras puras estão em
 * produtos.ts e venda.ts. Documentação: docs/bruning/.
 */
import "server-only";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar, registrarVarios, type Registro } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { aoMudarProdutos } from "@/modules/busca/repositorio";
import { aplicarCategoriasDosGrupos } from "@/modules/catalogo/grupos-bruning-repositorio";
import { dadosDoCadastro, notaCadastro } from "@/modules/catalogo/qualidade";
import { gerarSlug } from "@/modules/catalogo/regras";
import { STATUS_VENDIDOS } from "@/modules/pedidos";
import { buscarProdutos, configBruning, consultarVendaDoSite, ErroBruning, postarVenda, semToken } from "./cliente";
import { CODIGO_PRODUTO_ERP, lerItem, nomeDaGrade, planejar, SKU_ERP, type ItemErp, type PlanoSincronizacao } from "./produtos";
import { lerRespostaEnvio, lerVendas, montarVenda, montarVendaTeste, proximaTentativa, type DadosVendaTeste, type SituacaoErp, type VendaBruning, type VendaConsultada } from "./venda";

const { produto, variacao, marca, slugAntigoProduto, pedido, pedidoItem, pedidoHistorico, erpVenda, integracaoLog } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}
type Quem = Pick<UsuarioSessao, "id" | "nome">;
const reaisTexto = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Pedido nestes status já baixou o estoque na loja e vai (ou já foi) para a Bruning. */
const STATUS_PARA_ERP = ["pago", "em_separacao"] as const;

/* ---------------------------------------------------------------- log */

type EntradaLog = { operacao: "produtos" | "venda" | "consulta"; resultado: "ok" | "aviso" | "erro"; mensagem: string; pedidoId?: string | null; detalhe?: Record<string, unknown>; ms?: number | null; quem?: string };

async function registrarLog(e: EntradaLog) {
  try {
    await db()
      .insert(integracaoLog)
      .values({ servico: "bruning", operacao: e.operacao, resultado: e.resultado, mensagem: semToken(e.mensagem), pedidoId: e.pedidoId ?? null, detalhe: e.detalhe ?? null, ms: e.ms ?? null, quem: e.quem ?? "sistema" });
  } catch (err) {
    console.log(JSON.stringify({ nivel: "erro", evento: "bruning.log_falhou", motivo: (err as Error).message }));
  }
  if (e.resultado === "erro") console.log(JSON.stringify({ nivel: "aviso", evento: `bruning.${e.operacao}_erro`, msg: semToken(e.mensagem) }));
}

const mensagemDe = (e: unknown) => semToken(e instanceof Error ? e.message : String(e));

/* ---------------------------------------------------------------- produtos */

export type ResumoSincronizacao = { lidos: number; invalidos: number; atualizados: number; precos: number; criados: number; novasVariacoes: number; semEstoque: number; avisos: string[] };

let sincronizando = false;

/**
 * Lê todos os produtos da Bruning e aplica o plano. Uma de cada vez (se já estiver rodando, sai).
 * Devolve o resumo; erro de rede ou formato vai para o log e volta como { ok: false }.
 */
export async function sincronizarProdutos(quem = "sistema"): Promise<({ ok: true } & ResumoSincronizacao) | { ok: false; erro: string }> {
  if (sincronizando) return { ok: false, erro: "Já existe uma sincronização em andamento." };
  sincronizando = true;
  const inicio = Date.now();
  try {
    const cfg = configBruning();
    const { itens: crus, paginas } = await buscarProdutos();
    const itens: ItemErp[] = [];
    let invalidos = 0;
    for (const c of crus) {
      const r = lerItem(c);
      if (r.ok) itens.push(r.item);
      else invalidos++;
    }
    const [variacoesAtuais, produtosAtuais, vendidos] = await Promise.all([
      db()
        .select({ id: variacao.id, codigoErp: variacao.codigoErp, produtoId: variacao.produtoId, estoque: variacao.estoque, reservado: variacao.reservado, ativo: variacao.ativo, custoCentavos: variacao.custoCentavos })
        .from(variacao)
        .where(isNotNull(variacao.codigoErp)),
      db().select({ id: produto.id, codigoErp: produto.codigoErp, nome: produto.nome, precoCentavos: produto.precoCentavos }).from(produto).where(isNotNull(produto.codigoErp)),
      vendidoForaDoErp(),
    ]);
    const plano = planejar(
      itens,
      { variacoes: variacoesAtuais.map((v) => ({ ...v, codigoErp: v.codigoErp! })), produtos: produtosAtuais.map((p) => ({ ...p, codigoErp: p.codigoErp! })) },
      { tabela: cfg.tabela, vendidoForaDoErp: vendidos },
    );
    const aplicado = await aplicarPlano(plano);
    // produto novo já entra com a categoria do grupo da Bruning, se a equipe ligou o grupo
    if (aplicado.criados.length) await aplicarCategoriasDosGrupos().catch((e) => aplicado.avisos.push(`Categorias pelos grupos não aplicadas: ${mensagemDe(e).slice(0, 120)}`));
    const resumo: ResumoSincronizacao = {
      lidos: itens.length,
      invalidos,
      atualizados: plano.variacoes.length,
      precos: plano.precos.length,
      criados: plano.novosProdutos.length,
      semEstoque: plano.semEstoque,
      novasVariacoes: plano.novasVariacoes.length + plano.novosProdutos.reduce((s, p) => s + p.itens.length, 0),
      avisos: [...plano.avisos, ...aplicado.avisos].slice(0, 50),
    };
    const nomes = new Map(produtosAtuais.map((p) => [p.id, p.nome]));
    // preço é ação sensível: vai para a auditoria e para o histórico de cada produto
    const registros: Registro[] = [
      ...plano.precos.map((p) => ({ categoria: "acao" as const, acao: "produto.preco_erp", descricao: `Bruning mudou o preço de ${nomes.get(p.produtoId) ?? "produto"}: ${reaisTexto(p.antes)} → ${reaisTexto(p.precoCentavos)}`, alvo: nomes.get(p.produtoId), detalhe: { produtoId: p.produtoId } })),
      ...aplicado.criados.map((c) => ({ categoria: "acao" as const, acao: "produto.criado_erp", descricao: `Produto ${c.nome} criado pela Bruning (rascunho, ${c.variacoes} variação(ões))`, alvo: c.nome, detalhe: { produtoId: c.id } })),
    ];
    await registrarVarios(registros);
    const mudados = [...new Set([...plano.variacoes.map((v) => v.produtoId), ...plano.precos.map((p) => p.produtoId), ...plano.novasVariacoes.map((v) => v.produtoId)])];
    if (mudados.length) await aoMudarProdutos(mudados);
    const partes = [`${resumo.lidos} itens lidos${paginas > 1 ? ` em ${paginas} páginas` : ""}`, `${resumo.atualizados} variações atualizadas`, `${resumo.precos} preços`, `${resumo.criados} produtos novos`];
    if (resumo.semEstoque) partes.push(`${resumo.semEstoque} grades sem estoque aguardando`);
    if (invalidos) partes.push(`${invalidos} itens ignorados (sem id)`);
    await registrarLog({ operacao: "produtos", resultado: resumo.avisos.length || invalidos ? "aviso" : "ok", mensagem: partes.join(", "), detalhe: { ...resumo, tabela: cfg.tabela }, ms: Date.now() - inicio, quem });
    return { ok: true, ...resumo };
  } catch (e) {
    const erro = mensagemDe(e);
    await registrarLog({ operacao: "produtos", resultado: "erro", mensagem: erro, ms: Date.now() - inicio, quem });
    return { ok: false, erro };
  } finally {
    sincronizando = false;
  }
}

/**
 * Unidades já vendidas na loja (estoque baixado aqui) que a Bruning ainda conta no estoque, por variação.
 * A Bruning só baixa o estoque quando a venda é finalizada no JOB (EMITIDA; resposta de 17/12/2026):
 * até lá, a quantidade do GET /produtos ainda inclui a peça. Então descontamos:
 * - pedido pago/em separação que ainda não foi para a Bruning (fora da fila, pendente ou com erro);
 * - pedido que já foi e ainda não foi finalizado lá (enviado), em qualquer status de venda da loja.
 * Venda cancelada na Bruning não baixou nada lá e não entra (o pedido fica para decisão humana).
 */
async function vendidoForaDoErp(): Promise<Map<string, number>> {
  const linhas = await db()
    .select({ variacaoId: pedidoItem.variacaoId, qtd: sql<number>`sum(${pedidoItem.qtd})::int` })
    .from(pedidoItem)
    .innerJoin(pedido, eq(pedido.id, pedidoItem.pedidoId))
    .leftJoin(erpVenda, eq(erpVenda.pedidoId, pedido.id))
    .where(
      and(
        isNotNull(pedidoItem.variacaoId),
        or(
          and(inArray(pedido.status, [...STATUS_PARA_ERP]), or(isNull(erpVenda.pedidoId), inArray(erpVenda.situacao, ["pendente", "erro"]))),
          and(inArray(pedido.status, [...STATUS_VENDIDOS]), eq(erpVenda.situacao, "enviado")),
        ),
      ),
    )
    .groupBy(pedidoItem.variacaoId);
  return new Map(linhas.map((l) => [l.variacaoId!, l.qtd]));
}

async function aplicarPlano(plano: PlanoSincronizacao): Promise<{ criados: { id: string; nome: string; variacoes: number }[]; avisos: string[] }> {
  const avisos: string[] = [];
  const agora = new Date();
  // estoque, ativo e custo: em lotes, cada lote numa transação
  for (let i = 0; i < plano.variacoes.length; i += 200) {
    const lote = plano.variacoes.slice(i, i + 200);
    await db().transaction(async (tx) => {
      for (const v of lote) await tx.update(variacao).set({ estoque: v.estoque, ativo: v.ativo, custoCentavos: v.custoCentavos }).where(eq(variacao.id, v.id));
    });
  }
  for (const p of plano.precos) await db().update(produto).set({ precoCentavos: p.precoCentavos, atualizadoEm: agora }).where(eq(produto.id, p.produtoId));

  // variação nova em produto que já existe
  for (const n of plano.novasVariacoes) {
    try {
      await db().insert(variacao).values(dadosVariacao(n.item, n.produtoId, 999));
    } catch (e) {
      avisos.push(`Item ${n.item.id} da Bruning não entrou: ${conflito(e)}`);
    }
  }

  // grade nova: produto em rascunho
  const criados: { id: string; nome: string; variacoes: number }[] = [];
  if (plano.novosProdutos.length) {
    const marcas = new Map((await db().select({ id: marca.id, nome: marca.nome }).from(marca)).map((m) => [m.nome.toLocaleLowerCase("pt-BR"), m.id]));
    for (const n of plano.novosProdutos) {
      try {
        const criado = await criarProduto(n.chave, n.itens, n.precoCentavos, marcas);
        criados.push(criado);
      } catch (e) {
        avisos.push(`Grade ${n.chave} ("${n.itens[0].nome}") não entrou: ${conflito(e)}`);
      }
    }
  }
  return { criados, avisos };
}

function conflito(e: unknown) {
  const c = e as { code?: string; constraint_name?: string; cause?: { code?: string; constraint_name?: string } };
  const nome = c.constraint_name ?? c.cause?.constraint_name ?? "";
  if ((c.code ?? c.cause?.code) === "23505") return nome.includes("sku") ? "o SKU já existe em outro produto da loja." : nome.includes("codigo") ? "o código já existe em outro produto da loja." : "registro repetido.";
  return mensagemDe(e).slice(0, 160);
}

function dadosVariacao(i: ItemErp, produtoId: string, ordem: number) {
  return { produtoId, sku: SKU_ERP(i.id), ean: i.ean, codigoErp: i.id, tamanho: i.tamanho, cor: i.cor, ativo: i.ativo, estoque: i.quantidade, custoCentavos: i.custoCentavos, ordem };
}

async function slugLivre(base: string): Promise<string> {
  const raiz = (gerarSlug(base) || "produto").slice(0, 80);
  for (let n = 1; n < 50; n++) {
    const s = n === 1 ? raiz : `${raiz}-${n}`;
    const [p] = await db().select({ id: produto.id }).from(produto).where(eq(produto.slug, s)).limit(1);
    const [a] = await db().select({ slug: slugAntigoProduto.slug }).from(slugAntigoProduto).where(eq(slugAntigoProduto.slug, s)).limit(1);
    if (!p && !a) return s;
  }
  return `${raiz}-${Date.now().toString(36)}`;
}

async function criarProduto(chave: string, itens: ItemErp[], precoCentavos: number, marcas: Map<string, string>) {
  const base = itens[0];
  const nome = nomeDaGrade(itens);
  let marcaId: string | null = null;
  if (base.marca) {
    const k = base.marca.toLocaleLowerCase("pt-BR");
    marcaId = marcas.get(k) ?? null;
    if (!marcaId) {
      const [m] = await db()
        .insert(marca)
        .values({ nome: base.marca, slug: await slugMarca(base.marca) })
        .onConflictDoNothing()
        .returning({ id: marca.id });
      marcaId = m?.id ?? (await db().select({ id: marca.id }).from(marca).where(eq(marca.nome, base.marca)).limit(1))[0]?.id ?? null;
      if (marcaId) marcas.set(k, marcaId);
    }
  }
  const slug = await slugLivre(nome);
  return db().transaction(async (tx) => {
    const [p] = await tx
      .insert(produto)
      .values({
        codigo: CODIGO_PRODUTO_ERP(chave),
        codigoErp: chave,
        nome,
        slug,
        marcaId,
        status: "rascunho",
        descricao: base.descricao,
        precoCentavos,
        pesoGramas: base.pesoGramas,
        alturaCm: base.alturaCm,
        larguraCm: base.larguraCm,
        comprimentoCm: base.comprimentoCm,
        erpDados: { grupo: base.grupo, subgrupo: base.subgrupo, marca: base.marca, referencia: base.referencia, unidade: base.unidade },
        notaCadastro: notaCadastro(dadosDoCadastro({ fotos: 0, videoUrl: null, descricao: base.descricao, ficha: [], seoDescricao: "" })),
      })
      .returning({ id: produto.id });
    await tx.insert(variacao).values(itens.map((i, ordem) => dadosVariacao(i, p.id, ordem)));
    return { id: p.id, nome, variacoes: itens.length };
  });
}

async function slugMarca(nome: string) {
  const raiz = gerarSlug(nome) || "marca";
  for (let n = 1; n < 20; n++) {
    const s = n === 1 ? raiz : `${raiz}-${n}`;
    const [m] = await db().select({ id: marca.id }).from(marca).where(eq(marca.slug, s)).limit(1);
    if (!m) return s;
  }
  return `${raiz}-${Date.now().toString(36)}`;
}

/* ---------------------------------------------------------------- vendas */

/** Põe na fila os pedidos pagos que ainda não foram para a Bruning. */
export async function enfileirarVendas() {
  // colunas escritas com a tabela à mão: dentro de sql`` o Drizzle as escreveria sem ela
  const r = await db().execute(sql`
    insert into "erp_venda" ("pedido_id")
    select "pedido"."id" from "pedido"
    where "pedido"."status" in ('pago', 'em_separacao')
      and not exists (select 1 from "erp_venda" e where e."pedido_id" = "pedido"."id")
    on conflict do nothing`);
  return (r as unknown as { count?: number }).count ?? 0;
}

async function pedidoParaErp(pedidoId: string) {
  const [p] = await db().select().from(pedido).where(eq(pedido.id, pedidoId)).limit(1);
  if (!p) return null;
  const itens = await db()
    .select({ codigoErp: variacao.codigoErp, nome: pedidoItem.nome, variacaoTexto: pedidoItem.variacaoTexto, qtd: pedidoItem.qtd, precoUnitarioCentavos: pedidoItem.precoUnitarioCentavos, unidade: sql<string>`coalesce(${produto.erpDados}->>'unidade', 'UN')` })
    .from(pedidoItem)
    .leftJoin(variacao, eq(variacao.id, pedidoItem.variacaoId))
    .leftJoin(produto, eq(produto.id, pedidoItem.produtoId))
    .where(eq(pedidoItem.pedidoId, pedidoId))
    .orderBy(asc(pedidoItem.nome));
  return { p, itens };
}

async function marcar(pedidoId: string, s: Partial<typeof erpVenda.$inferInsert>) {
  await db()
    .update(erpVenda)
    .set({ ...s, atualizadoEm: new Date() })
    .where(eq(erpVenda.pedidoId, pedidoId));
}

/**
 * Envia um pedido. Antes de mandar, procura pelo número do site: se a venda já estiver lá (envio
 * anterior que caiu no meio), só registra. Nunca manda duas vezes de propósito.
 */
export async function enviarVenda(pedidoId: string, quem = "sistema"): Promise<{ ok: true; situacao: SituacaoErp } | { ok: false; erro: string }> {
  const dados = await pedidoParaErp(pedidoId);
  if (!dados) return { ok: false, erro: "Pedido não encontrado." };
  const { p, itens } = dados;
  const [fila] = await db().select().from(erpVenda).where(eq(erpVenda.pedidoId, pedidoId)).limit(1);
  if (!fila) return { ok: false, erro: "Pedido fora da fila da Bruning." };
  if (fila.situacao !== "pendente" && fila.situacao !== "erro") return { ok: true, situacao: fila.situacao as SituacaoErp };
  const alvo = `Pedido #${p.numero}`;
  const inicio = Date.now();
  const falhou = async (erro: string, tentarDeNovo: boolean) => {
    const tentativas = fila.tentativas + 1;
    await marcar(pedidoId, { situacao: "erro", tentativas, ultimoErro: erro, proximaTentativa: tentarDeNovo ? proximaTentativa(tentativas, new Date()) : null });
    await registrarLog({ operacao: "venda", resultado: "erro", mensagem: `${alvo}: ${erro}`, pedidoId, ms: Date.now() - inicio, quem, detalhe: { tentativas } });
    return { ok: false as const, erro };
  };
  const cfg = configBruning();
  const m = montarVenda(
    {
      numero: p.numero,
      pagoEm: p.pagoEm ?? p.criadoEm,
      contato: p.contato,
      entrega: p.entrega,
      cobranca: p.cobranca,
      freteNome: p.freteNome,
      freteCentavos: p.freteCentavos,
      subtotalCentavos: p.subtotalCentavos,
      descontoCupomCentavos: p.descontoCupomCentavos,
      descontoPagamentoCentavos: p.descontoPagamentoCentavos,
      descontoVendedorCentavos: p.descontoVendedorCentavos,
      totalCentavos: p.totalCentavos,
      cupomCodigo: p.cupomCodigo,
      formaPagamento: p.formaPagamento as "pix" | "cartao",
      parcelas: p.parcelas,
      itens,
    },
    { idRepresentante: cfg.idRepresentante, formas: cfg.formas },
  );
  // sem código da Bruning não adianta tentar sozinho: precisa de alguém ligar o produto
  if (!m.ok) return falhou(m.erro, false);
  try {
    const ja = lerVendas((await consultarVendaDoSite(p.numero)).json)[0];
    if (ja) {
      await marcar(pedidoId, { situacao: "enviado", idVenda: ja.idVenda, enviadoEm: fila.enviadoEm ?? new Date(), ultimoErro: null, proximaTentativa: null, consultadoEm: null });
      await registrarLog({ operacao: "venda", resultado: "ok", mensagem: `${alvo} já estava na Bruning (venda ${ja.idVenda}); não foi enviado de novo`, pedidoId, ms: Date.now() - inicio, quem });
      return { ok: true, situacao: "enviado" };
    }
    const r = await postarVenda(m.venda);
    const lido = lerRespostaEnvio(r.status, r.texto);
    if (!lido.ok) return falhou(`a Bruning recusou: ${lido.mensagem}`, true);
    await marcar(pedidoId, { situacao: "enviado", enviadoEm: new Date(), tentativas: fila.tentativas + 1, ultimoErro: null, proximaTentativa: null, consultadoEm: null });
    await registrarLog({ operacao: "venda", resultado: "ok", mensagem: `${alvo} enviado (${lido.mensagem})`, pedidoId, ms: Date.now() - inicio, quem });
    return { ok: true, situacao: "enviado" };
  } catch (e) {
    return falhou(mensagemDe(e), true);
  }
}

let enviando = false;

/** Enfileira e envia o que está na vez (no máximo 20 por rodada). */
export async function enviarVendasPendentes(agora = new Date()) {
  if (enviando || !configBruning().enviarPedidos) return { enviados: 0, erros: 0 };
  enviando = true;
  try {
    await enfileirarVendas();
    const vez = await db()
      .select({ pedidoId: erpVenda.pedidoId })
      .from(erpVenda)
      .where(and(inArray(erpVenda.situacao, ["pendente", "erro"]), lte(erpVenda.proximaTentativa, agora)))
      .orderBy(asc(erpVenda.criadoEm))
      .limit(20);
    let enviados = 0;
    let erros = 0;
    for (const v of vez) {
      const r = await enviarVenda(v.pedidoId);
      if (r.ok) enviados++;
      else erros++;
    }
    return { enviados, erros };
  } finally {
    enviando = false;
  }
}

/**
 * Consulta a situação das vendas já enviadas. EMITIDA (venda finalizada no JOB): o pedido vira "Faturado".
 * CANCELADA: registra e avisa no histórico do pedido (cancelar na loja é decisão humana).
 * A API não devolve número, chave nem XML da NF-e (confirmado pela Bruning em 17/12/2026).
 */
export async function consultarSituacoes(o: { agora?: Date; intervaloMin?: number; pedidoId?: string; quem?: string } = {}) {
  const agora = o.agora ?? new Date();
  const limite = new Date(agora.getTime() - (o.intervaloMin ?? 10) * 60_000);
  const vez = await db()
    .select({ pedidoId: erpVenda.pedidoId, idVenda: erpVenda.idVenda, numero: pedido.numero, status: pedido.status })
    .from(erpVenda)
    .innerJoin(pedido, eq(pedido.id, erpVenda.pedidoId))
    .where(and(eq(erpVenda.situacao, "enviado"), o.pedidoId ? eq(erpVenda.pedidoId, o.pedidoId) : or(isNull(erpVenda.consultadoEm), lte(erpVenda.consultadoEm, limite))))
    .orderBy(asc(erpVenda.consultadoEm))
    .limit(50);
  let emitidas = 0;
  for (const v of vez) {
    const inicio = Date.now();
    try {
      const venda = lerVendas((await consultarVendaDoSite(v.numero)).json)[0];
      if (!venda) {
        await marcar(v.pedidoId, { consultadoEm: agora });
        continue;
      }
      if (venda.situacao === "EMITIDA") {
        emitidas++;
        await db().transaction(async (tx) => {
          await tx.update(erpVenda).set({ situacao: "emitida", idVenda: venda.idVenda, emitidaEm: agora, consultadoEm: agora, atualizadoEm: agora }).where(eq(erpVenda.pedidoId, v.pedidoId));
          const [p] = await tx.select({ status: pedido.status }).from(pedido).where(eq(pedido.id, v.pedidoId)).for("update");
          if (p && (STATUS_PARA_ERP as readonly string[]).includes(p.status)) {
            await tx.update(pedido).set({ status: "faturado", atualizadoEm: agora }).where(eq(pedido.id, v.pedidoId));
            await tx.insert(pedidoHistorico).values({ pedidoId: v.pedidoId, de: p.status, para: "faturado", motivo: `Venda ${venda.idVenda} finalizada na Bruning`, quem: "Bruning" });
          }
        });
        await registrarLog({ operacao: "consulta", resultado: "ok", mensagem: `Pedido #${v.numero}: venda ${venda.idVenda} finalizada na Bruning`, pedidoId: v.pedidoId, ms: Date.now() - inicio, quem: o.quem });
      } else if (venda.situacao === "CANCELADA") {
        await marcar(v.pedidoId, { situacao: "cancelada", idVenda: venda.idVenda, consultadoEm: agora });
        await db().insert(pedidoHistorico).values({ pedidoId: v.pedidoId, de: v.status, para: v.status, motivo: `Venda ${venda.idVenda} cancelada na Bruning: confira o pedido. Não reenviar com o mesmo número.`, quem: "Bruning" });
        await registrarLog({ operacao: "consulta", resultado: "aviso", mensagem: `Pedido #${v.numero}: a venda ${venda.idVenda} foi cancelada na Bruning`, pedidoId: v.pedidoId, ms: Date.now() - inicio, quem: o.quem });
      } else {
        await marcar(v.pedidoId, { idVenda: venda.idVenda, consultadoEm: agora });
      }
    } catch (e) {
      await marcar(v.pedidoId, { consultadoEm: agora });
      await registrarLog({ operacao: "consulta", resultado: "erro", mensagem: `Pedido #${v.numero}: ${mensagemDe(e)}`, pedidoId: v.pedidoId, ms: Date.now() - inicio, quem: o.quem });
    }
  }
  return { consultados: vez.length, emitidas };
}

/* ---------------------------------------------------------------- painel */

/** "Reenviar" no painel: volta o pedido para a fila, envia na hora e audita. */
export async function reprocessarVenda(pedidoId: string, u: Quem, ctx: Contexto): Promise<{ ok: true; situacao: SituacaoErp } | { ok: false; erro: string }> {
  if (!configBruning().configurado) return { ok: false, erro: "A integração com a Bruning não está configurada." };
  const [f] = await db().select({ situacao: erpVenda.situacao, numero: pedido.numero }).from(erpVenda).innerJoin(pedido, eq(pedido.id, erpVenda.pedidoId)).where(eq(erpVenda.pedidoId, pedidoId)).limit(1);
  if (!f) return { ok: false, erro: "Este pedido não está na fila da Bruning." };
  if (f.situacao !== "erro") return { ok: false, erro: "Só dá para reenviar pedido com erro no envio." };
  await marcar(pedidoId, { situacao: "pendente", proximaTentativa: new Date() });
  await registrar({ categoria: "acao", acao: "integracao.reenviar", descricao: `Reenviou o pedido #${f.numero} para a Bruning`, usuario: u, alvo: `pedido:${pedidoId}`, ip: ctx.ip });
  const r = await enviarVenda(pedidoId, u.nome);
  if (r.ok && r.situacao === "enviado") await consultarSituacoes({ pedidoId, quem: u.nome });
  return r;
}

/** "Sincronizar agora" no painel (auditado). */
export async function sincronizarAgora(u: Quem, ctx: Contexto) {
  if (!configBruning().configurado) return { ok: false as const, erro: "A integração com a Bruning não está configurada (BRUNING_TOKEN)." };
  await registrar({ categoria: "acao", acao: "integracao.sincronizar", descricao: "Pediu a sincronização dos produtos com a Bruning", usuario: u, ip: ctx.ip });
  return sincronizarProdutos(u.nome);
}

/** Situação da venda de um pedido na Bruning (detalhe do pedido). */
export async function vendaErpDoPedido(pedidoId: string) {
  const [v] = await db().select().from(erpVenda).where(eq(erpVenda.pedidoId, pedidoId)).limit(1);
  if (!v) return null;
  return { situacao: v.situacao as SituacaoErp, idVenda: v.idVenda, tentativas: v.tentativas, ultimoErro: v.ultimoErro, proximaTentativa: v.proximaTentativa?.toISOString() ?? null, enviadoEm: v.enviadoEm?.toISOString() ?? null, emitidaEm: v.emitidaEm?.toISOString() ?? null };
}
export type VendaErp = NonNullable<Awaited<ReturnType<typeof vendaErpDoPedido>>>;

/** Tudo da tela Integrações: configuração, saúde da sincronização, fila de vendas e o log. */
export async function painelBruning() {
  const cfg = configBruning();
  const agora = Date.now();
  const desde24h = new Date(agora - 86_400_000);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const [ultima] = await db().select().from(integracaoLog).where(and(eq(integracaoLog.servico, "bruning"), eq(integracaoLog.operacao, "produtos"))).orderBy(desc(integracaoLog.criadoEm)).limit(1);
  const [ultimaOk] = await db()
    .select({ criadoEm: integracaoLog.criadoEm })
    .from(integracaoLog)
    .where(and(eq(integracaoLog.servico, "bruning"), eq(integracaoLog.operacao, "produtos"), inArray(integracaoLog.resultado, ["ok", "aviso"])))
    .orderBy(desc(integracaoLog.criadoEm))
    .limit(1);
  const [cont] = await db()
    .select({
      erros24h: sql<number>`(count(*) filter (where ${integracaoLog.resultado} = 'erro' and ${integracaoLog.criadoEm} >= ${desde24h.toISOString()}::timestamptz))::int`,
      atualizadosHoje: sql<number>`coalesce(sum((${integracaoLog.detalhe}->>'atualizados')::int + (${integracaoLog.detalhe}->>'novasVariacoes')::int) filter (where ${integracaoLog.operacao} = 'produtos' and ${integracaoLog.criadoEm} >= ${hoje.toISOString()}::timestamptz), 0)::int`,
    })
    .from(integracaoLog)
    .where(and(eq(integracaoLog.servico, "bruning"), gte(integracaoLog.criadoEm, new Date(Math.min(desde24h.getTime(), hoje.getTime())))));
  const fila = await db().select({ situacao: erpVenda.situacao, n: sql<number>`count(*)::int` }).from(erpVenda).groupBy(erpVenda.situacao);
  const comErro = await db()
    .select({ pedidoId: erpVenda.pedidoId, numero: pedido.numero, ultimoErro: erpVenda.ultimoErro, tentativas: erpVenda.tentativas, proximaTentativa: erpVenda.proximaTentativa })
    .from(erpVenda)
    .innerJoin(pedido, eq(pedido.id, erpVenda.pedidoId))
    .where(eq(erpVenda.situacao, "erro"))
    .orderBy(desc(erpVenda.atualizadoEm))
    .limit(50);
  const log = await db()
    .select({ id: integracaoLog.id, operacao: integracaoLog.operacao, resultado: integracaoLog.resultado, mensagem: integracaoLog.mensagem, detalhe: integracaoLog.detalhe, ms: integracaoLog.ms, quem: integracaoLog.quem, criadoEm: integracaoLog.criadoEm, pedidoId: integracaoLog.pedidoId })
    .from(integracaoLog)
    .where(eq(integracaoLog.servico, "bruning"))
    .orderBy(desc(integracaoLog.criadoEm))
    .limit(100);
  const [{ ligados }] = await db().select({ ligados: sql<number>`count(*)::int` }).from(variacao).where(isNotNull(variacao.codigoErp));
  const [{ rascunhos }] = await db()
    .select({ rascunhos: sql<number>`count(*)::int` })
    .from(produto)
    .where(and(isNotNull(produto.codigoErp), eq(produto.status, "rascunho")));
  // parada: sem sincronizar com sucesso há mais de 3 intervalos
  const atrasoMin = ultimaOk ? Math.round((agora - ultimaOk.criadoEm.getTime()) / 60_000) : null;
  return {
    config: { configurado: cfg.configurado, enviarPedidos: cfg.enviarPedidos, tabela: cfg.tabela, intervaloMin: cfg.intervaloMin },
    ultima: ultima ? { quando: ultima.criadoEm.toISOString(), resultado: ultima.resultado, mensagem: ultima.mensagem, avisos: ((ultima.detalhe as { avisos?: string[] } | null)?.avisos ?? []).slice(0, 20) } : null,
    ultimaOk: ultimaOk?.criadoEm.toISOString() ?? null,
    parada: cfg.configurado && (atrasoMin === null || atrasoMin > cfg.intervaloMin * 3),
    erros24h: cont?.erros24h ?? 0,
    atualizadosHoje: cont?.atualizadosHoje ?? 0,
    fila: Object.fromEntries(fila.map((f) => [f.situacao, f.n])) as Partial<Record<SituacaoErp, number>>,
    comErro: comErro.map((c) => ({ ...c, proximaTentativa: c.proximaTentativa?.toISOString() ?? null })),
    log: log.map((l) => ({ ...l, criadoEm: l.criadoEm.toISOString() })),
    ligados,
    rascunhos,
  };
}
export type PainelBruning = Awaited<ReturnType<typeof painelBruning>>;

/* ---------------------------------------------------------------- rotina */

const ultimaRodada = { produtos: 0, consulta: 0 };

/**
 * Chamada a cada minuto (src/instrumentation.ts): envia as vendas da vez, consulta a situação a
 * cada 10 min e lê os produtos a cada BRUNING_INTERVALO_MIN. Sem BRUNING_TOKEN, não faz nada.
 * Estoque a cada 15 min por padrão (decisão de 10/12/2026).
 */
export async function rotinaBruning(agora = Date.now()) {
  const cfg = configBruning();
  if (!cfg.configurado) return;
  if (agora - ultimaRodada.produtos >= cfg.intervaloMin * 60_000) {
    ultimaRodada.produtos = agora;
    await sincronizarProdutos();
  }
  if (cfg.enviarPedidos) {
    await enviarVendasPendentes(new Date(agora));
    if (agora - ultimaRodada.consulta >= 10 * 60_000) {
      ultimaRodada.consulta = agora;
      await consultarSituacoes({ agora: new Date(agora) });
    }
  }
}

export { ErroBruning };

/* ---------------------------------------------------------------- venda de teste */

/** Item da venda de teste pelo código da Bruning da cor/tamanho, com o preço da loja. */
async function itemDeTeste(codigoErp: string) {
  const [v] = await db()
    .select({ nome: produto.nome, preco: produto.precoCentavos, cor: variacao.cor, tamanho: variacao.tamanho, estoque: variacao.estoque, unidade: sql<string>`coalesce(${produto.erpDados}->>'unidade', 'UN')` })
    .from(variacao)
    .innerJoin(produto, eq(produto.id, variacao.produtoId))
    .where(eq(variacao.codigoErp, codigoErp))
    .limit(1);
  if (!v) return null;
  return { nome: v.nome, variacaoTexto: [v.cor, v.tamanho].filter(Boolean).join(" · "), precoUnitarioCentavos: v.preco, unidade: v.unidade || "UN", estoque: v.estoque };
}

/** "Conferir": monta a venda de teste sem enviar nada, para a equipe ver o que vai. */
export async function prepararVendaTeste(d: DadosVendaTeste): Promise<{ ok: true; venda: VendaBruning; estoque: number } | { ok: false; erro: string }> {
  const item = await itemDeTeste(d.codigoErp);
  if (!item) return { ok: false, erro: `Nenhuma cor/tamanho da loja tem o código ${d.codigoErp} da Bruning.` };
  const cfg = configBruning();
  const m = montarVendaTeste(d, item, { idRepresentante: cfg.idRepresentante, formas: cfg.formas, agora: new Date() });
  return m.ok ? { ok: true, venda: m.venda, estoque: item.estoque } : m;
}

/**
 * Envia a venda de teste (botão na tela Integrações; independe de BRUNING_ENVIAR_PEDIDOS, porque é
 * feito no dia combinado com a Bruning). Antes, consulta o número: se já existir lá, não envia de novo.
 * Auditado; o log da integração não leva dados do cliente.
 */
export async function enviarVendaTeste(d: DadosVendaTeste, u: Quem, ctx: Contexto): Promise<{ ok: true; mensagem: string } | { ok: false; erro: string }> {
  if (!configBruning().configurado) return { ok: false, erro: "A integração com a Bruning não está configurada (BRUNING_TOKEN)." };
  const m = await prepararVendaTeste(d);
  if (!m.ok) return m;
  const inicio = Date.now();
  const alvo = `Venda de teste ${d.numero}`;
  try {
    const ja = lerVendas((await consultarVendaDoSite(d.numero)).json)[0];
    if (ja) return { ok: false, erro: `${alvo} já está na Bruning (venda ${ja.idVenda}, ${ja.situacao || "sem situação"}). Não se reenvia o mesmo número: use outro.` };
    await registrar({ categoria: "acao", acao: "integracao.venda_teste", descricao: `Enviou a ${alvo.toLowerCase()} para a Bruning (item ${d.codigoErp}, ${d.qtd} un.)`, usuario: u, ip: ctx.ip, detalhe: { numero: d.numero, codigoErp: d.codigoErp } });
    const r = await postarVenda(m.venda);
    const lido = lerRespostaEnvio(r.status, r.texto);
    await registrarLog({ operacao: "venda", resultado: lido.ok ? "ok" : "erro", mensagem: `${alvo}: ${lido.ok ? "enviada" : "recusada"} (${lido.mensagem})`, ms: Date.now() - inicio, quem: u.nome });
    return lido.ok ? { ok: true, mensagem: lido.mensagem } : { ok: false, erro: `A Bruning recusou: ${lido.mensagem}` };
  } catch (e) {
    const erro = mensagemDe(e);
    await registrarLog({ operacao: "venda", resultado: "erro", mensagem: `${alvo}: ${erro}`, ms: Date.now() - inicio, quem: u.nome });
    return { ok: false, erro };
  }
}

/** "Consultar": como a venda de teste está na Bruning (ABERTA, EMITIDA, CANCELADA) ou se não existe. */
export async function consultarVendaTeste(numero: number): Promise<{ ok: true; venda: VendaConsultada | null } | { ok: false; erro: string }> {
  if (!configBruning().configurado) return { ok: false, erro: "A integração com a Bruning não está configurada (BRUNING_TOKEN)." };
  try {
    return { ok: true, venda: lerVendas((await consultarVendaDoSite(numero)).json)[0] ?? null };
  } catch (e) {
    return { ok: false, erro: mensagemDe(e) };
  }
}
