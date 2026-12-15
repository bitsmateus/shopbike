/*
 * Avisos ao cliente por e-mail (Passo 24): a rotina acha quem precisa de cada aviso, reserva a linha em
 * `notificacao` (a chave única impede o mesmo aviso duas vezes, mesmo com duas instâncias) e envia.
 * Nunca loga nem grava o endereço de e-mail ou o texto: o destino sai do pedido ou do cliente na hora.
 */
import "server-only";
import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { enviarEmail, moldeEmail, smtpConfigurado } from "@/modules/email";
import { MOTIVO_EXPIRADO } from "@/modules/pedidos";
import {
  CAMPOS_TEXTO,
  CARRINHO_ESPERA_HORAS,
  CARRINHO_INTERVALO_DIAS,
  emailDoCarrinho,
  emailDoPedido,
  EVENTOS,
  INFO_EVENTO,
  JANELA_HORAS,
  lerConfigNotificacoes,
  lerTextosAviso,
  limparErro,
  MAX_TENTATIVAS,
  PIX_LEMBRETE_MINUTOS,
  PIX_MINIMO_RESTANTE_MINUTOS,
  RECUPERADO_DIAS,
  RETENTAR_MINUTOS,
  ROTULO_CAMPO,
  type ConfigNotificacoes,
  type EmailAviso,
  type Evento,
  type TextosAviso,
  type ItemAviso,
} from "./regras";

const { configuracao, notificacao, pedido, pedidoItem, envio, pagamentoPix, carrinhoItem, variacao, produto, cliente } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

const urlDaLoja = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
const CHAVE_CONFIG = "notificacoes";

/** Envio de um aviso. Os testes passam um falso. */
export type EnviarAviso = (para: string, e: EmailAviso) => Promise<{ bloqueado: boolean }>;
export const enviarAvisoPorEmail: EnviarAviso = async (para, e) => {
  const { html, texto } = moldeEmail({ titulo: e.titulo, paragrafos: e.paragrafos, botao: e.botao, rodape: e.rodape, painel: false });
  return enviarEmail({ para, assunto: e.assunto, texto, html });
};

/* ================================================================ configuração */

export async function obterConfigNotificacoes(): Promise<ConfigNotificacoes> {
  const [r] = await db().select({ valor: configuracao.valor }).from(configuracao).where(eq(configuracao.chave, CHAVE_CONFIG)).limit(1);
  return lerConfigNotificacoes(r?.valor);
}

type Quem = Pick<UsuarioSessao, "id" | "nome">;

export async function ligarAvisoEmail(evento: Evento, ligado: boolean, u: Quem, ctx: Contexto) {
  const atual = await obterConfigNotificacoes();
  if (atual.email[evento] === ligado) return { ok: true as const };
  const novo: ConfigNotificacoes = { ...atual, email: { ...atual.email, [evento]: ligado } };
  await db()
    .insert(configuracao)
    .values({ chave: CHAVE_CONFIG, valor: novo, atualizadoPor: u.nome })
    .onConflictDoUpdate({ target: configuracao.chave, set: { valor: novo, atualizadoEm: new Date(), atualizadoPor: u.nome } });
  await registrar({
    categoria: "acao",
    acao: "notificacoes.email",
    descricao: `${ligado ? "Ligou" : "Desligou"} o e-mail "${INFO_EVENTO[evento].rotulo}"`,
    usuario: u,
    alvo: INFO_EVENTO[evento].rotulo,
    detalhe: { evento, ligado },
    ip: ctx.ip,
  });
  return { ok: true as const };
}

