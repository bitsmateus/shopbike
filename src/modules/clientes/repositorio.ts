/*
 * Área do cliente (Passo 23a): conta, entrada (senha ou código por e-mail), sessão, dados, endereços,
 * favoritos e LGPD. Só no servidor. Nada de senha, código ou token em log; o código e o token só em hash.
 */
import "server-only";
import { randomBytes, randomInt } from "node:crypto";
import { and, desc, eq, gt, isNull, ne, or, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { sha256 } from "@/modules/auth/cripto";
import { conferirFantasma, conferirSenha, gerarHash } from "@/modules/auth/senha";
import { enviarEmail, moldeEmail, smtpConfigurado } from "@/modules/email";
import { cepValido, soDigitos, telefoneValido, tipoDocumento, type StatusPedido } from "@/modules/pedidos/regras";
import {
  BLOQUEIO_MINUTOS,
  CODIGO_MINUTOS,
  CODIGO_TENTATIVAS,
  CODIGOS_POR_HORA,
  confirmarEmail,
  emailValido,
  LIMITE_FALHAS,
  lerIdentificador,
  MAX_ENDERECOS,
  normalizarEmail,
  nascimentoValido,
  problemaSenhaCliente,
  SESSAO_DIAS,
  type TipoConsentimento,
} from "./regras";

const { cliente, clienteSessao, clienteCodigo, clienteEndereco, clienteConsentimento, clienteSolicitacao, favorito, pedido, pedidoItem, produto } = schema;

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

const log = (evento: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ nivel: "info", evento, ...extra }));

/* ----- quem é o cliente ----- */

type Candidato = { id: string; nome: string; email: string; documento: string; senhaHash: string | null; tentativasFalhas: number; bloqueadoAte: Date | null; emailsConfirmados: string[] };

const colunasCandidato = {
  id: cliente.id,
  nome: cliente.nome,
  email: cliente.email,
  documento: cliente.documento,
  senhaHash: cliente.senhaHash,
  tentativasFalhas: cliente.tentativasFalhas,
  bloqueadoAte: cliente.bloqueadoAte,
  emailsConfirmados: cliente.emailsConfirmados,
};

/**
 * Cadastros que batem com o que a pessoa digitou. Pelo e-mail vale o do cadastro e também o de
 * qualquer pedido dele (quem comprou com outro e-mail consegue entrar com aquele).
 */
async function candidatos(identificador: string): Promise<{ lista: Candidato[]; email: string | null } | null> {
  const id = lerIdentificador(identificador);
  if (!id) return null;
  if (id.tipo === "documento") {
    const lista = await db().select(colunasCandidato).from(cliente).where(and(eq(cliente.documento, id.documento), isNull(cliente.anonimizadoEm)));
    return { lista, email: null };
  }
  const lista = await db()
    .select(colunasCandidato)
    .from(cliente)
    .where(
      and(
        isNull(cliente.anonimizadoEm),
        or(
          sql`lower(${cliente.email}) = ${id.email}`,
          sql`exists (select 1 from ${pedido} where ${pedido.clienteId} = ${cliente.id} and lower(${pedido.contato}->>'email') = ${id.email})`,
        ),
      ),
    );
  return { lista, email: id.email };
}

/* ----- sessão ----- */

export type ClienteSessao = { id: string; nome: string; email: string; documento: string; tipo: string };

export async function criarSessao(clienteId: string): Promise<{ token: string; expiraEm: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiraEm = new Date(Date.now() + SESSAO_DIAS * 86_400_000);
  await db().insert(clienteSessao).values({ tokenHash: sha256(token), clienteId, expiraEm });
  return { token, expiraEm };
}

export async function clienteDaSessao(token: string | undefined): Promise<ClienteSessao | null> {
  if (!token || token.length > 100) return null;
  const [l] = await db()
    .select({ id: cliente.id, nome: cliente.nome, email: cliente.email, documento: cliente.documento, tipo: cliente.tipo })
    .from(clienteSessao)
    .innerJoin(cliente, eq(cliente.id, clienteSessao.clienteId))
    .where(and(eq(clienteSessao.tokenHash, sha256(token)), gt(clienteSessao.expiraEm, new Date()), isNull(cliente.anonimizadoEm)));
  return l ?? null;
}

