/*
 * Clientes no painel (Passo 23): lista com oportunidades, perfil, grupos, observações,
 * cadastro pela equipe, exportação e exclusão (LGPD). Tudo que muda algo vai para a auditoria.
 *
 * A lista calcula os segmentos em memória sobre números leves da base inteira (sem dado pessoal):
 * o "top 20%" depende de todos. Até algumas dezenas de milhares de clientes isso leva milissegundos;
 * se a base crescer muito, os critérios descem para o SQL.
 */
import "server-only";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import { soDigitos, telefoneValido, tipoDocumento, type StatusPedido } from "@/modules/pedidos/regras";
import { aniversarioNaSemana, diaMesHoje, ehSegmento, limiteTop, segmentosDoCliente, STATUS_COMPRA, ticketMedio, type Segmento } from "./oportunidades";
import { emailValido, nascimentoValido, normalizarEmail } from "./regras";
import { enviarEmail, moldeEmail, smtpConfigurado } from "@/modules/email";
import { exportarDados } from "./repositorio";

const { cliente, clienteGrupo, clienteEndereco, clienteConsentimento, clienteSolicitacao, clienteSessao, clienteCodigo, favorito, pedido, pedidoItem, usuario } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

export type Quem = { id: string; nome: string };
export type Ctx = { ip?: string };
type Resultado<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

const POR_PAGINA = 50;

const compra = sql.raw(`(${STATUS_COMPRA.map((s) => `'${s}'`).join(", ")})`);

/* ---------------------------------------------------------------- lista */

export type Coluna = "pedidos" | "totalGasto" | "ticket" | "ultimaCompra" | "criadoEm";
export type FiltroLista = { q?: string; grupo?: string; segmento?: Segmento | null; marketing?: boolean; ordem?: Coluna; dir?: "asc" | "desc"; pagina?: number };

type Numeros = { id: string; grupoId: string | null; marketing: boolean; nascimento: string | null; criadoEm: Date; pedidos: number; totalGasto: number; ultimaCompra: Date | null; segmentos: Segmento[] };

/** Números de todos os clientes ativos (sem nome, e-mail nem documento). */
async function numerosDaBase(hoje: Date): Promise<Numeros[]> {
  const linhas = await db()
    .select({
      id: cliente.id,
      grupoId: cliente.grupoId,
      marketing: sql<boolean>`(${cliente.marketingEmail} or ${cliente.marketingWhatsapp})`,
      nascimento: cliente.nascimento,
      criadoEm: cliente.criadoEm,
      pedidos: sql<number>`count(${pedido.id}) filter (where ${pedido.status} in ${compra})::int`,
      totalGasto: sql<string>`coalesce(sum(${pedido.totalCentavos}) filter (where ${pedido.status} in ${compra}), 0)::bigint`,
      ultimaCompra: sql<string | null>`max(${pedido.criadoEm}) filter (where ${pedido.status} in ${compra})`,
    })
    .from(cliente)
    .leftJoin(pedido, eq(pedido.clienteId, cliente.id))
    .where(isNull(cliente.anonimizadoEm))
    .groupBy(cliente.id);
  const base = linhas.map((l) => ({ ...l, totalGasto: Number(l.totalGasto), ultimaCompra: l.ultimaCompra ? new Date(l.ultimaCompra) : null, segmentos: [] as Segmento[] }));
  const limite = limiteTop(base.map((c) => c.totalGasto));
  for (const c of base) c.segmentos = segmentosDoCliente(c, hoje, limite);
  return base;
}

/** Ids que batem com a busca (nome, e-mail, documento, WhatsApp ou cidade do endereço). */
async function idsDaBusca(q: string): Promise<Set<string>> {
  const termo = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const dig = soDigitos(q);
  const conds: SQL[] = [ilike(cliente.nome, termo), ilike(cliente.email, termo), sql`exists (select 1 from ${clienteEndereco} where ${clienteEndereco.clienteId} = "cliente"."id" and ${clienteEndereco.cidade} ilike ${termo})`];
  // CPF/CNPJ ou telefone só quando a busca é um número (com ou sem pontuação): "Loja 3k8x" não procura nos documentos
  if (dig.length >= 3 && /^[\d\s.\-\/()+]+$/.test(q)) conds.push(sql`${cliente.documento} like ${"%" + dig + "%"}`, sql`${cliente.whatsapp} like ${"%" + dig + "%"}`);
  const r = await db()
    .select({ id: cliente.id })
    .from(cliente)
    .where(and(isNull(cliente.anonimizadoEm), or(...conds)));
  return new Set(r.map((x) => x.id));
}