/** Grava os textos de um aviso (vazio volta ao padrão). Auditado com os campos que mudaram. */
export async function salvarTextosAviso(evento: Evento, textos: TextosAviso, u: Quem, ctx: Contexto) {
  const atual = await obterConfigNotificacoes();
  const antes = atual.textos[evento] ?? {};
  const depois = lerTextosAviso(textos);
  const mudou = CAMPOS_TEXTO.filter((c) => (antes[c] ?? "") !== (depois[c] ?? ""));
  if (!mudou.length) return { ok: true as const };
  const novosTextos = { ...atual.textos };
  if (Object.keys(depois).length) novosTextos[evento] = depois;
  else delete novosTextos[evento];
  const novo: ConfigNotificacoes = { ...atual, textos: novosTextos };
  await db()
    .insert(configuracao)
    .values({ chave: CHAVE_CONFIG, valor: novo, atualizadoPor: u.nome })
    .onConflictDoUpdate({ target: configuracao.chave, set: { valor: novo, atualizadoEm: new Date(), atualizadoPor: u.nome } });
  await registrar({
    categoria: "acao",
    acao: "notificacoes.texto",
    descricao: `Mudou o texto do e-mail "${INFO_EVENTO[evento].rotulo}": ${mudou.map((c) => ROTULO_CAMPO[c].toLowerCase()).join(", ")}`,
    usuario: u,
    alvo: INFO_EVENTO[evento].rotulo,
    detalhe: { evento, campos: mudou, antes: Object.fromEntries(mudou.map((c) => [c, antes[c] ?? ""])), depois: Object.fromEntries(mudou.map((c) => [c, depois[c] ?? ""])) },
    ip: ctx.ip,
  });
  return { ok: true as const };
}

/* ================================================================ quem precisa de aviso */

type Candidato = { chave: string; evento: Evento; pedidoId: string | null; carrinhoId: string | null; clienteId: string | null };

/** Sem linha para a chave, ou a última tentativa falhou há mais de 5 min e ainda há tentativas. */
const livre = (chave: ReturnType<typeof sql>) => sql`not exists (
  select 1 from "notificacao" n where n."chave" = ${chave}
    and not (n."status" = 'erro' and n."tentativas" < ${MAX_TENTATIVAS} and n."atualizado_em" < now() - make_interval(mins => ${RETENTAR_MINUTOS}))
)`;

const chavePedido = (evento: Evento) => sql`'pedido:' || "pedido"."id" || ${`:${evento}`}`;

/** Condição (SQL) de cada aviso de pedido. Tudo dentro da janela de 24 h. */
function condicao(evento: Exclude<Evento, "carrinho_abandonado">, janela: string) {
  const transicao = (para: string, extra = sql``) =>
    sql`exists (select 1 from "pedido_historico" h where h."pedido_id" = "pedido"."id" and h."para" = ${para} and h."de" is distinct from ${para} and h."quando" >= ${janela}::timestamptz ${extra})`;
  switch (evento) {
    case "pagamento_aprovado":
      return sql`"pedido"."forma_pagamento" <> 'retirada' and "pedido"."status" in ('pago', 'em_separacao', 'faturado', 'enviado', 'entregue') and ${transicao("pago")}`;
    case "pix_lembrete":
      return sql`"pedido"."status" = 'aguardando_pagamento' and "pedido"."criado_em" >= ${janela}::timestamptz and exists (
        select 1 from "pagamento_pix" x where x."pedido_id" = "pedido"."id" and x."status" = 'pendente'
          and x."criado_em" <= now() - make_interval(mins => ${PIX_LEMBRETE_MINUTOS})
          and x."vence_em" >= now() + make_interval(mins => ${PIX_MINIMO_RESTANTE_MINUTOS}))`;
    case "pedido_expirado":
      return sql`"pedido"."status" = 'cancelado' and "pedido"."pago_em" is null and ${transicao("cancelado", sql`and h."motivo" = ${MOTIVO_EXPIRADO}`)}`;
    case "reserva_retirada":
      return sql`"pedido"."forma_pagamento" = 'retirada' and "pedido"."status" = 'aguardando_pagamento' and "pedido"."criado_em" >= ${janela}::timestamptz and "pedido"."expira_em" > now()`;
    case "pronto_retirada":
      return sql`"pedido"."frete_tipo" = 'retirada' and "pedido"."status" = 'faturado' and exists (select 1 from "envio" e where e."pedido_id" = "pedido"."id" and e."pronto_em" >= ${janela}::timestamptz)`;
    case "pedido_enviado":
      return sql`"pedido"."frete_tipo" <> 'retirada' and "pedido"."status" in ('enviado', 'entregue') and exists (select 1 from "envio" e where e."pedido_id" = "pedido"."id" and e."enviado_em" >= ${janela}::timestamptz)`;
  }
}