export async function encerrarSessao(token: string | undefined) {
  if (token) await db().delete(clienteSessao).where(eq(clienteSessao.tokenHash, sha256(token)));
}

/* ----- entrar com senha ----- */

export type ResultadoEntrada =
  | { ok: true; clienteId: string }
  | { ok: false; erro: string; precisaDocumento?: boolean };

const ERRO_CREDENCIAIS = "E-mail, CPF/CNPJ ou senha não conferem. Ainda não criou senha? Entre com o código por e-mail.";

export async function entrarComSenha(identificador: string, senha: string): Promise<ResultadoEntrada> {
  const c = await candidatos(identificador);
  if (!c) return { ok: false, erro: "Digite um e-mail ou um CPF/CNPJ válido." };
  if (c.lista.length > 1) return { ok: false, precisaDocumento: true, erro: "Este e-mail está em mais de um cadastro. Entre com o CPF ou CNPJ." };
  const u = c.lista[0];
  if (!u?.senhaHash) {
    await conferirFantasma(senha); // mesmo tempo de resposta: não revela quem tem cadastro
    return { ok: false, erro: ERRO_CREDENCIAIS };
  }
  if (u.bloqueadoAte && u.bloqueadoAte > new Date()) {
    const min = Math.ceil((u.bloqueadoAte.getTime() - Date.now()) / 60_000);
    return { ok: false, erro: `Muitas tentativas com senha errada. Tente de novo em ${min} min ou entre com o código por e-mail.` };
  }
  if (!(await conferirSenha(senha, u.senhaHash))) {
    const falhas = u.tentativasFalhas + 1;
    const bloquear = falhas >= LIMITE_FALHAS;
    await db()
      .update(cliente)
      .set({ tentativasFalhas: bloquear ? 0 : falhas, bloqueadoAte: bloquear ? new Date(Date.now() + BLOQUEIO_MINUTOS * 60_000) : u.bloqueadoAte })
      .where(eq(cliente.id, u.id));
    log(bloquear ? "cliente.bloqueado" : "cliente.senha_errada", { cliente: u.id });
    return { ok: false, erro: bloquear ? `Muitas tentativas com senha errada. Tente de novo em ${BLOQUEIO_MINUTOS} min ou entre com o código por e-mail.` : ERRO_CREDENCIAIS };
  }
  await db().update(cliente).set({ tentativasFalhas: 0, bloqueadoAte: null }).where(eq(cliente.id, u.id));
  return { ok: true, clienteId: u.id };
}

/* ----- código por e-mail ----- */

export type EnviarCodigo = (para: string, codigo: string, finalidade: "entrar" | "cadastro" | "email") => Promise<void>;

const TITULO_CODIGO = { entrar: "Seu código para entrar", cadastro: "Confirme seu cadastro", email: "Confirme seu novo e-mail" } as const;

/** Envio real (SMTP). Os testes passam um envio falso que guarda o código. */
export const enviarCodigoPorEmail: EnviarCodigo = async (para, codigo, finalidade) => {
  const { html, texto } = moldeEmail({
    titulo: TITULO_CODIGO[finalidade],
    paragrafos: [`Seu código é ${codigo}.`, `Ele vale por ${CODIGO_MINUTOS} minutos. Se não foi você que pediu, ignore este e-mail: ninguém entra sem o código.`],
    rodape: "ShopBike · Tubarão/SC. Nunca pedimos este código por telefone ou WhatsApp.",
    painel: false,
  });
  await enviarEmail({ para, assunto: `${codigo} é o seu código ShopBike`, texto, html });
};

