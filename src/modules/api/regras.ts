/*
 * API para integrações (Passo 26): a IA de vendas no n8n e, depois, o CRM NX.
 * Só regras puras e tipos. Banco, token e log ficam em ./repositorio; as rotas em src/app/api/ia.
 *
 * O que a API mostra é o que a loja mostra ao visitante: preço vigente, parcelas da regra do produto,
 * Pix, estoque disponível e fotos. Pedido: só com número + CPF, e só o que a tela do pedido mostra
 * (sem endereço, e-mail, telefone, nota de risco ou motivo de bloqueio).
 */
import { z } from "zod";
import type { CardLoja, FotoLoja, ProdutoLoja } from "@/modules/loja/regras";
import { larguraPara, urlMidia } from "@/modules/midia/regras";
import { parcelamentoDe, precoAVista } from "@/modules/precos/parcelamento";
import { ROTULO_FORMA, soDigitos, type FormaPagamento, type StatusPedido } from "@/modules/pedidos/regras";

/* ---------------------------------------------------------------- tokens */

export const ESCOPOS = ["catalogo", "pedidos"] as const;
export type Escopo = (typeof ESCOPOS)[number];
export const ROTULO_ESCOPO: Record<Escopo, string> = {
  catalogo: "Catálogo (busca e detalhe de produtos)",
  pedidos: "Status de pedido (número + CPF)",
};

export const PREFIXO_TOKEN = "sb_live_";
export const LIMITE_PADRAO_MINUTO = 60;
export const LIMITE_MAXIMO_MINUTO = 600;
/** Log de chamadas guardado por 30 dias. */
export const DIAS_LOG_API = 30;

const TOKEN = /^sb_live_[A-Za-z0-9_-]{32,64}$/;

/** "Authorization: Bearer sb_live_…" → o token, ou null se faltar ou tiver formato errado. */
export function lerBearer(cabecalho: string | null | undefined): string | null {
  const m = /^Bearer\s+(\S+)\s*$/i.exec(cabecalho ?? "");
  return m && TOKEN.test(m[1]) ? m[1] : null;
}

/** O que o painel mostra do token depois de criado: "sb_live_a1b2…". */
export const prefixoVisivel = (token: string) => token.slice(0, PREFIXO_TOKEN.length + 4);

export const TokenEntrada = z.object({
  nome: z.string().trim().min(2, "Dê um nome à integração.").max(60, "Nome com até 60 letras."),
  escopos: z.array(z.enum(ESCOPOS)).min(1, "Escolha ao menos um acesso.").transform((e) => [...new Set(e)]),
  limitePorMinuto: z.coerce.number().int().min(1).max(LIMITE_MAXIMO_MINUTO, `Até ${LIMITE_MAXIMO_MINUTO} por minuto.`).default(LIMITE_PADRAO_MINUTO),
});
export type TokenEntrada = z.infer<typeof TokenEntrada>;

/* ---------------------------------------------------------------- busca de produtos */

const reaisParaCentavos = (v: number) => Math.round(v * 100);
const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined);

/** Query string de GET /api/ia/produtos. Preço em reais (a IA fala reais); por dentro, centavos. */
export const FiltroProdutos = z
  .object({
    q: textoOpcional(100),
    categoria: z
      .string()
      .trim()
      .regex(/^[a-z0-9-]{1,80}$/, "categoria: use o slug (ex.: mountain-bike)")
      .optional(),
    min: z.coerce.number().min(0).max(1_000_000).optional(),
    max: z.coerce.number().min(0).max(1_000_000).optional(),
    aro: textoOpcional(10),
    tamanho: textoOpcional(20),
    /** "0" inclui os sem estoque; padrão: só os disponíveis */
    disponivel: z.enum(["0", "1"]).default("1"),
    limite: z.coerce.number().int().min(1).max(20).default(10),
  })
  .transform((f) => ({
    q: f.q,
    categoria: f.categoria,
    minCentavos: f.min === undefined ? undefined : reaisParaCentavos(f.min),
    maxCentavos: f.max === undefined ? undefined : reaisParaCentavos(f.max),
    aro: f.aro,
    tamanho: f.tamanho,
    soDisponiveis: f.disponivel === "1",
    limite: f.limite,
  }));