async function candidatosDePedido(evento: Exclude<Evento, "carrinho_abandonado">, janela: string, limite: number): Promise<Candidato[]> {
  const chave = chavePedido(evento);
  const rs = (await db().execute(sql`
    select ${chave} as chave, "pedido"."id" as pedido_id, "pedido"."cliente_id" as cliente_id from "pedido"
    where ${condicao(evento, janela)} and ${livre(chave)}
    order by "pedido"."criado_em" limit ${limite}`)) as unknown as { chave: string; pedido_id: string; cliente_id: string }[];
  return rs.map((r) => ({ chave: r.chave, evento, pedidoId: r.pedido_id, carrinhoId: null, clienteId: r.cliente_id }));
}

/**
 * Carrinho de cliente logado que aceitou ofertas por e-mail, parado há 1 h (até 24 h), com itens,
 * sem pedido depois da última mudança e sem outro lembrete de carrinho nos últimos 7 dias.
 * A chave leva a hora da última mudança: mexer de novo no carrinho abre um novo lembrete (respeitando os 7 dias).
 */
async function candidatosDeCarrinho(agora: Date, limite: number): Promise<Candidato[]> {
  const ate = new Date(agora.getTime() - CARRINHO_ESPERA_HORAS * 3_600_000).toISOString();
  const desde = new Date(agora.getTime() - JANELA_HORAS * 3_600_000).toISOString();
  const intervalo = new Date(agora.getTime() - CARRINHO_INTERVALO_DIAS * 86_400_000).toISOString();
  const chave = sql`'carrinho:' || c."id" || ':' || floor(extract(epoch from c."atualizado_em") * 1000)::bigint`;
  const rs = (await db().execute(sql`
    select ${chave} as chave, c."id" as carrinho_id, c."cliente_id" as cliente_id
    from "carrinho" c join "cliente" cl on cl."id" = c."cliente_id"
    where cl."marketing_email" and cl."anonimizado_em" is null
      and c."atualizado_em" <= ${ate}::timestamptz and c."atualizado_em" >= ${desde}::timestamptz
      and exists (select 1 from "carrinho_item" i where i."carrinho_id" = c."id")
      and not exists (select 1 from "pedido" p where p."cliente_id" = c."cliente_id" and p."criado_em" >= c."atualizado_em")
      and not exists (select 1 from "notificacao" n where n."cliente_id" = c."cliente_id" and n."evento" = 'carrinho_abandonado'
        and n."criado_em" >= ${intervalo}::timestamptz and n."chave" <> ${chave})
      and ${livre(chave)}
    order by c."atualizado_em" limit ${limite}`)) as unknown as { chave: string; carrinho_id: string; cliente_id: string }[];
  return rs.map((r) => ({ chave: r.chave, evento: "carrinho_abandonado" as const, pedidoId: null, carrinhoId: r.carrinho_id, clienteId: r.cliente_id }));
}