async function gerarCodigo(
  clienteId: string,
  para: string,
  finalidade: "entrar" | "cadastro" | "email",
  enviar: EnviarCodigo,
  senhaHash: string | null = null,
): Promise<{ ok: true } | { ok: false; erro: string }> {
  const umaHora = new Date(Date.now() - 3_600_000);
  const [{ n }] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(clienteCodigo)
    .where(and(eq(clienteCodigo.clienteId, clienteId), gt(clienteCodigo.criadoEm, umaHora)));
  if (n >= CODIGOS_POR_HORA) return { ok: false, erro: "Muitos códigos pedidos em pouco tempo. Espere um pouco e tente de novo." };
  if (enviar === enviarCodigoPorEmail && !smtpConfigurado()) return { ok: false, erro: "O envio de e-mail não está configurado. Fale com a loja pelo WhatsApp." };
  const codigo = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // um código vale por vez: os anteriores da mesma finalidade deixam de valer
  await db()
    .update(clienteCodigo)
    .set({ usadoEm: new Date() })
    .where(and(eq(clienteCodigo.clienteId, clienteId), eq(clienteCodigo.finalidade, finalidade), isNull(clienteCodigo.usadoEm)));
  await db()
    .insert(clienteCodigo)
    .values({ clienteId, finalidade, codigoHash: sha256(`${clienteId}:${codigo}`), email: normalizarEmail(para), senhaHash, expiraEm: new Date(Date.now() + CODIGO_MINUTOS * 60_000) });
  try {
    await enviar(para, codigo, finalidade);
  } catch {
    log("cliente.codigo_nao_enviado", { cliente: clienteId, finalidade });
    return { ok: false, erro: "Não conseguimos enviar o e-mail agora. Tente de novo em instantes." };
  }
  return { ok: true };
}

/**
 * Manda o código para entrar. A resposta é a mesma com ou sem cadastro (não revela quem é cliente),
 * a não ser quando o e-mail está em mais de um cadastro: aí pede o CPF/CNPJ.
 */
export async function pedirCodigo(identificador: string, enviar: EnviarCodigo = enviarCodigoPorEmail): Promise<{ ok: true; para: string } | { ok: false; erro: string; precisaDocumento?: boolean }> {
  const c = await candidatos(identificador);
  if (!c) return { ok: false, erro: "Digite um e-mail ou um CPF/CNPJ válido." };
  if (c.lista.length > 1) return { ok: false, precisaDocumento: true, erro: "Este e-mail está em mais de um cadastro. Entre com o CPF ou CNPJ." };
  const u = c.lista[0];
  // pelo documento, o código vai para o e-mail do cadastro; pelo e-mail, para o que a pessoa digitou
  const para = c.email ?? (u ? normalizarEmail(u.email) : "");
  if (!u) return { ok: true, para: c.email ?? "o e-mail do cadastro" };
  const r = await gerarCodigo(u.id, para, "entrar", enviar);
  return r.ok ? { ok: true, para: c.email ?? mascarar(para) } : r;
}

const mascarar = (e: string) => {
  const [u, d = ""] = e.split("@");
  return `${u.slice(0, 2)}***@${d}`;
};

/**
 * Confere o código. Entrar e cadastro abrem a sessão; troca de e-mail muda o e-mail do cadastro.
 * Em todos, o e-mail para onde o código foi passa a ser "confirmado" (a área mostra os pedidos dele).
 */