export type LinhaCliente = {
  id: string;
  nome: string;
  tipo: string;
  documento: string;
  email: string;
  whatsapp: string;
  cidade: string;
  grupo: string;
  marketing: boolean;
  pedidos: number;
  totalGasto: number;
  ticket: number;
  ultimaCompra: Date | null;
  criadoEm: Date;
  segmentos: Segmento[];
  conta: boolean;
};

/** Cidade/UF: endereço principal; sem ele, a entrega do último pedido. */
const cidadeSql = sql<string | null>`coalesce(
  (select ${clienteEndereco.cidade} || '/' || ${clienteEndereco.uf} from ${clienteEndereco} where ${clienteEndereco.clienteId} = "cliente"."id" order by ${clienteEndereco.principal} desc, ${clienteEndereco.criadoEm} limit 1),
  (select (${pedido.entrega}->>'cidade') || '/' || (${pedido.entrega}->>'uf') from ${pedido} where ${pedido.clienteId} = "cliente"."id" and ${pedido.entrega} is not null order by ${pedido.criadoEm} desc limit 1)
)`;

async function detalhesDasLinhas(numeros: Numeros[]): Promise<LinhaCliente[]> {
  if (!numeros.length) return [];
  const ids = numeros.map((n) => n.id);
  const dados = await db()
    .select({ id: cliente.id, nome: cliente.nome, tipo: cliente.tipo, documento: cliente.documento, email: cliente.email, whatsapp: cliente.whatsapp, conta: sql<boolean>`${cliente.senhaHash} is not null`, grupo: clienteGrupo.nome, cidade: cidadeSql })
    .from(cliente)
    .leftJoin(clienteGrupo, eq(clienteGrupo.id, cliente.grupoId))
    .where(inArray(cliente.id, ids));
  const porId = new Map(dados.map((d) => [d.id, d]));
  return numeros.map((n) => {
    const d = porId.get(n.id)!;
    return { ...n, nome: d.nome, tipo: d.tipo, documento: d.documento, email: d.email, whatsapp: d.whatsapp, conta: d.conta, grupo: d.grupo ?? "Varejo", cidade: d.cidade ?? "", ticket: ticketMedio(n) };
  });
}

const valorOrdem = (c: Numeros, col: Coluna) => (col === "ultimaCompra" ? (c.ultimaCompra?.getTime() ?? 0) : col === "criadoEm" ? c.criadoEm.getTime() : col === "ticket" ? ticketMedio(c) : c[col]);

/** Filtra e ordena (sem paginar). Usado pela lista e pela exportação. */
async function filtrar(f: FiltroLista, hoje: Date) {
  const base = await numerosDaBase(hoje);
  const busca = f.q?.trim() ? await idsDaBusca(f.q.trim()) : null;
  const porGrupo = (c: Numeros) => !f.grupo || (f.grupo === "varejo" ? c.grupoId === null : c.grupoId === f.grupo);
  const semSegmento = base.filter((c) => (!busca || busca.has(c.id)) && porGrupo(c) && (!f.marketing || c.marketing));
  const filtrada = f.segmento ? semSegmento.filter((c) => c.segmentos.includes(f.segmento!)) : semSegmento;
  const col = f.ordem ?? "criadoEm";
  const sinal = (f.dir ?? "desc") === "asc" ? 1 : -1;
  filtrada.sort((a, b) => (valorOrdem(a, col) - valorOrdem(b, col)) * sinal || b.criadoEm.getTime() - a.criadoEm.getTime());
  return { base, semSegmento, filtrada };
}

