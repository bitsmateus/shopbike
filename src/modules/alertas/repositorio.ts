/*
 * Alertas internos (Passo 24): a rotina olha o estado do banco (histórico do pedido, fila da Bruning,
 * estoque) e grava um alerta por acontecimento (chave única: nunca repete, mesmo com duas instâncias).
 * O sino do painel lê a tabela; o e-mail vai para quem tem a permissão do alerta e não desligou em Minha conta.
 */
import "server-only";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { PERFIL_ADMIN } from "@/modules/auth/permissoes";
import { enviarEmail, moldeEmail, smtpConfigurado } from "@/modules/email";
import { configBruning } from "@/modules/erp-bruning/cliente";
import {
  alertaBruningParada,
  alertaEstoqueBaixo,
  alertaPedidoAnalise,
  alertaPedidoNovo,
  alertaVendaErp,
  emailDoAlerta,
  INFO_ALERTA,
  integracaoParada,
  JANELA_ALERTA_HORAS,
  lerConfigAlertas,
  limparErroAlerta,
  MAX_TENTATIVAS_ALERTA,
  quandoAlerta,
  RETENTAR_ALERTA_MINUTOS,
  type ConfigAlertas,
  type TextoAlerta,
  type TipoAlerta,
} from "./regras";

const { alerta, configuracao, usuario, integracaoLog } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

const urlDoPainel = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
const CHAVE_CONFIG = "alertas";

/* ================================================================ configuração */

export async function obterConfigAlertas(): Promise<ConfigAlertas> {
  const [r] = await db().select({ valor: configuracao.valor }).from(configuracao).where(eq(configuracao.chave, CHAVE_CONFIG)).limit(1);
  return lerConfigAlertas(r?.valor);
}

type Quem = Pick<UsuarioSessao, "id" | "nome">;

async function gravarConfig(novo: ConfigAlertas, u: Quem) {
  await db()
    .insert(configuracao)
    .values({ chave: CHAVE_CONFIG, valor: novo, atualizadoPor: u.nome })
    .onConflictDoUpdate({
      target: configuracao.chave,
      set: { valor: novo, atualizadoEm: new Date(), atualizadoPor: u.nome },
    });
}

export async function ligarAlertaEmail(tipo: TipoAlerta, ligado: boolean, u: Quem, ctx: Contexto) {
  const atual = await obterConfigAlertas();
  if (atual.email[tipo] === ligado) return { ok: true as const };
  await gravarConfig({ ...atual, email: { ...atual.email, [tipo]: ligado } }, u);
  await registrar({
    categoria: "acao",
    acao: "alertas.email",
    descricao: `${ligado ? "Ligou" : "Desligou"} o e-mail do alerta "${INFO_ALERTA[tipo].rotulo}"`,
    usuario: u,
    alvo: INFO_ALERTA[tipo].rotulo,
    detalhe: { tipo, ligado },
    ip: ctx.ip,
  });
  return { ok: true as const };
}

export async function mudarLimiteEstoque(limite: number, u: Quem, ctx: Contexto) {
  const atual = await obterConfigAlertas();
  if (atual.estoqueLimite === limite) return { ok: true as const };
  await gravarConfig({ ...atual, estoqueLimite: limite }, u);
  await registrar({
    categoria: "acao",
    acao: "alertas.estoque_limite",
    descricao: `Mudou o limite do alerta de estoque baixo de ${atual.estoqueLimite} para ${limite}`,
    usuario: u,
    alvo: "Estoque baixo",
    detalhe: { de: atual.estoqueLimite, para: limite },
    ip: ctx.ip,
  });
  return { ok: true as const };
}

/* ================================================================ preferências do usuário */

export async function preferenciaAlertas(usuarioId: string) {
  const [r] = await db().select({ email: usuario.alertasEmail }).from(usuario).where(eq(usuario.id, usuarioId)).limit(1);
  return { email: r?.email ?? true };
}