export async function confirmarCodigo(
  identificador: string,
  codigo: string,
  finalidade: "entrar" | "cadastro" | "email",
  clienteIdDaSessao?: string,
): Promise<ResultadoEntrada> {
  let clienteId = clienteIdDaSessao ?? null;
  if (!clienteId) {
    const c = await candidatos(identificador);
    if (!c || c.lista.length !== 1) return { ok: false, erro: "Código errado ou vencido. Peça um novo." };
    clienteId = c.lista[0].id;
  }
  const [k] = await db()
    .select()
    .from(clienteCodigo)
    .where(and(eq(clienteCodigo.clienteId, clienteId), eq(clienteCodigo.finalidade, finalidade), isNull(clienteCodigo.usadoEm), gt(clienteCodigo.expiraEm, new Date())))
    .orderBy(desc(clienteCodigo.criadoEm))
    .limit(1);
  if (!k || k.tentativas >= CODIGO_TENTATIVAS) return { ok: false, erro: "Código errado ou vencido. Peça um novo." };
  if (k.codigoHash !== sha256(`${clienteId}:${soDigitos(codigo)}`)) {
    const tentativas = k.tentativas + 1;
    await db()
      .update(clienteCodigo)
      .set({ tentativas, usadoEm: tentativas >= CODIGO_TENTATIVAS ? new Date() : null })
      .where(eq(clienteCodigo.id, k.id));
    return { ok: false, erro: tentativas >= CODIGO_TENTATIVAS ? "Código errado 5 vezes. Peça um novo." : "Código errado. Confira o e-mail e tente de novo." };
  }
  await db().transaction(async (tx) => {
    await tx.update(clienteCodigo).set({ usadoEm: new Date() }).where(eq(clienteCodigo.id, k.id));
    const [c] = await tx.select({ confirmados: cliente.emailsConfirmados }).from(cliente).where(eq(cliente.id, clienteId)).for("update");
    const mudar: Partial<typeof cliente.$inferInsert> = { emailsConfirmados: confirmarEmail(c.confirmados, k.email), atualizadoEm: new Date() };
    if (finalidade === "cadastro" && k.senhaHash) Object.assign(mudar, { senhaHash: k.senhaHash, tentativasFalhas: 0, bloqueadoAte: null });
    if (finalidade === "email") mudar.email = k.email;
    // entrou com o código: a senha bloqueada volta a valer
    if (finalidade === "entrar") Object.assign(mudar, { tentativasFalhas: 0, bloqueadoAte: null });
    await tx.update(cliente).set(mudar).where(eq(cliente.id, clienteId));
  });
  return { ok: true, clienteId };
}

/* ----- criar conta ----- */

export type DadosCadastro = { nome: string; documento: string; email: string; whatsapp: string; nascimento: string; senha: string; marketingEmail: boolean; marketingWhatsapp: boolean };

export async function criarConta(d: DadosCadastro, enviar: EnviarCodigo = enviarCodigoPorEmail): Promise<{ ok: true; para: string } | { ok: false; erro: string }> {
  const documento = soDigitos(d.documento);
  const tipo = tipoDocumento(documento);
  if (!tipo) return { ok: false, erro: "CPF ou CNPJ inválido." };
  if (d.nome.trim().length < 3) return { ok: false, erro: "Digite o nome completo." };
  if (!emailValido(d.email)) return { ok: false, erro: "E-mail inválido." };
  if (!telefoneValido(d.whatsapp)) return { ok: false, erro: "WhatsApp inválido (com DDD)." };
  if (!nascimentoValido(d.nascimento)) return { ok: false, erro: "Data de nascimento inválida." };
  const problema = problemaSenhaCliente(d.senha, { email: d.email, documento });
  if (problema) return { ok: false, erro: problema };
  const email = normalizarEmail(d.email);

  const [existe] = await db()
    .select({
      id: cliente.id,
      senhaHash: cliente.senhaHash,
      anonimizadoEm: cliente.anonimizadoEm,
      confirmados: cliente.emailsConfirmados,
      pedidos: sql<number>`(select count(*)::int from "pedido" where "pedido"."cliente_id" = "cliente"."id")`,
    })
    .from(cliente)
    .where(eq(cliente.documento, documento));
  // cadastro começado e nunca confirmado (ex.: e-mail digitado errado): sem senha, sem
  // e-mail confirmado e sem pedido, não há nada a proteger, então a pessoa pode recomeçar
  const abandonado = !!existe && !existe.senhaHash && existe.confirmados.length === 0 && existe.pedidos === 0;
  if (existe && !existe.anonimizadoEm && !abandonado) {
    return { ok: false, erro: existe.senhaHash ? "Já existe uma conta com este CPF/CNPJ. Entre com a senha ou com o código por e-mail." : "Você já comprou com este CPF/CNPJ. Entre com o código que mandamos para o e-mail usado na compra e crie a senha depois." };
  }
  let id: string;
  if (existe) {
    // cadastro apagado a pedido (LGPD) ou abandonado antes do código: começa do zero
    id = existe.id;
    await db()
      .update(cliente)
      .set({ tipo, nome: d.nome.trim(), email, whatsapp: soDigitos(d.whatsapp), nascimento: d.nascimento || null, emailsConfirmados: [], anonimizadoEm: null, atualizadoEm: new Date() })
      .where(eq(cliente.id, id));
  } else {
    const [novo] = await db()
      .insert(cliente)
      .values({ tipo, documento, nome: d.nome.trim(), email, whatsapp: soDigitos(d.whatsapp), nascimento: d.nascimento || null })
      .onConflictDoNothing({ target: cliente.documento })
      .returning({ id: cliente.id });
    if (!novo) return { ok: false, erro: "Já existe uma conta com este CPF/CNPJ." };
    id = novo.id;
  }
  await gravarConsentimentos(id, { marketing_email: d.marketingEmail, marketing_whatsapp: d.marketingWhatsapp }, "cadastro");
  const r = await gerarCodigo(id, email, "cadastro", enviar, await gerarHash(d.senha));
  return r.ok ? { ok: true, para: email } : r;
}