export type FiltroProdutos = z.infer<typeof FiltroProdutos>;

const semAcento = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/** Aro "29", "29\"", "Aro 29" e "29er" casam com 29. */
const numeroDoAro = (s: string) => /(\d{2}(?:[.,]\d)?)/.exec(s)?.[1]?.replace(",", ".") ?? semAcento(s);

/** Filtros de preço, aro, tamanho e estoque sobre os cards (a busca por texto e a categoria vêm antes, do banco). */
export function filtrarCards(cards: CardLoja[], f: Pick<FiltroProdutos, "minCentavos" | "maxCentavos" | "aro" | "tamanho" | "soDisponiveis" | "limite">) {
  const aro = f.aro ? numeroDoAro(f.aro) : null;
  const tam = f.tamanho ? semAcento(f.tamanho) : null;
  return cards
    .filter((c) => {
      if (f.soDisponiveis && c.disponivel <= 0) return false;
      if ((f.minCentavos !== undefined || f.maxCentavos !== undefined) && c.sobConsulta) return false;
      if (f.minCentavos !== undefined && c.preco < f.minCentavos) return false;
      if (f.maxCentavos !== undefined && c.preco > f.maxCentavos) return false;
      if (aro && !c.aros.some((a) => numeroDoAro(a) === aro)) return false;
      if (tam && !c.tamanhos.some((t) => semAcento(t) === tam)) return false;
      return true;
    })
    .slice(0, f.limite);
}

/* ---------------------------------------------------------------- produto como a IA recebe */

const brl = (centavos: number) => (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/ /g, " ");

const urlFoto = (base: string, f: FotoLoja, largura: number) => {
  const u = urlMidia(f.midiaId, larguraPara(f.larguras, largura));
  return u.startsWith("http") ? u : `${base}${u}`;
};

export type PrecoIa = {
  /** centavos; null quando "sob consulta" */
  centavos: number | null;
  texto: string;
  deCentavos: number | null;
  emPromocao: boolean;
  parcelas: { vezes: number; valorCentavos: number; texto: string } | null;
  pix: { centavos: number; texto: string } | null;
};

export function precoParaIa(c: Pick<CardLoja, "preco" | "precoDe" | "emPromocao" | "sobConsulta" | "parcelas" | "descontoPix">): PrecoIa {
  if (c.sobConsulta) return { centavos: null, texto: "Sob consulta", deCentavos: null, emPromocao: false, parcelas: null, pix: null };
  const p = parcelamentoDe(c.preco, c.parcelas);
  const pix = c.descontoPix > 0 ? precoAVista(c.preco, c.descontoPix) : null;
  return {
    centavos: c.preco,
    texto: brl(c.preco),
    deCentavos: c.precoDe,
    emPromocao: c.emPromocao,
    parcelas: p.parcelas > 1 ? { vezes: p.parcelas, valorCentavos: p.valor, texto: `${p.parcelas}x de ${brl(p.valor)} sem juros` } : null,
    pix: pix !== null ? { centavos: pix, texto: `${brl(pix)} no Pix` } : null,
  };
}

export function cardParaIa(c: CardLoja, base: string) {
  return {
    slug: c.slug,
    nome: c.nome,
    marca: c.marca,
    categoria: c.tipo,
    url: `${base}/p/${c.slug}`,
    preco: precoParaIa(c),
    disponivel: c.disponivel,
    tamanhos: c.tamanhos,
    aros: c.aros,
    cores: c.cores.map((x) => x.nome),
    foto: c.capa ? urlFoto(base, c.capa, 640) : null,
  };
}
export type ProdutoResumoIa = ReturnType<typeof cardParaIa>;

/**
 * Detalhe do produto (o "Consultar_Produto_Atual" da IA). Com cor no id (slug~cor), as opções, o estoque
 * e as fotos são dessa cor, e as demais cores com estoque vêm em outrasCores, cada uma com o link dela.
 */