export async function listarClientes(f: FiltroLista, hoje = new Date()) {
  const { base, semSegmento, filtrada } = await filtrar(f, hoje);
  const paginas = Math.max(1, Math.ceil(filtrada.length / POR_PAGINA));
  const pagina = Math.min(Math.max(1, f.pagina ?? 1), paginas);
  const linhas = await detalhesDasLinhas(filtrada.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA));
  // contagem dos segmentos respeita busca, grupo e "só marketing", mas não o próprio segmento
  const porSegmento = {} as Record<Segmento, number>;
  for (const c of semSegmento) for (const s of c.segmentos) porSegmento[s] = (porSegmento[s] ?? 0) + 1;
  const grupos = await listarGrupos();
  const porGrupo = new Map<string | null, number>();
  for (const c of base) porGrupo.set(c.grupoId, (porGrupo.get(c.grupoId) ?? 0) + 1);
  return {
    linhas,
    total: filtrada.length,
    totalBase: base.length,
    pagina,
    paginas,
    porPagina: POR_PAGINA,
    porSegmento,
    grupos: [{ id: "varejo", nome: "Varejo", n: porGrupo.get(null) ?? 0 }, ...grupos.map((g) => ({ id: g.id, nome: g.nome, n: porGrupo.get(g.id) ?? 0 }))],
    valorFiltrado: filtrada.reduce((t, c) => t + c.totalGasto, 0),
    comMarketing: filtrada.filter((c) => c.marketing).length,
  };
}

/** Todas as linhas filtradas (exportação CSV). Registra na auditoria quantos e com quais filtros. */
export async function exportarLista(f: FiltroLista, quem: Quem, ctx: Ctx = {}, hoje = new Date()) {
  const { filtrada } = await filtrar(f, hoje);
  const linhas: LinhaCliente[] = [];
  for (let i = 0; i < filtrada.length; i += 500) linhas.push(...(await detalhesDasLinhas(filtrada.slice(i, i + 500))));
  await registrar({
    categoria: "acesso",
    acao: "clientes.lista_exportada",
    descricao: `Exportou ${linhas.length} ${linhas.length === 1 ? "cliente" : "clientes"} em CSV`,
    usuario: quem,
    detalhe: { filtros: { q: f.q ? "(busca)" : undefined, grupo: f.grupo, segmento: f.segmento, marketing: f.marketing }, total: linhas.length },
    ip: ctx.ip,
  });
  return linhas;
}

/** Números do topo da tela. */
export async function resumoClientes(hoje = new Date()) {
  const { mes, ano } = diaMesHoje(hoje);
  const inicioMes = sql`(make_timestamptz(${ano}, ${mes}, 1, 0, 0, 0, 'America/Sao_Paulo'))`;
  const [r] = await db()
    .select({ total: sql<number>`count(*)::int`, novos: sql<number>`count(*) filter (where ${cliente.criadoEm} >= ${inicioMes})::int` })
    .from(cliente)
    .where(isNull(cliente.anonimizadoEm));
  const nasc = await db()
    .select({ n: cliente.nascimento })
    .from(cliente)
    .where(and(isNull(cliente.anonimizadoEm), sql`${cliente.nascimento} is not null`));
  const [lgpd] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(clienteSolicitacao)
    .where(and(eq(clienteSolicitacao.tipo, "excluir"), eq(clienteSolicitacao.status, "aberta")));
  return { total: r.total, novosNoMes: r.novos, aniversariantesSemana: nasc.filter((x) => aniversarioNaSemana(x.n, hoje)).length, exclusoesAbertas: lgpd.n };
}

/* ---------------------------------------------------------------- LGPD: fila */

export async function exclusoesAbertas() {
  return db()
    .select({ id: clienteSolicitacao.id, clienteId: cliente.id, nome: cliente.nome, criadoEm: clienteSolicitacao.criadoEm })
    .from(clienteSolicitacao)
    .innerJoin(cliente, eq(cliente.id, clienteSolicitacao.clienteId))
    .where(and(eq(clienteSolicitacao.tipo, "excluir"), eq(clienteSolicitacao.status, "aberta")))
    .orderBy(asc(clienteSolicitacao.criadoEm));
}

/* ---------------------------------------------------------------- perfil */