/** Reserva a linha (ou retoma uma que falhou). Falso: outra instância pegou primeiro. */
async function reservar(c: Candidato) {
  const rs = (await db().execute(sql`
    insert into "notificacao" ("chave", "evento", "canal", "pedido_id", "carrinho_id", "cliente_id", "status", "tentativas")
    values (${c.chave}, ${c.evento}, 'email', ${c.pedidoId}, ${c.carrinhoId}, ${c.clienteId}, 'enviando', 1)
    on conflict ("chave") do update set "status" = 'enviando', "tentativas" = "notificacao"."tentativas" + 1, "erro" = null, "atualizado_em" = now()
      where "notificacao"."status" = 'erro' and "notificacao"."tentativas" < ${MAX_TENTATIVAS}
        and "notificacao"."atualizado_em" < now() - make_interval(mins => ${RETENTAR_MINUTOS})
    returning "id"`)) as unknown as { id: string }[];
  return rs[0]?.id ?? null;
}

async function concluir(id: string, status: "enviado" | "bloqueado" | "erro", erro?: string) {
  await db()
    .update(notificacao)
    .set({ status, erro: erro ?? null, enviadoEm: status === "erro" ? null : new Date(), atualizadoEm: new Date() })
    .where(eq(notificacao.id, id));
}

/* ================================================================ dados do e-mail */

async function emailDePedido(evento: Exclude<Evento, "carrinho_abandonado">, pedidoId: string, textos?: TextosAviso): Promise<{ para: string; email: EmailAviso } | null> {
  const [p] = await db().select().from(pedido).where(eq(pedido.id, pedidoId)).limit(1);
  if (!p?.contato?.email) return null;
  const itens = await db()
    .select({ nome: pedidoItem.nome, variacao: pedidoItem.variacaoTexto, qtd: pedidoItem.qtd, preco: pedidoItem.precoUnitarioCentavos, desconto: pedidoItem.descontoCentavos })
    .from(pedidoItem)
    .where(eq(pedidoItem.pedidoId, pedidoId))
    .orderBy(pedidoItem.nome);
  const [e] = await db().select().from(envio).where(eq(envio.pedidoId, pedidoId)).limit(1);
  let pix: { valorCentavos: number; venceEm: Date; comCartao: boolean } | undefined;
  if (evento === "pix_lembrete") {
    const [x] = await db()
      .select({ valor: pagamentoPix.valorCentavos, venceEm: pagamentoPix.venceEm, grupo: pagamentoPix.grupo })
      .from(pagamentoPix)
      .where(and(eq(pagamentoPix.pedidoId, pedidoId), eq(pagamentoPix.status, "pendente")))
      .orderBy(desc(pagamentoPix.criadoEm))
      .limit(1);
    if (!x) return null;
    pix = { valorCentavos: x.valor, venceEm: x.venceEm, comCartao: Boolean(x.grupo) };
  }
  const loja = urlDaLoja();
  const email = emailDoPedido(evento, {
    nome: p.contato.nome,
    numero: p.numero,
    link: `${loja}/pedido/${p.token}`,
    lojaUrl: loja,
    totalCentavos: p.totalCentavos,
    forma: p.formaPagamento,
    retirada: p.freteTipo === "retirada",
    freteNome: p.freteNome,
    prazo: p.fretePrazo,
    itens: itens.map((i): ItemAviso => ({ nome: i.nome, variacao: i.variacao ?? "", qtd: i.qtd, totalCentavos: i.preco * i.qtd - i.desconto })),
    pix,
    reservaAte: p.expiraEm,
    envio: e ? { transportadora: e.transportadora, codigo: e.codigo, nf: e.nf } : undefined,
  }, textos);
  return { para: p.contato.email, email };
}