export async function mudarPreferenciaAlertas(u: Quem, email: boolean, ctx: Contexto) {
  await db().update(usuario).set({ alertasEmail: email }).where(eq(usuario.id, u.id));
  await registrar({
    categoria: "acao",
    acao: "alertas.preferencia",
    descricao: `${email ? "Ligou" : "Desligou"} os alertas por e-mail para si`,
    usuario: u,
    alvo: u.nome,
    detalhe: { email },
    ip: ctx.ip,
  });
  return { ok: true as const };
}

/* ================================================================ detecção */

type Novo = TextoAlerta & {
  chave: string;
  tipo: TipoAlerta;
  pedidoId?: string | null;
};

/** Grava os alertas novos; a chave única ignora os que já existem. Devolve quantos entraram. */
async function gravarAlertas(lista: Novo[], cfg: ConfigAlertas) {
  if (!lista.length) return 0;
  const rs = await db()
    .insert(alerta)
    .values(
      lista.map((a) => ({
        chave: a.chave,
        tipo: a.tipo,
        titulo: a.titulo,
        texto: a.texto,
        link: a.link,
        permissao: INFO_ALERTA[a.tipo].permissao,
        pedidoId: a.pedidoId ?? null,
        // o e-mail é decidido na hora do alerta: ligar depois não manda os antigos
        emailStatus: cfg.email[a.tipo] ? "enviando" : null,
        emailTentativas: 0,
      })),
    )
    .onConflictDoNothing({ target: alerta.chave })
    .returning({ id: alerta.id });
  return rs.length;
}

const transicao = (para: string, janela: string) =>
  sql`exists (select 1 from "pedido_historico" h where h."pedido_id" = p."id" and h."para" = ${para} and h."de" is distinct from ${para} and h."quando" >= ${janela}::timestamptz)`;
const semAlerta = (chave: ReturnType<typeof sql>) => sql`not exists (select 1 from "alerta" a where a."chave" = ${chave})`;

async function pedidosNovos(janela: string, limite: number): Promise<Novo[]> {
  const chave = sql`'pedido:' || p."id" || ':novo'`;
  const rs = (await db().execute(sql`
    select p."id", p."numero", p."total_centavos", p."forma_pagamento", p."parcelas", p."canal", p."frete_tipo",
      (select coalesce(sum(i."qtd"), 0)::int from "pedido_item" i where i."pedido_id" = p."id") as "itens"
    from "pedido" p
    where p."forma_pagamento" <> 'retirada' and p."status" in ('pago', 'em_separacao', 'faturado', 'enviado', 'entregue')
      and ${transicao("pago", janela)} and ${semAlerta(chave)}
    order by p."pago_em" nulls last limit ${limite}`)) as unknown as {
    id: string;
    numero: number;
    total_centavos: number;
    forma_pagamento: string;
    parcelas: number;
    canal: string;
    frete_tipo: string;
    itens: number;
  }[];
  return rs.map((r) => ({
    chave: `pedido:${r.id}:novo`,
    tipo: "pedido_novo",
    pedidoId: r.id,
    ...alertaPedidoNovo({
      numero: r.numero,
      totalCentavos: Number(r.total_centavos),
      forma: r.forma_pagamento,
      parcelas: r.parcelas,
      itens: Number(r.itens),
      retirada: r.frete_tipo === "retirada",
      canal: r.canal,
    }),
  }));
}

async function pedidosEmAnalise(janela: string, limite: number): Promise<Novo[]> {
  const chave = sql`'pedido:' || p."id" || ':analise'`;
  const rs = (await db().execute(sql`
    select p."id", p."numero", p."total_centavos",
      (select a."nota" from "analise_risco" a where a."pedido_id" = p."id" order by a."criado_em" desc limit 1) as "nota"
    from "pedido" p
    where p."status" = 'em_analise' and ${transicao("em_analise", janela)} and ${semAlerta(chave)}
    order by p."criado_em" limit ${limite}`)) as unknown as {
    id: string;
    numero: number;
    total_centavos: number;
    nota: number | null;
  }[];
  return rs.map((r) => ({
    chave: `pedido:${r.id}:analise`,
    tipo: "pedido_analise",
    pedidoId: r.id,
    ...alertaPedidoAnalise({
      numero: r.numero,
      totalCentavos: Number(r.total_centavos),
      nota: r.nota === null ? null : Number(r.nota),
    }),
  }));
}