/** Perfil completo. Cada abertura fica na auditoria (acesso a dado pessoal). */
export async function perfilCliente(id: string, quem: Quem, ctx: Ctx = {}) {
  const [c] = await db()
    .select({
      id: cliente.id,
      tipo: cliente.tipo,
      documento: cliente.documento,
      nome: cliente.nome,
      email: cliente.email,
      whatsapp: cliente.whatsapp,
      nascimento: cliente.nascimento,
      conta: sql<boolean>`${cliente.senhaHash} is not null`,
      emailsConfirmados: cliente.emailsConfirmados,
      marketingEmail: cliente.marketingEmail,
      marketingWhatsapp: cliente.marketingWhatsapp,
      anonimizadoEm: cliente.anonimizadoEm,
      grupoId: cliente.grupoId,
      grupo: clienteGrupo.nome,
      observacoes: cliente.observacoes,
      observacoesPor: cliente.observacoesPor,
      observacoesEm: cliente.observacoesEm,
      criadoEm: cliente.criadoEm,
      criadoPor: usuario.nome,
    })
    .from(cliente)
    .leftJoin(clienteGrupo, eq(clienteGrupo.id, cliente.grupoId))
    .leftJoin(usuario, eq(usuario.id, cliente.criadoPor))
    .where(eq(cliente.id, id));
  if (!c) return null;
  const [enderecos, consentimentos, pedidos, solicitacoes, favoritos] = await Promise.all([
    db().select().from(clienteEndereco).where(eq(clienteEndereco.clienteId, id)).orderBy(desc(clienteEndereco.principal), clienteEndereco.criadoEm),
    db().select({ tipo: clienteConsentimento.tipo, aceito: clienteConsentimento.aceito, origem: clienteConsentimento.origem, em: clienteConsentimento.criadoEm }).from(clienteConsentimento).where(eq(clienteConsentimento.clienteId, id)).orderBy(desc(clienteConsentimento.criadoEm)).limit(20),
    db()
      .select({
        id: pedido.id,
        numero: pedido.numero,
        criadoEm: pedido.criadoEm,
        status: pedido.status,
        canal: pedido.canal,
        totalCentavos: pedido.totalCentavos,
        itens: sql<string>`(select string_agg(${pedidoItem.nome}, ' + ' order by ${pedidoItem.id}) from ${pedidoItem} where ${pedidoItem.pedidoId} = "pedido"."id")`,
      })
      .from(pedido)
      .where(eq(pedido.clienteId, id))
      .orderBy(desc(pedido.criadoEm))
      .limit(50),
    db()
      .select({ id: clienteSolicitacao.id, tipo: clienteSolicitacao.tipo, status: clienteSolicitacao.status, observacao: clienteSolicitacao.observacao, criadoEm: clienteSolicitacao.criadoEm, concluidoEm: clienteSolicitacao.concluidoEm, concluidoPor: usuario.nome })
      .from(clienteSolicitacao)
      .leftJoin(usuario, eq(usuario.id, clienteSolicitacao.concluidoPor))
      .where(eq(clienteSolicitacao.clienteId, id))
      .orderBy(desc(clienteSolicitacao.criadoEm)),
    db().select({ n: sql<number>`count(*)::int` }).from(favorito).where(eq(favorito.clienteId, id)),
  ]);
  const pagos = pedidos.filter((p) => (STATUS_COMPRA as readonly string[]).includes(p.status));
  const totalGasto = pagos.reduce((t, p) => t + p.totalCentavos, 0);
  await registrar({ categoria: "acesso", acao: "cliente.perfil_aberto", descricao: c.anonimizadoEm ? "Abriu o perfil de um cliente removido (LGPD)" : `Abriu o perfil de ${c.nome}`, usuario: quem, alvo: `cliente:${id}`, ip: ctx.ip });
  return {
    ...c,
    enderecos,
    consentimentos,
    pedidos: pedidos.map((p) => ({ ...p, status: p.status as StatusPedido, itens: p.itens ?? "" })),
    solicitacoes,
    favoritos: favoritos[0]?.n ?? 0,
    numeros: { totalGasto, pagos: pagos.length, ticket: ticketMedio({ pedidos: pagos.length, totalGasto }), ultimaCompra: pagos[0]?.criadoEm ?? null },
  };
}

/* ---------------------------------------------------------------- cadastro pela equipe */