export function produtoParaIa(p: ProdutoLoja, base: string, corSlug: string | null, slugCor: (c: string) => string) {
  const cores = [...new Set(p.variacoes.map((v) => v.cor).filter(Boolean))];
  const cor = (corSlug && cores.find((c) => slugCor(c) === corSlug)) || (cores.length === 1 ? cores[0] : null);
  const multi = cores.length > 1;
  const daCor = p.variacoes.filter((v) => !multi || !cor || v.cor === cor);
  const estoque = daCor.reduce((s, v) => s + v.disponivel, 0);
  const idDa = (c: string | null) => (multi && c ? `${p.slug}~${slugCor(c)}` : p.slug);
  const linkDa = (c: string | null) => `${base}/p/${p.slug}${multi && c ? `?cor=${slugCor(c)}` : ""}`;
  const fotos = p.fotos.filter((f) => !cor || !f.cor || f.cor === cor);
  return {
    encontrado: true as const,
    id: idDa(cor),
    nome: multi && cor ? `${p.nome} ${cor}` : p.nome,
    marca: p.marca,
    cor,
    link: linkDa(cor),
    emEstoque: estoque > 0,
    estoqueTotal: estoque,
    preco: precoParaIa(p),
    opcoes: daCor.slice(0, 15).map((v) => ({
      sku: v.sku,
      opcao: [v.tamanho && `${p.ehBike ? "Quadro" : "Tamanho"}: ${v.tamanho}`, v.cor && `Cor: ${v.cor}`, v.aro && `Aro: ${v.aro}`].filter(Boolean).join(", "),
      qtd: v.disponivel,
    })),
    outrasCores: multi
      ? cores
          .filter((c) => c !== cor && p.variacoes.some((v) => v.cor === c && v.disponivel > 0))
          .slice(0, 8)
          .map((c) => ({ id: idDa(c), cor: c, link: linkDa(c) }))
      : [],
    categorias: p.trilha.map((t) => t.nome),
    descricaoCurta: p.descricaoCurta,
    descricao: p.descricao.slice(0, 4000),
    ficha: p.ficha,
    garantia: p.garantia,
    seminova: p.seminova,
    fotos: (fotos.length ? fotos : p.fotos).slice(0, 8).map((f) => urlFoto(base, f, 1200)),
  };
}

/* ---------------------------------------------------------------- pedido como a IA recebe */

export const ConsultaPedido = z.object({
  numero: z.coerce.number().int().min(1).max(2_000_000_000),
  cpf: z
    .string()
    .transform(soDigitos)
    .refine((d) => d.length === 11 || d.length === 14, "Informe o CPF (11 dígitos) ou o CNPJ (14)."),
});

/**
 * Status em palavras de cliente. "em_analise" (antifraude) aparece como conferência, sem nota nem motivo;
 * "bloqueado" aparece como não concluído, igual à tela do pedido.
 */
export function statusParaCliente(status: StatusPedido, retirada: boolean): { codigo: string; texto: string } {
  switch (status) {
    case "aguardando_pagamento":
      return { codigo: "aguardando_pagamento", texto: "Aguardando pagamento" };
    case "em_analise":
      return { codigo: "em_conferencia", texto: "Pagamento recebido, em conferência" };
    case "pago":
      return { codigo: "pago", texto: "Pagamento aprovado" };
    case "em_separacao":
      return { codigo: "em_separacao", texto: "Em separação" };
    case "faturado":
    case "autorizado":
      return { codigo: "faturado", texto: "Nota fiscal emitida" };
    case "enviado":
      return retirada ? { codigo: "pronto_para_retirar", texto: "Pronto para retirar na loja" } : { codigo: "enviado", texto: "Enviado" };
    case "entregue":
      return { codigo: "entregue", texto: retirada ? "Retirado" : "Entregue" };
    case "cancelado":
      return { codigo: "cancelado", texto: "Cancelado" };
    case "bloqueado":
      return { codigo: "nao_concluido", texto: "Não foi possível concluir o pedido" };
  }
}

export type PedidoParaIa = {
  numero: number;
  status: StatusPedido;
  nome: string;
  criadoEm: Date;
  pagoEm: Date | null;
  formaPagamento: FormaPagamento;
  parcelas: number;
  totalCentavos: number;
  frete: { nome: string; tipo: string; prazo: string };
  itens: { nome: string; variacao: string; qtd: number }[];
};