/** Leitura de produtos parada (um alerta por parada) e vendas que desistiram de ir sozinhas. Sem BRUNING_TOKEN, nada. */
async function integracao(agora: Date, limite: number): Promise<Novo[]> {
  const cfg = configBruning();
  if (!cfg.configurado) return [];
  const novos: Novo[] = [];
  const [ok] = await db()
    .select({ criadoEm: integracaoLog.criadoEm })
    .from(integracaoLog)
    .where(and(eq(integracaoLog.servico, "bruning"), eq(integracaoLog.operacao, "produtos"), inArray(integracaoLog.resultado, ["ok", "aviso"])))
    .orderBy(desc(integracaoLog.criadoEm))
    .limit(1);
  const ultimaOk = ok?.criadoEm ?? null;
  if (integracaoParada(ultimaOk, cfg.intervaloMin, agora))
    novos.push({
      chave: `bruning:produtos:${ultimaOk?.getTime() ?? 0}`,
      tipo: "integracao_parada",
      ...alertaBruningParada(ultimaOk),
    });
  const vendas = (await db().execute(sql`
    select v."pedido_id", v."tentativas", p."numero" from "erp_venda" v join "pedido" p on p."id" = v."pedido_id"
    where v."situacao" = 'erro' and v."proxima_tentativa" is null
      and not exists (select 1 from "alerta" a where a."chave" = 'bruning:venda:' || v."pedido_id" || ':' || v."tentativas")
    order by v."atualizado_em" limit ${limite}`)) as unknown as {
    pedido_id: string;
    tentativas: number;
    numero: number;
  }[];
  for (const v of vendas)
    novos.push({
      chave: `bruning:venda:${v.pedido_id}:${v.tentativas}`,
      tipo: "integracao_parada",
      pedidoId: v.pedido_id,
      ...alertaVendaErp({ numero: v.numero }),
    });
  return novos;
}

/** Variação de produto ativo que ficou com até `limite` unidades à venda depois de um pedido pago nas últimas 24 h. */
async function estoqueBaixo(janela: string, limiteUnidades: number, limite: number): Promise<Novo[]> {
  const chave = sql`'estoque:' || v."id" || ':' || p."id"`;
  const rs = (await db().execute(sql`
    select distinct on (v."id", p."id") v."id" as "variacao_id", p."id" as "pedido_id", pr."id" as "produto_id", pr."nome", v."cor", v."tamanho",
      greatest(v."estoque" - v."reservado", 0) as "restam"
    from "pedido" p
    join "pedido_item" i on i."pedido_id" = p."id"
    join "variacao" v on v."id" = i."variacao_id"
    join "produto" pr on pr."id" = v."produto_id"
    where p."status" in ('pago', 'em_separacao', 'faturado', 'enviado', 'entregue') and ${transicao("pago", janela)}
      and pr."status" = 'ativo' and v."ativo" and v."estoque" - v."reservado" <= ${limiteUnidades}
      and ${semAlerta(chave)}
    limit ${limite}`)) as unknown as {
    variacao_id: string;
    pedido_id: string;
    produto_id: string;
    nome: string;
    cor: string;
    tamanho: string;
    restam: number;
  }[];
  return rs.map((r) => ({
    chave: `estoque:${r.variacao_id}:${r.pedido_id}`,
    tipo: "estoque_baixo",
    pedidoId: r.pedido_id,
    ...alertaEstoqueBaixo({
      produto: r.nome,
      variacao: [r.cor, r.tamanho].filter(Boolean).join(" · "),
      restam: Number(r.restam),
      produtoId: r.produto_id,
    }),
  }));
}

export async function detectarAlertas(opcoes: { agora?: Date; limite?: number } = {}) {
  const agora = opcoes.agora ?? new Date();
  const limite = opcoes.limite ?? 100;
  const janela = new Date(agora.getTime() - JANELA_ALERTA_HORAS * 3_600_000).toISOString();
  const cfg = await obterConfigAlertas();
  const lista = [
    ...(await pedidosNovos(janela, limite)),
    ...(await pedidosEmAnalise(janela, limite)),
    ...(await integracao(agora, limite)),
    ...(await estoqueBaixo(janela, cfg.estoqueLimite, limite)),
  ];
  return gravarAlertas(lista, cfg);
}