export type DadosPainel = { nome: string; documento: string; email: string; whatsapp: string; nascimento: string; grupoId: string | null };

function validar(d: Omit<DadosPainel, "documento">): string | null {
  if (d.nome.trim().length < 3) return "Digite o nome completo.";
  if (!emailValido(d.email)) return "E-mail inválido.";
  if (!telefoneValido(d.whatsapp)) return "WhatsApp inválido (com DDD).";
  if (!nascimentoValido(d.nascimento)) return "Data de nascimento inválida.";
  return null;
}

async function grupoExiste(grupoId: string | null) {
  if (!grupoId) return true;
  const [g] = await db().select({ id: clienteGrupo.id }).from(clienteGrupo).where(eq(clienteGrupo.id, grupoId));
  return !!g;
}

/** Cadastro pela equipe (ex.: cliente da loja física, lojista). Consentimento de marketing só o cliente dá. */
export async function criarCliente(d: DadosPainel, quem: Quem, ctx: Ctx = {}): Promise<Resultado<{ id: string }>> {
  const documento = soDigitos(d.documento);
  const tipo = tipoDocumento(documento);
  if (!tipo) return { ok: false, erro: "CPF ou CNPJ inválido." };
  const erro = validar(d);
  if (erro) return { ok: false, erro };
  if (!(await grupoExiste(d.grupoId))) return { ok: false, erro: "Grupo não encontrado." };
  const [novo] = await db()
    .insert(cliente)
    .values({ tipo, documento, nome: d.nome.trim(), email: normalizarEmail(d.email), whatsapp: soDigitos(d.whatsapp), nascimento: d.nascimento || null, grupoId: d.grupoId, criadoPor: quem.id })
    .onConflictDoNothing({ target: cliente.documento })
    .returning({ id: cliente.id });
  if (!novo) return { ok: false, erro: "Este CPF/CNPJ já está cadastrado." };
  await registrar({ categoria: "acao", acao: "cliente.criado", descricao: `Cadastrou o cliente ${d.nome.trim()}`, usuario: quem, alvo: `cliente:${novo.id}`, ip: ctx.ip });
  return { ok: true, id: novo.id };
}

/**
 * Edição pela equipe. Quem já tem conta na loja troca o próprio e-mail (com código): o painel não
 * muda o e-mail de quem tem senha, para ninguém da equipe conseguir desviar o login de um cliente.
 */
export async function editarCliente(id: string, d: Omit<DadosPainel, "documento">, quem: Quem, ctx: Ctx = {}): Promise<Resultado> {
  const [atual] = await db().select({ email: cliente.email, conta: sql<boolean>`${cliente.senhaHash} is not null`, anonimizadoEm: cliente.anonimizadoEm, nome: cliente.nome, whatsapp: cliente.whatsapp, nascimento: cliente.nascimento, grupoId: cliente.grupoId }).from(cliente).where(eq(cliente.id, id));
  if (!atual || atual.anonimizadoEm) return { ok: false, erro: "Cliente não encontrado." };
  const erro = validar(d);
  if (erro) return { ok: false, erro };
  if (!(await grupoExiste(d.grupoId))) return { ok: false, erro: "Grupo não encontrado." };
  const email = normalizarEmail(d.email);
  if (atual.conta && email !== normalizarEmail(atual.email)) return { ok: false, erro: "Este cliente tem conta na loja: o e-mail só muda pela área do cliente, com o código no e-mail novo." };
  const novo = { nome: d.nome.trim(), email, whatsapp: soDigitos(d.whatsapp), nascimento: d.nascimento || null, grupoId: d.grupoId };
  const mudou = (Object.keys(novo) as (keyof typeof novo)[]).filter((k) => (k === "email" ? normalizarEmail(atual.email) !== email : (atual[k] ?? null) !== (novo[k] ?? null)));
  if (!mudou.length) return { ok: true };
  await db()
    .update(cliente)
    .set({ ...novo, atualizadoEm: new Date() })
    .where(eq(cliente.id, id));
  await registrar({ categoria: "acao", acao: "cliente.editado", descricao: `Editou o cadastro de ${novo.nome}`, usuario: quem, alvo: `cliente:${id}`, detalhe: { campos: mudou }, ip: ctx.ip });
  return { ok: true };
}

