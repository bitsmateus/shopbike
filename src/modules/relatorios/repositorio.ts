/*
 * Base dos relatórios e do dashboard lida do Postgres (Passo 26).
 * - vendas: pedidos dos últimos 3 anos (com itens, cliente e endereço do pedido);
 * - clientes, grupos, catálogo (foto de agora), trocas, buscas, avise-me, favoritos e carrinhos;
 * - visitas e visualizações ainda não existem no banco: entram com o GA4 (Passo 26, parte 4).
 * Só leitura. Os cálculos ficam nas funções puras de definicoes.ts.
 */
import "server-only";
import { asc, eq, gte, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { baseVazia, diaDe, diaDeIso, regiaoDe, SEM_GRUPO, type Base, type CanalR, type ClienteR, type Dispositivo, type ItemR, type StatusR, type VendaR } from "./dados";
import { faixaPagamento, nomeCanal, prazoEmDias, statusRelatorio } from "./mapear";

const { pedido, pedidoItem, cliente, clienteGrupo, clienteEndereco, produto, produtoCategoria, categoria, marca, variacao, usuario, troca, trocaItem, buscaLog, avisoEstoque, favorito, carrinhoItem } = schema;

const ANOS_HISTORICO = 3;

/** Celular, tablet ou computador pelo navegador gravado no pedido (sem guardar o texto). */
export function dispositivoDe(navegador: string | null): Dispositivo {
  const n = navegador ?? "";
  if (/ipad|tablet|kindle|silk|(android(?!.*mobile))/i.test(n)) return "Tablet";
  if (/mobi|iphone|android/i.test(n)) return "Celular";
  return "Computador";
}

export async function baseDoBanco(agora = Date.now()): Promise<Base> {
  const b = banco();
  if (!b) return baseVazia(agora);
  const db = b.db;
  const hoje = diaDe(agora);
  const desde = new Date(agora - ANOS_HISTORICO * 366 * 86_400_000);
  const ID_PRODUTO = sql.raw('"produto"."id"');

  const [pedidos, itens, clientes, enderecos, grupos, produtos, cats, estoques, trocas, buscas, avisos, favs, carrinhos] = await Promise.all([
    db
      .select({
        id: pedido.id,
        numero: pedido.numero,
        canal: pedido.canal,
        clienteId: pedido.clienteId,
        entrega: pedido.entrega,
        cobranca: pedido.cobranca,
        freteNome: pedido.freteNome,
        freteTipo: pedido.freteTipo,
        fretePrazo: pedido.fretePrazo,
        freteCentavos: pedido.freteCentavos,
        subtotalCentavos: pedido.subtotalCentavos,
        descontoCupomCentavos: pedido.descontoCupomCentavos,
        descontoPagamentoCentavos: pedido.descontoPagamentoCentavos,
        descontoVendedorCentavos: pedido.descontoVendedorCentavos,
        totalCentavos: pedido.totalCentavos,
        cupomCodigo: pedido.cupomCodigo,
        formaPagamento: pedido.formaPagamento,
        parcelas: pedido.parcelas,
        status: pedido.status,
        navegador: pedido.navegador,
        vendedor: usuario.nome,
        criadoEm: pedido.criadoEm,
      })
      .from(pedido)
      .leftJoin(usuario, eq(usuario.id, pedido.vendedorId))
      .where(gte(pedido.criadoEm, desde))
      .orderBy(asc(pedido.criadoEm)),
    db
      .select({
        pedidoId: pedidoItem.pedidoId,
        produtoId: pedidoItem.produtoId,
        nome: pedidoItem.nome,
        qtd: pedidoItem.qtd,
        preco: pedidoItem.precoUnitarioCentavos,
        desconto: pedidoItem.descontoCentavos,
        marca: marca.nome,
        categoria: sql<string | null>`(select pc.categoria_id::text from ${produtoCategoria} pc where pc.produto_id = ${pedidoItem.produtoId} order by pc.principal desc limit 1)`,
      })
      .from(pedidoItem)
      .innerJoin(pedido, eq(pedido.id, pedidoItem.pedidoId))
      .leftJoin(produto, eq(produto.id, pedidoItem.produtoId))
      .leftJoin(marca, eq(marca.id, produto.marcaId))
      .where(gte(pedido.criadoEm, desde)),
    db
      .select({ id: cliente.id, nome: cliente.nome, tipo: cliente.tipo, email: cliente.email, whatsapp: cliente.whatsapp, nascimento: cliente.nascimento, mkE: cliente.marketingEmail, mkW: cliente.marketingWhatsapp, grupo: clienteGrupo.nome, criadoEm: cliente.criadoEm, anonimizadoEm: cliente.anonimizadoEm })
      .from(cliente)
      .leftJoin(clienteGrupo, eq(clienteGrupo.id, cliente.grupoId)),
    db.select({ clienteId: clienteEndereco.clienteId, cidade: clienteEndereco.cidade, uf: clienteEndereco.uf, principal: clienteEndereco.principal }).from(clienteEndereco).orderBy(asc(clienteEndereco.criadoEm)),
    db.select({ nome: clienteGrupo.nome }).from(clienteGrupo).orderBy(asc(clienteGrupo.nome)),
    db
      .select({
        id: produto.id,
        nome: produto.nome,
        status: produto.status,
        marca: marca.nome,
        preco: produto.precoCentavos,
        precoDe: produto.precoDeCentavos,
        nota: produto.notaCadastro,
        categoria: sql<string | null>`(select pc.categoria_id::text from ${produtoCategoria} pc where pc.produto_id = ${ID_PRODUTO} order by pc.principal desc limit 1)`,
      })
      .from(produto)
      .leftJoin(marca, eq(marca.id, produto.marcaId)),
    db.select({ id: categoria.id, nome: categoria.nome }).from(categoria).orderBy(asc(categoria.nome)),
    db.select({ produtoId: variacao.produtoId, estoque: sql<number>`greatest(${variacao.estoque} - ${variacao.reservado}, 0)`.mapWith(Number) }).from(variacao).where(eq(variacao.ativo, true)),
    db
      .select({ criadoEm: troca.criadoEm, numero: troca.numero, tipo: troca.tipo, motivo: troca.motivo, produtoId: variacao.produtoId, valor: trocaItem.valorCentavos, })
      .from(trocaItem)
      .innerJoin(troca, eq(troca.id, trocaItem.trocaId))
      .leftJoin(variacao, eq(variacao.id, trocaItem.variacaoId))
      .where(gte(troca.criadoEm, desde)),
    db
      .select({ dia: sql<string>`to_char(${buscaLog.quando} at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')`, termo: sql<string>`lower(trim(${buscaLog.termo}))`, buscas: sql<number>`count(*)`.mapWith(Number), resultados: sql<number>`max(${buscaLog.resultados})`.mapWith(Number) })
      .from(buscaLog)
      .where(gte(buscaLog.quando, desde))
      .groupBy(sql`1`, sql`2`),
    db
      .select({ criadoEm: avisoEstoque.criadoEm, produtoId: variacao.produtoId, sku: variacao.sku, cor: variacao.cor, tamanho: variacao.tamanho })
      .from(avisoEstoque)
      .innerJoin(variacao, eq(variacao.id, avisoEstoque.variacaoId))
      .where(gte(avisoEstoque.criadoEm, desde)),
    db.select({ criadoEm: favorito.criadoEm, produtoId: favorito.produtoId }).from(favorito).where(gte(favorito.criadoEm, desde)),
    db
      .select({ adicionadoEm: carrinhoItem.adicionadoEm, produtoId: variacao.produtoId })
      .from(carrinhoItem)
      .innerJoin(variacao, eq(variacao.id, carrinhoItem.variacaoId))
      .where(gte(carrinhoItem.adicionadoEm, desde)),
  ]);

  const dia = (d: Date) => diaDe(d.getTime());

  /* clientes (sem e-mail/telefone de quem pediu exclusão: já vêm anonimizados) */
  const enderecoDe = new Map<string, { cidade: string; uf: string }>();
  for (const e of enderecos) if (!enderecoDe.has(e.clienteId) || e.principal) enderecoDe.set(e.clienteId, { cidade: e.cidade, uf: e.uf });
  const clientesR: ClienteR[] = clientes.map((c) => {
    const e = enderecoDe.get(c.id);
    const uf = (e?.uf ?? "").toUpperCase();
    return {
      id: c.id,
      nome: c.nome,
      tipo: c.tipo === "pj" ? "PJ" : "PF",
      grupo: c.grupo ?? SEM_GRUPO,
      cidade: e?.cidade ?? "",
      uf,
      regiao: regiaoDe(uf),
      email: c.anonimizadoEm ? "" : c.email,
      telefone: c.anonimizadoEm ? "" : c.whatsapp,
      // nascimento guardado como AAAA-MM-DD ou DD/MM/AAAA: os relatórios usam "dd/mm"
      nascimento: ddmm(c.nascimento),
      temEndereco: Boolean(e),
      marketing: c.mkE || c.mkW,
      desde: dia(c.criadoEm),
    };
  });
  const clientePorId = new Map(clientesR.map((c) => [c.id, c]));

  /* itens por pedido */
  const itensDe = new Map<string, ItemR[]>();
  for (const it of itens) {
    const l = itensDe.get(it.pedidoId) ?? [];
    l.push({ produtoId: it.produtoId ?? `removido:${it.nome}`, nome: it.nome, marca: it.marca ?? "Sem marca", categoria: it.categoria ?? "", qtd: it.qtd, preco: it.preco - Math.round(it.desconto / Math.max(1, it.qtd)) });
    itensDe.set(it.pedidoId, l);
  }

  /* vendas: cliente novo = a primeira venda válida dele */
  const jaComprou = new Set<string>();
  const vendas: VendaR[] = pedidos.map((p) => {
    const base = clientePorId.get(p.clienteId);
    const end = p.entrega ?? p.cobranca;
    const uf = (end?.uf ?? base?.uf ?? "").toUpperCase();
    const c: ClienteR = { ...(base ?? clienteVazio(p.clienteId)), cidade: end?.cidade ?? base?.cidade ?? "", uf, regiao: regiaoDe(uf) };
    const status: StatusR = statusRelatorio(p.status);
    const valida = ["Pago", "Em separação", "Faturado", "Enviado", "Entregue"].includes(status);
    const novo = valida && !jaComprou.has(p.clienteId);
    if (valida) jaComprou.add(p.clienteId);
    const canal: CanalR = nomeCanal(p.canal);
    return {
      numero: String(p.numero),
      dia: dia(p.criadoEm),
      cliente: c,
      clienteNovo: novo,
      canal,
      // TODO(passo 26d): origem real (UTM/GA4); por enquanto, o canal
      origem: canal,
      ...(p.vendedor ? { vendedor: p.vendedor } : {}),
      dispositivo: dispositivoDe(p.navegador),
      pagamento: faixaPagamento(p.formaPagamento, p.parcelas),
      parcelas: p.formaPagamento === "pix" ? 1 : p.parcelas,
      frete: { servico: p.freteTipo === "retirada" ? "Retirada na loja" : p.freteNome, valor: p.freteCentavos, prazo: prazoEmDias(p.fretePrazo) },
      ...(p.cupomCodigo ? { cupom: p.cupomCodigo } : {}),
      desconto: p.descontoCupomCentavos,
      subtotal: p.subtotalCentavos,
      total: p.totalCentavos,
      status,
      itens: itensDe.get(p.id) ?? [],
    };
  });

  /* catálogo (foto de agora) */
  const estoqueDe = new Map<string, { estoque: number }[]>();
  for (const v of estoques) estoqueDe.set(v.produtoId, [...(estoqueDe.get(v.produtoId) ?? []), { estoque: v.estoque }]);
  const produtosR = produtos.map((p) => ({ id: p.id, nome: p.nome, marca: p.marca ?? "Sem marca", ativo: p.status === "ativo", categoria: p.categoria ?? "", preco: p.preco, precoDe: p.precoDe, variacoes: estoqueDe.get(p.id) ?? [], nota: p.nota }));
  const categorias = cats.map((c) => ({ slug: c.id, nome: c.nome }));
  if (produtosR.some((p) => !p.categoria)) categorias.push({ slug: "", nome: "Sem categoria" });

  /* comportamento */
  const visualizacoes = new Map<string, { dia: number; produtoId: string; visualizacoes: number; carrinhos: number; favoritos: number }>();
  const marcar = (d: number, produtoId: string, campo: "carrinhos" | "favoritos") => {
    const k = `${d}|${produtoId}`;
    const g = visualizacoes.get(k) ?? { dia: d, produtoId, visualizacoes: 0, carrinhos: 0, favoritos: 0 };
    g[campo]++;
    visualizacoes.set(k, g);
  };
  for (const f of favs) marcar(dia(f.criadoEm), f.produtoId, "favoritos");
  for (const c of carrinhos) marcar(dia(c.adicionadoEm), c.produtoId, "carrinhos");

  const semEstoque = new Map<string, { dia: number; produtoId: string; sku: string; variacao: string; tentativas: number; aviseMe: number }>();
  for (const a of avisos) {
    const d = dia(a.criadoEm);
    const k = `${d}|${a.sku}`;
    const g = semEstoque.get(k) ?? { dia: d, produtoId: a.produtoId, sku: a.sku, variacao: [a.cor, a.tamanho].filter(Boolean).join(" · ") || "Única", tentativas: 0, aviseMe: 0 };
    g.aviseMe++;
    semEstoque.set(k, g);
  }

  const inicio = Math.min(hoje, ...(vendas.length ? [vendas[0].dia] : []), ...clientesR.map((c) => c.desde));

  return {
    inicio,
    hoje,
    produtos: produtosR,
    categorias,
    grupos: grupos.map((g) => g.nome),
    vendas,
    clientes: clientesR,
    visitas: [],
    buscas: buscas.map((x) => ({ dia: diaDeIso(x.dia), termo: x.termo, buscas: x.buscas, resultados: x.resultados, vendas: 0 })),
    visualizacoes: [...visualizacoes.values()],
    semEstoque: [...semEstoque.values()],
    trocas: trocas.map((t) => ({ dia: dia(t.criadoEm), numero: String(t.numero), produtoId: t.produtoId ?? "", motivo: t.motivo, tipo: t.tipo === "devolucao" ? ("Devolução" as const) : ("Troca" as const), valor: t.valor })),
  };
}

function clienteVazio(id: string): ClienteR {
  return { id, nome: "Cliente", tipo: "PF", grupo: SEM_GRUPO, cidade: "", uf: "", regiao: "Sul", email: "", telefone: "", nascimento: "", temEndereco: false, marketing: false, desde: 0 };
}

function ddmm(n: string | null): string {
  if (!n) return "";
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(n);
  if (iso) return `${iso[3]}/${iso[2]}`;
  const br = /^(\d{2})\/(\d{2})/.exec(n);
  return br ? `${br[1]}/${br[2]}` : "";
}