/* ================================================================ e-mail para a equipe */

export type EnviarAlerta = (para: string, e: ReturnType<typeof emailDoAlerta>) => Promise<{ bloqueado: boolean }>;
export const enviarAlertaPorEmail: EnviarAlerta = async (para, e) => {
  const { html, texto } = moldeEmail({
    titulo: e.titulo,
    paragrafos: e.paragrafos,
    botao: e.botao,
    rodape: e.rodape,
  });
  return enviarEmail({ para, assunto: e.assunto, texto, html });
};

/** Usuários ativos com a permissão (Administrador tem todas) que não desligaram os alertas por e-mail. */
async function destinatarios(permissao: string) {
  return (await db().execute(sql`
    select u."id", u."email" from "usuario" u join "perfil" pf on pf."nome" = u."perfil"
    where u."ativo" and u."alertas_email" and (u."perfil" = ${PERFIL_ADMIN} or pf."permissoes" ? ${permissao})
    order by u."criado_em"`)) as unknown as { id: string; email: string }[];
}

/** Pega um alerta para enviar: novo (enviando, 0 tentativas) ou que falhou há mais de 5 min com tentativas sobrando. */
async function pegarParaEnviar(id: string) {
  const rs = (await db().execute(sql`
    update "alerta" set "email_status" = 'enviando', "email_tentativas" = "email_tentativas" + 1, "email_erro" = null, "email_atualizado_em" = now()
    where "id" = ${id} and (
      ("email_status" = 'enviando' and "email_tentativas" = 0)
      or ("email_status" = 'erro' and "email_tentativas" < ${MAX_TENTATIVAS_ALERTA} and "email_atualizado_em" < now() - make_interval(mins => ${RETENTAR_ALERTA_MINUTOS})))
    returning "id"`)) as unknown as { id: string }[];
  return rs.length > 0;
}

/**
 * Envia os e-mails pendentes. Sem SMTP não faz nada (o sino continua valendo).
 * Para no primeiro erro (SMTP com problema); a nova tentativa pula quem já recebeu.
 */
export async function enviarAlertasPendentes(opcoes: { enviar?: EnviarAlerta; limite?: number } = {}) {
  const enviar = opcoes.enviar ?? enviarAlertaPorEmail;
  const r = { enviados: 0, bloqueados: 0, falhas: 0 };
  if (!opcoes.enviar && !smtpConfigurado()) return r;
  const pendentes = await db()
    .select({
      id: alerta.id,
      tipo: alerta.tipo,
      titulo: alerta.titulo,
      texto: alerta.texto,
      link: alerta.link,
      permissao: alerta.permissao,
      feitos: alerta.emailFeitos,
    })
    .from(alerta)
    .where(
      sql`(${alerta.emailStatus} = 'enviando' and ${alerta.emailTentativas} = 0) or (${alerta.emailStatus} = 'erro' and ${alerta.emailTentativas} < ${MAX_TENTATIVAS_ALERTA} and ${alerta.emailAtualizadoEm} < now() - make_interval(mins => ${RETENTAR_ALERTA_MINUTOS}))`,
    )
    .orderBy(alerta.criadoEm)
    .limit(opcoes.limite ?? 50);
  for (const a of pendentes) {
    if (!(await pegarParaEnviar(a.id))) continue;
    const para = (await destinatarios(a.permissao)).filter((d) => !a.feitos.includes(d.id));
    const email = emailDoAlerta(
      {
        tipo: a.tipo as TipoAlerta,
        titulo: a.titulo,
        texto: a.texto,
        link: a.link,
      },
      urlDoPainel(),
    );
    const feitos = [...a.feitos];
    let algumEnviado = a.feitos.length > 0;
    try {
      for (const d of para) {
        const res = await enviar(d.email, email);
        feitos.push(d.id);
        if (res.bloqueado) r.bloqueados++;
        else {
          r.enviados++;
          algumEnviado = true;
        }
      }
    } catch (e) {
      await db()
        .update(alerta)
        .set({
          emailStatus: "erro",
          emailFeitos: feitos,
          emailErro: limparErroAlerta(e instanceof Error ? e.message : String(e)),
          emailAtualizadoEm: new Date(),
        })
        .where(eq(alerta.id, a.id));
      r.falhas++;
      console.log(
        JSON.stringify({
          nivel: "erro",
          evento: "alerta.email_falhou",
          tipo: a.tipo,
        }),
      );
      return r;
    }
    const status = !feitos.length ? "sem_destino" : algumEnviado ? "enviado" : "bloqueado";
    await db()
      .update(alerta)
      .set({
        emailStatus: status,
        emailFeitos: feitos,
        emailAtualizadoEm: new Date(),
      })
      .where(eq(alerta.id, a.id));
  }
  if (r.enviados || r.bloqueados) console.log(JSON.stringify({ nivel: "info", evento: "alerta.emails", ...r }));
  return r;
}