export async function salvarObservacoes(id: string, texto: string, quem: Quem, ctx: Ctx = {}): Promise<Resultado> {
  const t = texto.trim().slice(0, 2000);
  const r = await db()
    .update(cliente)
    .set({ observacoes: t, observacoesPor: quem.nome, observacoesEm: new Date() })
    .where(and(eq(cliente.id, id), isNull(cliente.anonimizadoEm)))
    .returning({ nome: cliente.nome });
  if (!r.length) return { ok: false, erro: "Cliente não encontrado." };
  await registrar({ categoria: "acao", acao: "cliente.observacoes", descricao: `Alterou as observações de ${r[0].nome}`, usuario: quem, alvo: `cliente:${id}`, ip: ctx.ip });
  return { ok: true };
}

/* ---------------------------------------------------------------- grupos */

export async function listarGrupos() {
  return db().select().from(clienteGrupo).orderBy(asc(clienteGrupo.nome));
}

export async function salvarGrupo(g: { id?: string; nome: string; descricao: string }, quem: Quem, ctx: Ctx = {}): Promise<Resultado<{ id: string }>> {
  const nome = g.nome.trim().replace(/\s+/g, " ");
  if (nome.length < 2 || nome.length > 40) return { ok: false, erro: "O nome do grupo precisa ter de 2 a 40 letras." };
  if (nome.toLowerCase() === "varejo") return { ok: false, erro: "Varejo é quem está sem grupo; escolha outro nome." };
  const [igual] = await db().select({ id: clienteGrupo.id }).from(clienteGrupo).where(sql`lower(${clienteGrupo.nome}) = ${nome.toLowerCase()}`);
  if (igual && igual.id !== g.id) return { ok: false, erro: "Já existe um grupo com esse nome." };
  const descricao = g.descricao.trim().slice(0, 200);
  if (g.id) {
    const r = await db().update(clienteGrupo).set({ nome, descricao }).where(eq(clienteGrupo.id, g.id)).returning({ id: clienteGrupo.id });
    if (!r.length) return { ok: false, erro: "Grupo não encontrado." };
    await registrar({ categoria: "acao", acao: "cliente_grupo.editado", descricao: `Editou o grupo de clientes ${nome}`, usuario: quem, alvo: `cliente_grupo:${g.id}`, ip: ctx.ip });
    return { ok: true, id: g.id };
  }
  const [novo] = await db().insert(clienteGrupo).values({ nome, descricao }).returning({ id: clienteGrupo.id });
  await registrar({ categoria: "acao", acao: "cliente_grupo.criado", descricao: `Criou o grupo de clientes ${nome}`, usuario: quem, alvo: `cliente_grupo:${novo.id}`, ip: ctx.ip });
  return { ok: true, id: novo.id };
}

/** Apagar um grupo devolve os clientes dele para o Varejo. */
export async function apagarGrupo(id: string, quem: Quem, ctx: Ctx = {}): Promise<Resultado<{ clientes: number }>> {
  return db().transaction(async (tx) => {
    const [g] = await tx.select().from(clienteGrupo).where(eq(clienteGrupo.id, id)).for("update");
    if (!g) return { ok: false as const, erro: "Grupo não encontrado." };
    const movidos = await tx.update(cliente).set({ grupoId: null }).where(eq(cliente.grupoId, id)).returning({ id: cliente.id });
    await tx.delete(clienteGrupo).where(eq(clienteGrupo.id, id));
    await registrar({ categoria: "acao", acao: "cliente_grupo.apagado", descricao: `Apagou o grupo de clientes ${g.nome} (${movidos.length} voltaram para o Varejo)`, usuario: quem, alvo: `cliente_grupo:${id}`, ip: ctx.ip });
    return { ok: true as const, clientes: movidos.length };
  });
}

/* ---------------------------------------------------------------- LGPD */

export async function exportarCliente(id: string, quem: Quem, ctx: Ctx = {}) {
  const [c] = await db().select({ nome: cliente.nome, anonimizadoEm: cliente.anonimizadoEm }).from(cliente).where(eq(cliente.id, id));
  if (!c || c.anonimizadoEm) return null;
  const dados = await exportarDados(id, { usuarioId: quem.id });
  await registrar({ categoria: "acesso", acao: "cliente.dados_exportados", descricao: `Exportou os dados de ${c.nome} (LGPD)`, usuario: quem, alvo: `cliente:${id}`, ip: ctx.ip });
  return dados;
}