/* ----- dados ----- */

export async function meusDados(clienteId: string) {
  const [c] = await db()
    .select({
      nome: cliente.nome,
      tipo: cliente.tipo,
      documento: cliente.documento,
      email: cliente.email,
      whatsapp: cliente.whatsapp,
      nascimento: cliente.nascimento,
      temSenha: sql<boolean>`${cliente.senhaHash} is not null`,
      marketingEmail: cliente.marketingEmail,
      marketingWhatsapp: cliente.marketingWhatsapp,
      emailsConfirmados: cliente.emailsConfirmados,
      criadoEm: cliente.criadoEm,
    })
    .from(cliente)
    .where(eq(cliente.id, clienteId));
  return c ?? null;
}

export async function gravarConsentimentos(clienteId: string, mudancas: Partial<Record<TipoConsentimento, boolean>>, origem: "checkout" | "cadastro" | "area" | "painel") {
  const linhas = Object.entries(mudancas).filter(([, v]) => typeof v === "boolean") as [TipoConsentimento, boolean][];
  if (!linhas.length) return;
  await db().insert(clienteConsentimento).values(linhas.map(([tipo, aceito]) => ({ clienteId, tipo, aceito, origem })));
  const set: Partial<typeof cliente.$inferInsert> = { atualizadoEm: new Date() };
  for (const [tipo, aceito] of linhas) {
    if (tipo === "marketing_email") set.marketingEmail = aceito;
    if (tipo === "marketing_whatsapp") set.marketingWhatsapp = aceito;
  }
  await db().update(cliente).set(set).where(eq(cliente.id, clienteId));
}

export async function atualizarDados(clienteId: string, d: { nome: string; whatsapp: string; nascimento: string; marketingEmail: boolean; marketingWhatsapp: boolean }): Promise<{ ok: true } | { ok: false; erro: string }> {
  if (d.nome.trim().length < 3) return { ok: false, erro: "Digite o nome completo." };
  if (!telefoneValido(d.whatsapp)) return { ok: false, erro: "WhatsApp inválido (com DDD)." };
  if (!nascimentoValido(d.nascimento)) return { ok: false, erro: "Data de nascimento inválida." };
  const atual = await meusDados(clienteId);
  if (!atual) return { ok: false, erro: "Cadastro não encontrado." };
  await db().update(cliente).set({ nome: d.nome.trim(), whatsapp: soDigitos(d.whatsapp), nascimento: d.nascimento || null, atualizadoEm: new Date() }).where(eq(cliente.id, clienteId));
  // só grava no histórico o consentimento que mudou
  const mudou: Partial<Record<TipoConsentimento, boolean>> = {};
  if (d.marketingEmail !== atual.marketingEmail) mudou.marketing_email = d.marketingEmail;
  if (d.marketingWhatsapp !== atual.marketingWhatsapp) mudou.marketing_whatsapp = d.marketingWhatsapp;
  await gravarConsentimentos(clienteId, mudou, "area");
  return { ok: true };
}