/** Roda a cada minuto (src/instrumentation.ts): detecta e depois envia. */
export async function rotinaAlertas(opcoes: { enviar?: EnviarAlerta; agora?: Date } = {}) {
  const novos = await detectarAlertas({ agora: opcoes.agora });
  const email = await enviarAlertasPendentes({ enviar: opcoes.enviar });
  return { novos, ...email };
}

/* ================================================================ sino e painel */

export type AlertaSino = {
  id: string;
  tipo: TipoAlerta;
  titulo: string;
  texto: string;
  link: string | null;
  quando: string;
  novo: boolean;
};

/** Últimos alertas que o usuário pode ver (7 dias) e quantos são novos para ele. */
export async function alertasDoUsuario(u: Pick<UsuarioSessao, "id" | "permissoes">, agora = new Date()): Promise<{ alertas: AlertaSino[]; novos: number }> {
  if (!u.permissoes.length) return { alertas: [], novos: 0 };
  const [eu] = await db().select({ lidos: usuario.alertasLidosEm, criado: usuario.criadoEm }).from(usuario).where(eq(usuario.id, u.id)).limit(1);
  if (!eu) return { alertas: [], novos: 0 };
  const corte = eu.lidos ?? eu.criado;
  const visiveis = and(inArray(alerta.permissao, u.permissoes), gt(alerta.criadoEm, new Date(agora.getTime() - 7 * 86_400_000)));
  const rs = await db().select().from(alerta).where(visiveis).orderBy(desc(alerta.criadoEm)).limit(20);
  const [{ n }] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(alerta)
    .where(and(visiveis, gt(alerta.criadoEm, corte)));
  return {
    alertas: rs.map((a) => ({
      id: a.id,
      tipo: a.tipo as TipoAlerta,
      titulo: a.titulo,
      texto: a.texto,
      link: a.link,
      quando: quandoAlerta(a.criadoEm, agora),
      novo: a.criadoEm > corte,
    })),
    novos: n,
  };
}

export async function marcarAlertasLidos(usuarioId: string) {
  await db().update(usuario).set({ alertasLidosEm: new Date() }).where(eq(usuario.id, usuarioId));
}

export type LinhaAlerta = {
  id: string;
  tipo: TipoAlerta;
  titulo: string;
  texto: string;
  link: string | null;
  criadoEm: string;
  emailStatus: string | null;
  emailErro: string | null;
};

/** Histórico da aba Alertas internos (Configurações › Notificações). */
export async function historicoAlertas(limite = 100): Promise<LinhaAlerta[]> {
  const rs = await db().select().from(alerta).orderBy(desc(alerta.criadoEm)).limit(limite);
  return rs.map((a) => ({
    id: a.id,
    tipo: a.tipo as TipoAlerta,
    titulo: a.titulo,
    texto: a.texto,
    link: a.link,
    criadoEm: a.criadoEm.toISOString(),
    emailStatus: a.emailStatus,
    emailErro: a.emailErro,
  }));
}