/**
 * Exclusão (LGPD): apaga nome, documento, contatos, nascimento, senha, endereços, favoritos,
 * sessões e observações. Os pedidos ficam como estão pelo prazo legal (fiscal e antifraude),
 * sem uso para marketing. Conclui o pedido de exclusão aberto, se houver.
 */
export async function anonimizarCliente(id: string, confirmacao: string, quem: Quem, ctx: Ctx = {}, aviso: Aviso = avisoPorEmail): Promise<Resultado> {
  const r = await db().transaction(async (tx) => {
    const [c] = await tx.select({ nome: cliente.nome, email: cliente.email, anonimizadoEm: cliente.anonimizadoEm, marketingEmail: cliente.marketingEmail, marketingWhatsapp: cliente.marketingWhatsapp }).from(cliente).where(eq(cliente.id, id)).for("update");
    if (!c || c.anonimizadoEm) return { ok: false as const, erro: "Cliente não encontrado ou já removido." };
    if (confirmacao.trim().toLowerCase() !== c.nome.trim().toLowerCase()) return { ok: false as const, erro: "Digite o nome do cliente exatamente como aparece para confirmar." };
    await tx
      .update(cliente)
      .set({
        nome: "Cliente removido",
        documento: `removido:${id}`,
        email: "",
        whatsapp: "",
        nascimento: null,
        senhaHash: null,
        emailsConfirmados: [],
        tentativasFalhas: 0,
        bloqueadoAte: null,
        marketingEmail: false,
        marketingWhatsapp: false,
        grupoId: null,
        observacoes: "",
        observacoesPor: null,
        observacoesEm: null,
        anonimizadoEm: new Date(),
        atualizadoEm: new Date(),
      })
      .where(eq(cliente.id, id));
    await tx.delete(clienteEndereco).where(eq(clienteEndereco.clienteId, id));
    await tx.delete(favorito).where(eq(favorito.clienteId, id));
    // avaliações e perguntas ficam (são do produto), sem o nome de quem escreveu
    await tx.update(schema.avaliacao).set({ nomePublico: "Cliente", clienteId: null }).where(eq(schema.avaliacao.clienteId, id));
    await tx.update(schema.pergunta).set({ nomePublico: "Cliente", clienteId: null }).where(eq(schema.pergunta.clienteId, id));
    await tx.delete(clienteSessao).where(eq(clienteSessao.clienteId, id));
    await tx.delete(clienteCodigo).where(eq(clienteCodigo.clienteId, id));
    const recusas = (["marketing_email", "marketing_whatsapp"] as const).filter((t) => (t === "marketing_email" ? c.marketingEmail : c.marketingWhatsapp));
    if (recusas.length) await tx.insert(clienteConsentimento).values(recusas.map((tipo) => ({ clienteId: id, tipo, aceito: false, origem: "painel" })));
    const concluidas = await tx
      .update(clienteSolicitacao)
      .set({ status: "concluida", concluidoPor: quem.id, concluidoEm: new Date(), observacao: "Dados removidos pela equipe" })
      .where(and(eq(clienteSolicitacao.clienteId, id), eq(clienteSolicitacao.tipo, "excluir"), eq(clienteSolicitacao.status, "aberta")))
      .returning({ id: clienteSolicitacao.id });
    if (!concluidas.length) await tx.insert(clienteSolicitacao).values({ clienteId: id, tipo: "excluir", status: "concluida", concluidoPor: quem.id, concluidoEm: new Date(), observacao: "Removido pela equipe, sem pedido pela loja" });
    return { ok: true as const, email: c.email, aPedido: concluidas.length > 0 };
  });
  if (!r.ok) return r;
  if (r.aPedido) await avisarCliente(r.email, "Seus dados foram removidos", ["Concluímos o seu pedido de exclusão: apagamos o seu cadastro, endereços e favoritos, e você não recebe mais ofertas.", "Os dados dos pedidos e das notas fiscais ficam guardados pelo prazo que a lei exige, sem uso para ofertas. Se quiser comprar de novo, é só criar uma conta nova."], aviso);
  // o nome não vai para a auditoria: o registro fica só com o id
  await registrar({ categoria: "acao", acao: "cliente.anonimizado", descricao: r.aPedido ? "Removeu os dados de um cliente a pedido dele (LGPD)" : "Removeu os dados de um cliente (LGPD)", usuario: quem, alvo: `cliente:${id}`, ip: ctx.ip });
  return { ok: true };
}