async function emailDeCarrinho(carrinhoId: string, clienteId: string, textos?: TextosAviso): Promise<{ para: string; email: EmailAviso } | null> {
  const [c] = await db().select({ nome: cliente.nome, email: cliente.email, marketing: cliente.marketingEmail }).from(cliente).where(eq(cliente.id, clienteId)).limit(1);
  if (!c?.email || !c.marketing) return null;
  // só o que ainda está à venda e com estoque (o preço não vai no e-mail: é conferido no carrinho)
  const itens = await db()
    .select({ nome: produto.nome, cor: variacao.cor, tamanho: variacao.tamanho, qtd: carrinhoItem.qtd })
    .from(carrinhoItem)
    .innerJoin(variacao, eq(variacao.id, carrinhoItem.variacaoId))
    .innerJoin(produto, eq(produto.id, variacao.produtoId))
    .where(and(eq(carrinhoItem.carrinhoId, carrinhoId), eq(produto.status, "ativo"), sql`${variacao.estoque} - ${variacao.reservado} > 0`))
    .orderBy(carrinhoItem.adicionadoEm);
  if (!itens.length) return null;
  const email = emailDoCarrinho({
    nome: c.nome,
    itens: itens.map((i) => ({ nome: i.nome, variacao: [i.cor, i.tamanho].filter(Boolean).join(" · "), qtd: i.qtd })),
    link: `${urlDaLoja()}/carrinho/voltar/${carrinhoId}`,
  }, textos);
  return { para: c.email, email };
}

/* ================================================================ rotina */

/**
 * Roda a cada minuto (src/instrumentation.ts). Sem SMTP não faz nada.
 * Para no primeiro erro de envio (SMTP com problema): o resto vai na próxima volta.
 */
export async function rotinaNotificacoes(opcoes: { enviar?: EnviarAviso; agora?: Date; limite?: number } = {}) {
  const enviar = opcoes.enviar ?? enviarAvisoPorEmail;
  if (!opcoes.enviar && !smtpConfigurado()) return { enviados: 0, bloqueados: 0, falhas: 0 };
  const agora = opcoes.agora ?? new Date();
  const limite = opcoes.limite ?? 50;
  const janela = new Date(agora.getTime() - JANELA_HORAS * 3_600_000).toISOString();
  const cfg = await obterConfigNotificacoes();
  const r = { enviados: 0, bloqueados: 0, falhas: 0 };
  for (const evento of EVENTOS) {
    if (!cfg.email[evento]) continue;
    const lista = evento === "carrinho_abandonado" ? await candidatosDeCarrinho(agora, limite) : await candidatosDePedido(evento, janela, limite);
    for (const c of lista) {
      const montado = c.pedidoId ? await emailDePedido(evento as Exclude<Evento, "carrinho_abandonado">, c.pedidoId, cfg.textos[evento]) : await emailDeCarrinho(c.carrinhoId!, c.clienteId!, cfg.textos[evento]);
      if (!montado) continue; // sem e-mail ou sem item disponível: não reserva, confere de novo na próxima volta
      const id = await reservar(c);
      if (!id) continue;
      try {
        const res = await enviar(montado.para, montado.email);
        await concluir(id, res.bloqueado ? "bloqueado" : "enviado");
        if (res.bloqueado) r.bloqueados++;
        else r.enviados++;
      } catch (e) {
        await concluir(id, "erro", limparErro(e instanceof Error ? e.message : String(e)));
        r.falhas++;
        console.log(JSON.stringify({ nivel: "erro", evento: "notificacao.envio_falhou", aviso: evento }));
        return r;
      }
    }
  }
  if (r.enviados || r.bloqueados) console.log(JSON.stringify({ nivel: "info", evento: "notificacao.enviados", ...r }));
  return r;
}

/* ================================================================ painel */

export type LinhaEnvio = { id: string; quando: string; evento: Evento; canal: string; status: string; tentativas: number; erro: string | null; numero: number | null; tipo: "pedido" | "carrinho" };