export function pedidoParaIa(p: PedidoParaIa) {
  const retirada = p.frete.tipo === "retirada";
  return {
    numero: p.numero,
    status: statusParaCliente(p.status, retirada),
    /** só o primeiro nome (a IA cumprimenta; o resto não sai da loja) */
    primeiroNome: p.nome.trim().split(/\s+/)[0] ?? "",
    criadoEm: p.criadoEm.toISOString(),
    pagoEm: p.pagoEm?.toISOString() ?? null,
    pagamento: `${ROTULO_FORMA[p.formaPagamento]}${p.formaPagamento === "cartao" && p.parcelas > 1 ? ` em ${p.parcelas}x` : ""}`,
    total: { centavos: p.totalCentavos, texto: brl(p.totalCentavos) },
    entrega: { forma: p.frete.nome, retirada, prazo: p.frete.prazo },
    itens: p.itens,
  };
}

/* ---------------------------------------------------------------- feed de catálogo (sincronização da IA no n8n) */

/*
 * A IA (Bia) busca numa tabela do n8n que um fluxo sincroniza a cada 2 h. Este feed substitui a fonte
 * Climba dessa sincronização. Como na Climba cada cor era um produto (e a IA agrupa as cores pelo nome
 * do modelo), aqui sai uma linha por produto + cor, com o link já na cor (?cor=). Dinheiro em centavos,
 * como a Climba entregava. Só linhas com estoque disponível; "sob consulta" fica fora (não tem preço).
 */

export const TIPOS_IA = ["bike", "ebike", "seminova", "peca", "acessorio", "vestuario", "outro"] as const;
export type TipoIa = (typeof TIPOS_IA)[number];

/** Normaliza para comparar (minúsculas, sem acento, só letras e números). */
export const normIa = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Tipo que a IA usa para filtrar, pela trilha de categorias (e pelo nome, para elétrica e seminova). */
export function tipoParaIa(p: { trilha: string[]; ehBike: boolean; seminova: boolean; nome: string }): TipoIa {
  const t = normIa(p.trilha.join(" "));
  const n = normIa(p.nome);
  if (p.seminova || /\bseminov/.test(t) || /\bsemi ?nov/.test(n)) return "seminova";
  if (p.ehBike) return /eletric|\be ?bikes?\b|autopropel|scooter/.test(`${t} ${n}`) ? "ebike" : "bike";
  if (/autopropel|scooter eletric/.test(t)) return "ebike";
  if (/\bpecas?\b/.test(t)) return "peca";
  if (/vestuario|roupa/.test(t)) return "vestuario";
  if (/acessorio/.test(t)) return "acessorio";
  return "outro";
}

/** Quadro em formato da loja ("15,5", "17"); tamanho em letra fica como está. */
export const quadroDe = (tamanho: string) => tamanho.trim().replace(/^t-?\s*/i, "").replace(".", ",");

export type ProdutoParaFeed = {
  slug: string;
  nome: string;
  marca: string;
  precoCentavos: number;
  precoDeCentavos: number | null;
  emPromocao: boolean;
  descontoPix: number;
  ehBike: boolean;
  seminova: boolean;
  trilha: { nome: string; slug: string }[];
  descricao: string;
  variacoes: { sku: string; tamanho: string; cor: string; aro: string; disponivel: number }[];
};

const attrDa = (v: ProdutoParaFeed["variacoes"][number], ehBike: boolean) =>
  [v.tamanho && `${ehBike ? "Quadro" : "Tamanho"}: ${v.tamanho}`, v.cor && `Cor: ${v.cor}`, v.aro && `Aro: ${v.aro}`].filter(Boolean).join(", ");