export async function recusarExclusao(solicitacaoId: string, motivo: string, quem: Quem, ctx: Ctx = {}, aviso: Aviso = avisoPorEmail): Promise<Resultado> {
  const m = motivo.trim();
  if (m.length < 5) return { ok: false, erro: "Explique o motivo (o cliente tem direito de saber)." };
  const r = await db()
    .update(clienteSolicitacao)
    .set({ status: "recusada", observacao: m.slice(0, 500), concluidoPor: quem.id, concluidoEm: new Date() })
    .where(and(eq(clienteSolicitacao.id, solicitacaoId), eq(clienteSolicitacao.tipo, "excluir"), eq(clienteSolicitacao.status, "aberta")))
    .returning({ clienteId: clienteSolicitacao.clienteId });
  if (!r.length) return { ok: false, erro: "Pedido de exclusão não encontrado ou já resolvido." };
  const [c] = await db().select({ email: cliente.email }).from(cliente).where(eq(cliente.id, r[0].clienteId));
  await avisarCliente(c?.email ?? "", "Sobre o seu pedido de exclusão", ["Não conseguimos concluir a exclusão dos seus dados agora pelo motivo abaixo:", m.slice(0, 500), "Se tiver dúvida, responda este e-mail ou fale com a loja pelo WhatsApp."], aviso);
  await registrar({ categoria: "acao", acao: "cliente.exclusao_recusada", descricao: "Recusou um pedido de exclusão de dados (LGPD)", usuario: quem, alvo: `cliente:${r[0].clienteId}`, detalhe: { motivo: m.slice(0, 500) }, ip: ctx.ip });
  return { ok: true };
}

/** Aviso ao cliente sobre o pedido de exclusão. Sem SMTP ou com falha, a ação segue (fica no log, sem dado pessoal). */
async function avisarCliente(para: string, titulo: string, paragrafos: string[], aviso: Aviso) {
  if (!para || !emailValido(para)) return;
  try {
    await aviso(para, titulo, paragrafos);
  } catch {
    console.log(JSON.stringify({ nivel: "aviso", evento: "cliente.aviso_lgpd_nao_enviado" }));
  }
}

export type Aviso = (para: string, titulo: string, paragrafos: string[]) => Promise<void>;
export const avisoPorEmail: Aviso = async (para, titulo, paragrafos) => {
  if (!smtpConfigurado()) throw new Error("SMTP não configurado");
  const { html, texto } = moldeEmail({ titulo, paragrafos, rodape: "ShopBike · Tubarão/SC", painel: false });
  await enviarEmail({ para, assunto: `${titulo} · ShopBike`, texto, html });
};

/* ---------------------------------------------------------------- filtros da URL */

const COLUNAS: Coluna[] = ["pedidos", "totalGasto", "ticket", "ultimaCompra", "criadoEm"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Filtros da lista a partir da URL (?q=&grupo=&seg=&mkt=1&ordem=&dir=&p=), já validados. */
export function lerFiltro(sp: Record<string, string | string[] | undefined>): FiltroLista {
  const um = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]) ?? "";
  const grupo = um("grupo");
  const seg = um("seg");
  const ordem = um("ordem") as Coluna;
  return {
    q: um("q").slice(0, 80),
    grupo: grupo === "varejo" || UUID.test(grupo) ? grupo : "",
    segmento: ehSegmento(seg) ? seg : null,
    marketing: um("mkt") === "1",
    ordem: COLUNAS.includes(ordem) ? ordem : undefined,
    dir: um("dir") === "asc" ? "asc" : "desc",
    pagina: Math.max(1, Number.parseInt(um("p"), 10) || 1),
  };
}