export async function logEnvios(limite = 100): Promise<LinhaEnvio[]> {
  const rs = await db()
    .select({ id: notificacao.id, quando: notificacao.criadoEm, evento: notificacao.evento, canal: notificacao.canal, status: notificacao.status, tentativas: notificacao.tentativas, erro: notificacao.erro, numero: pedido.numero, pedidoId: notificacao.pedidoId })
    .from(notificacao)
    .leftJoin(pedido, eq(pedido.id, notificacao.pedidoId))
    .orderBy(desc(notificacao.criadoEm))
    .limit(limite);
  return rs.map((r) => ({ id: r.id, quando: r.quando.toISOString(), evento: r.evento as Evento, canal: r.canal, status: r.status, tentativas: r.tentativas, erro: r.erro, numero: r.numero, tipo: r.pedidoId ? "pedido" : "carrinho" }));
}

/** Envios do mês corrente (fuso de São Paulo), por status. */
export async function resumoEnvios() {
  const inicio = sql`date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'`;
  const rs = await db()
    .select({ status: notificacao.status, n: count() })
    .from(notificacao)
    .where(and(eq(notificacao.canal, "email"), gte(notificacao.criadoEm, inicio)))
    .groupBy(notificacao.status);
  const de = (s: string) => rs.find((r) => r.status === s)?.n ?? 0;
  return { enviados: de("enviado"), bloqueados: de("bloqueado"), falhas: de("erro") };
}

export type LinhaRecuperacao = { id: string; tipo: "pix" | "expirado" | "carrinho"; quando: string; cliente: string; numero: number | null; status: string; recuperado: boolean; valorCentavos: number | null };

/**
 * Recuperação de vendas: lembretes dos últimos 30 dias, recuperado = pago em até 7 dias depois do aviso.
 * Pix: o próprio pedido. Pedido cancelado e carrinho: um pedido do cliente feito DEPOIS do aviso
 * (um pedido que já existia não foi trazido pelo e-mail).
 */
export async function recuperacoes(): Promise<{ linhas: LinhaRecuperacao[]; resumo: { lembretes: number; recuperados: number; valorCentavos: number } }> {
  const desde = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const rs = (await db().execute(sql`
    select n."id", n."evento", n."criado_em", n."status", p."numero", cl."nome",
      (select r."total_centavos" from "pedido" r
        where r."cliente_id" = n."cliente_id" and r."pago_em" is not null
          and r."pago_em" >= n."criado_em" and r."pago_em" < n."criado_em" + make_interval(days => ${RECUPERADO_DIAS})
          and (case when n."evento" = 'pix_lembrete' then r."id" = n."pedido_id" else r."criado_em" >= n."criado_em" end)
        order by r."pago_em" limit 1) as "recuperado_centavos"
    from "notificacao" n
    left join "pedido" p on p."id" = n."pedido_id"
    left join "cliente" cl on cl."id" = n."cliente_id"
    where n."evento" in ('pix_lembrete', 'pedido_expirado', 'carrinho_abandonado') and n."criado_em" >= ${desde}::timestamptz
    order by n."criado_em" desc limit 200`)) as unknown as {
    id: string;
    evento: string;
    criado_em: Date | string;
    status: string;
    numero: number | null;
    nome: string | null;
    recuperado_centavos: number | null;
  }[];
  const linhas = rs.map(
    (r): LinhaRecuperacao => ({
      id: r.id,
      tipo: r.evento === "pix_lembrete" ? "pix" : r.evento === "pedido_expirado" ? "expirado" : "carrinho",
      quando: new Date(r.criado_em).toISOString(),
      // só o primeiro nome na tela de marketing
      cliente: (r.nome ?? "").trim().split(/\s+/)[0] || "—",
      numero: r.numero,
      status: r.status,
      recuperado: r.recuperado_centavos !== null,
      valorCentavos: r.recuperado_centavos === null ? null : Number(r.recuperado_centavos),
    }),
  );
  const enviados = linhas.filter((l) => l.status === "enviado");
  const recuperados = enviados.filter((l) => l.recuperado);
  return { linhas, resumo: { lembretes: enviados.length, recuperados: recuperados.length, valorCentavos: recuperados.reduce((s, l) => s + (l.valorCentavos ?? 0), 0) } };
}