export function linhasDoFeed(p: ProdutoParaFeed, base: string, slugCor: (c: string) => string) {
  const disponiveis = p.variacoes.filter((v) => v.disponivel > 0);
  if (!disponiveis.length) return [];
  const cores = [...new Set(disponiveis.map((v) => v.cor).filter(Boolean))];
  const grupos: { cor: string; vs: typeof disponiveis }[] = cores.length > 1 ? cores.map((cor) => ({ cor, vs: disponiveis.filter((v) => v.cor === cor) })) : [{ cor: cores[0] ?? "", vs: disponiveis }];
  const tipo = tipoParaIa({ trilha: p.trilha.map((t) => t.nome), ehBike: p.ehBike, seminova: p.seminova, nome: p.nome });
  const categoria = p.trilha.at(-1);
  const descricao = p.descricao.replace(/\s+/g, " ").trim().slice(0, 600);
  const pix = p.descontoPix > 0 ? precoAVista(p.precoCentavos, p.descontoPix) : p.precoCentavos;
  return grupos.map(({ cor, vs }) => {
    const multi = grupos.length > 1;
    const nome = multi ? `${p.nome} ${cor}` : p.nome;
    const variantes = vs.slice(0, 15).map((v) => ({ sku: v.sku, attr: attrDa(v, p.ehBike), qtd: v.disponivel }));
    const quadros = p.ehBike ? [...new Set(vs.map((v) => v.tamanho).filter(Boolean))].map(quadroDe) : [];
    const aros = [...new Set(vs.map((v) => v.aro).filter(Boolean))];
    return {
      produtoId: multi ? `${p.slug}~${slugCor(cor)}` : p.slug,
      nome,
      marca: p.marca,
      cor: cor || null,
      permalink: `${base}/p/${p.slug}${multi ? `?cor=${slugCor(cor)}` : ""}`,
      precoCentavos: p.precoCentavos,
      precoDeCentavos: p.precoDeCentavos && p.precoDeCentavos > p.precoCentavos ? p.precoDeCentavos : null,
      precoPixCentavos: pix,
      promo: p.emPromocao,
      estoque: vs.reduce((s, v) => s + v.disponivel, 0),
      variantes,
      quadros,
      aros,
      tipo,
      categorias: p.trilha.map((t) => t.nome).join(" > "),
      categoriaLink: categoria ? `${base}/c/${categoria.slug}` : null,
      descricao,
      busca: normIa([nome, p.marca, tipo, ...variantes.map((v) => v.attr), descricao.slice(0, 200)].join(" ")),
    };
  });
}
export type LinhaFeed = ReturnType<typeof linhasDoFeed>[number];

/** "slug~cor" (linha do feed) → slug e o slug da cor. */
export function lerIdProduto(id: string): { slug: string; cor: string | null } | null {
  const m = /^([a-z0-9-]{1,160})(?:~([a-z0-9-]{1,60}))?$/.exec(id.trim().toLowerCase());
  return m ? { slug: m[1], cor: m[2] ?? null } : null;
}

/** Link de produto da loja nova (https://…/p/slug?cor=x) ou o id do feed → id. */
export function idDoLink(valor: string): string | null {
  const v = valor.trim();
  const m = /\/p\/([a-z0-9-]{1,160})(?:\?cor=([a-z0-9-]{1,60}))?/i.exec(v);
  if (m) return m[2] ? `${m[1]}~${m[2]}` : m[1];
  return lerIdProduto(v) ? v.toLowerCase() : null;
}

/* ---------------------------------------------------------------- frete como a IA recebe */

export const ConsultaFrete = z.object({
  produto: z.string().trim().min(1, "Informe o produto (id ou link).").max(400),
  cep: z
    .string()
    .transform(soDigitos)
    .refine((c) => c.length === 8, "CEP com 8 números."),
  tamanho: z.string().trim().max(20).optional(),
});

export function freteParaIa(
  opcoes: { nome: string; tipo: "retirada" | "tabela"; valorCentavos: number; prazoTexto: string }[],
  cep: string,
) {
  return {
    ok: opcoes.length > 0,
    cep: `${cep.slice(0, 5)}-${cep.slice(5)}`,
    opcoes: opcoes.map((o) => ({
      tipo: o.nome,
      retirada: o.tipo === "retirada",
      valorCentavos: o.valorCentavos,
      valor: o.valorCentavos > 0 ? brl(o.valorCentavos) : o.tipo === "retirada" ? "sem custo (retirada na loja)" : "grátis",
      // o mesmo texto da página do produto
      prazo: o.prazoTexto,
    })),
  };
}