/** Troca ou cria a senha. Quem já tem senha confirma a atual; quem entrou por código cria direto. */
export async function trocarSenha(clienteId: string, atual: string, nova: string): Promise<{ ok: true } | { ok: false; erro: string }> {
  const [c] = await db().select({ senhaHash: cliente.senhaHash, email: cliente.email, documento: cliente.documento }).from(cliente).where(eq(cliente.id, clienteId));
  if (!c) return { ok: false, erro: "Cadastro não encontrado." };
  if (c.senhaHash && !(await conferirSenha(atual, c.senhaHash))) return { ok: false, erro: "A senha atual não confere." };
  const problema = problemaSenhaCliente(nova, { email: c.email, documento: c.documento });
  if (problema) return { ok: false, erro: problema };
  await db().update(cliente).set({ senhaHash: await gerarHash(nova), tentativasFalhas: 0, bloqueadoAte: null, atualizadoEm: new Date() }).where(eq(cliente.id, clienteId));
  return { ok: true };
}

/** Troca de e-mail: o código vai para o e-mail novo; só muda quando ele for confirmado. */
export async function pedirTrocaEmail(clienteId: string, novo: string, enviar: EnviarCodigo = enviarCodigoPorEmail): Promise<{ ok: true } | { ok: false; erro: string }> {
  if (!emailValido(novo)) return { ok: false, erro: "E-mail inválido." };
  return gerarCodigo(clienteId, normalizarEmail(novo), "email", enviar);
}

/* ----- pedidos ----- */

export type MeuPedido = { numero: number; token: string; criadoEm: Date; status: StatusPedido; totalCentavos: number; itens: number; primeiroItem: string };

/** Pedidos do cliente feitos com um e-mail que ele confirmou; `outros` = feitos com outro e-mail (não mostrados). */
export async function meusPedidos(clienteId: string): Promise<{ pedidos: MeuPedido[]; outros: number }> {
  const [c] = await db().select({ confirmados: cliente.emailsConfirmados }).from(cliente).where(eq(cliente.id, clienteId));
  const confirmados = c?.confirmados ?? [];
  const emailDoPedido = sql<string>`lower(${pedido.contato}->>'email')`;
  const todos = await db()
    .select({
      numero: pedido.numero,
      token: pedido.token,
      criadoEm: pedido.criadoEm,
      status: pedido.status,
      totalCentavos: pedido.totalCentavos,
      email: emailDoPedido,
      itens: sql<number>`(select coalesce(sum(${pedidoItem.qtd}), 0)::int from ${pedidoItem} where ${pedidoItem.pedidoId} = "pedido"."id")`,
      primeiroItem: sql<string>`(select ${pedidoItem.nome} from ${pedidoItem} where ${pedidoItem.pedidoId} = "pedido"."id" order by ${pedidoItem.id} limit 1)`,
    })
    .from(pedido)
    .where(eq(pedido.clienteId, clienteId))
    .orderBy(desc(pedido.criadoEm))
    .limit(200);
  const visiveis = todos.filter((p) => confirmados.includes(p.email));
  return {
    pedidos: visiveis.map((p) => ({ numero: p.numero, token: p.token, criadoEm: p.criadoEm, status: p.status as StatusPedido, totalCentavos: p.totalCentavos, itens: p.itens, primeiroItem: p.primeiroItem ?? "" })),
    outros: todos.length - visiveis.length,
  };
}

/* ----- endereços ----- */

export type DadosEndereco = { apelido: string; destinatario: string; cep: string; logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string; principal: boolean };

function conferirEndereco(e: DadosEndereco) {
  if (!e.destinatario.trim()) return "Diga quem recebe.";
  if (!cepValido(e.cep)) return "CEP inválido.";
  if (!e.logradouro.trim() || !e.numero.trim() || !e.bairro.trim() || !e.cidade.trim()) return "Preencha rua, número, bairro e cidade.";
  if (!/^[A-Z]{2}$/.test(e.uf)) return "Escolha o estado.";
  return null;
}

export async function meusEnderecos(clienteId: string) {
  return db().select().from(clienteEndereco).where(eq(clienteEndereco.clienteId, clienteId)).orderBy(desc(clienteEndereco.principal), clienteEndereco.criadoEm);
}

export async function salvarEndereco(clienteId: string, e: DadosEndereco, id?: string): Promise<{ ok: true } | { ok: false; erro: string }> {
  const problema = conferirEndereco(e);
  if (problema) return { ok: false, erro: problema };
  const dados = { ...e, cep: soDigitos(e.cep), apelido: e.apelido.trim().slice(0, 40) };
  return db().transaction(async (tx) => {
    const lista = await tx.select({ id: clienteEndereco.id }).from(clienteEndereco).where(eq(clienteEndereco.clienteId, clienteId)).for("update");
    if (id && !lista.some((x) => x.id === id)) return { ok: false as const, erro: "Endereço não encontrado." };
    if (!id && lista.length >= MAX_ENDERECOS) return { ok: false as const, erro: `Guarde no máximo ${MAX_ENDERECOS} endereços.` };
    // o primeiro endereço é o principal; marcar outro como principal desmarca o anterior
    const principal = dados.principal || lista.length === 0 || (lista.length === 1 && lista[0].id === id);
    if (principal) await tx.update(clienteEndereco).set({ principal: false }).where(and(eq(clienteEndereco.clienteId, clienteId), id ? ne(clienteEndereco.id, id) : sql`true`));
    if (id) await tx.update(clienteEndereco).set({ ...dados, principal }).where(eq(clienteEndereco.id, id));
    else await tx.insert(clienteEndereco).values({ ...dados, principal, clienteId });
    return { ok: true as const };
  });
}

export async function apagarEndereco(clienteId: string, id: string) {
  await db().transaction(async (tx) => {
    const [a] = await tx.delete(clienteEndereco).where(and(eq(clienteEndereco.id, id), eq(clienteEndereco.clienteId, clienteId))).returning({ principal: clienteEndereco.principal });
    if (a?.principal) {
      const [proximo] = await tx.select({ id: clienteEndereco.id }).from(clienteEndereco).where(eq(clienteEndereco.clienteId, clienteId)).orderBy(clienteEndereco.criadoEm).limit(1);
      if (proximo) await tx.update(clienteEndereco).set({ principal: true }).where(eq(clienteEndereco.id, proximo.id));
    }
  });
}

/** Para o checkout: contato e endereço principal de quem está logado. */
export async function dadosParaCheckout(clienteId: string) {
  const d = await meusDados(clienteId);
  if (!d) return null;
  const [end] = await db().select().from(clienteEndereco).where(and(eq(clienteEndereco.clienteId, clienteId), eq(clienteEndereco.principal, true)));
  return {
    contato: { nome: d.nome, documento: d.documento, email: d.email, whatsapp: d.whatsapp },
    endereco: end ? { destinatario: end.destinatario, cep: end.cep, logradouro: end.logradouro, numero: end.numero, complemento: end.complemento, bairro: end.bairro, cidade: end.cidade, uf: end.uf } : null,
  };
}

/* ----- favoritos ----- */

export async function alternarFavorito(clienteId: string, produtoId: string): Promise<boolean> {
  const apagado = await db().delete(favorito).where(and(eq(favorito.clienteId, clienteId), eq(favorito.produtoId, produtoId))).returning();
  if (apagado.length) return false;
  const [p] = await db().select({ id: produto.id }).from(produto).where(eq(produto.id, produtoId));
  if (!p) return false;
  await db().insert(favorito).values({ clienteId, produtoId }).onConflictDoNothing();
  return true;
}

export async function ehFavorito(clienteId: string, produtoId: string) {
  const [f] = await db().select({ p: favorito.produtoId }).from(favorito).where(and(eq(favorito.clienteId, clienteId), eq(favorito.produtoId, produtoId)));
  return !!f;
}

/** Ids dos favoritos, mais recentes primeiro (a tela busca os produtos pela loja). */
export async function meusFavoritos(clienteId: string) {
  const l = await db().select({ produtoId: favorito.produtoId }).from(favorito).where(eq(favorito.clienteId, clienteId)).orderBy(desc(favorito.criadoEm)).limit(200);
  return l.map((x) => x.produtoId);
}

/* ----- LGPD ----- */

/** Tudo o que a loja guarda do cliente, num arquivo. Registra a solicitação como atendida. */
/**
 * Arquivo LGPD com os dados do cliente. Pela área do cliente vão só os pedidos que ele vê (e-mail
 * confirmado); pelo painel, todos os pedidos do cadastro (a equipe confirmou quem pediu).
 */
export async function exportarDados(clienteId: string, pelo: { usuarioId: string } | null = null) {
  const dados = await meusDados(clienteId);
  if (!dados) return null;
  const todosPedidos = async () => ({
    pedidos: await db()
      .select({
        numero: pedido.numero,
        criadoEm: pedido.criadoEm,
        status: pedido.status,
        totalCentavos: pedido.totalCentavos,
        itens: sql<number>`(select coalesce(sum(${pedidoItem.qtd}), 0)::int from ${pedidoItem} where ${pedidoItem.pedidoId} = "pedido"."id")`,
      })
      .from(pedido)
      .where(eq(pedido.clienteId, clienteId))
      .orderBy(desc(pedido.criadoEm)),
  });
  const [enderecos, consentimentos, pedidos, favoritos] = await Promise.all([
    meusEnderecos(clienteId),
    db().select({ tipo: clienteConsentimento.tipo, aceito: clienteConsentimento.aceito, origem: clienteConsentimento.origem, em: clienteConsentimento.criadoEm }).from(clienteConsentimento).where(eq(clienteConsentimento.clienteId, clienteId)).orderBy(clienteConsentimento.criadoEm),
    pelo ? todosPedidos() : meusPedidos(clienteId),
    db().select({ nome: produto.nome, slug: produto.slug, em: favorito.criadoEm }).from(favorito).innerJoin(produto, eq(produto.id, favorito.produtoId)).where(eq(favorito.clienteId, clienteId)),
  ]);
  await db()
    .insert(clienteSolicitacao)
    .values({ clienteId, tipo: "exportar", status: "concluida", concluidoEm: new Date(), concluidoPor: pelo?.usuarioId ?? null, observacao: pelo ? "Exportado pela equipe no painel" : "Baixado pelo cliente na área do cliente" });
  return {
    geradoEm: new Date().toISOString(),
    loja: "ShopBike",
    cadastro: { ...dados, temSenha: undefined },
    enderecos: enderecos.map((e) => ({ apelido: e.apelido, destinatario: e.destinatario, cep: e.cep, logradouro: e.logradouro, numero: e.numero, complemento: e.complemento, bairro: e.bairro, cidade: e.cidade, uf: e.uf, principal: e.principal })),
    consentimentos,
    pedidos: pedidos.pedidos.map((p) => ({ numero: p.numero, data: p.criadoEm, status: p.status, totalCentavos: p.totalCentavos, itens: p.itens })),
    favoritos,
  };
}

/** Pedido de exclusão: a equipe conclui no painel (pedidos e notas ficam pelo prazo da lei). */
export async function pedirExclusao(clienteId: string): Promise<{ ok: true; jaExistia: boolean }> {
  const [aberta] = await db()
    .select({ id: clienteSolicitacao.id })
    .from(clienteSolicitacao)
    .where(and(eq(clienteSolicitacao.clienteId, clienteId), eq(clienteSolicitacao.tipo, "excluir"), eq(clienteSolicitacao.status, "aberta")));
  if (aberta) return { ok: true, jaExistia: true };
  await db().insert(clienteSolicitacao).values({ clienteId, tipo: "excluir" });
  return { ok: true, jaExistia: false };
}

export async function exclusaoPendente(clienteId: string) {
  const [s] = await db()
    .select({ criadoEm: clienteSolicitacao.criadoEm })
    .from(clienteSolicitacao)
    .where(and(eq(clienteSolicitacao.clienteId, clienteId), eq(clienteSolicitacao.tipo, "excluir"), eq(clienteSolicitacao.status, "aberta")));
  return s?.criadoEm ?? null;
}

