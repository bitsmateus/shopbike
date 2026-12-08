"use server";

/*
 * Server functions da área do cliente (Passo 23a). Entrada validada com Zod; quem não está logado
 * recebe { entrar: true } e a tela manda para /conta. Nada de senha ou código em log.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import * as repo from "./repositorio";
import { abrirSessao, clienteLogado, fecharSessao } from "./sessao";

type Res = { ok: true } | { ok: false; erro: string; precisaDocumento?: boolean; entrar?: boolean };

const texto = (max: number) => z.string().max(max);
const Identificador = texto(200);
const Codigo = z.string().regex(/^\d{6}$/, "O código tem 6 números.");
const SEM_LOGIN = { ok: false as const, erro: "Entre na sua conta para continuar.", entrar: true };

function invalido(r: z.ZodSafeParseError<unknown>): Res {
  return { ok: false, erro: r.error.issues[0]?.message ?? "Dados inválidos." };
}

/* ----- entrar e sair ----- */

export async function entrarComSenha(identificador: string, senha: string): Promise<Res> {
  const p = z.object({ i: Identificador, s: texto(200) }).safeParse({ i: identificador, s: senha });
  if (!p.success) return invalido(p);
  const r = await repo.entrarComSenha(p.data.i, p.data.s);
  if (!r.ok) return r;
  await abrirSessao(r.clienteId);
  return { ok: true };
}

export async function pedirCodigo(identificador: string): Promise<Res & { para?: string }> {
  const p = Identificador.safeParse(identificador);
  if (!p.success) return invalido(p);
  return repo.pedirCodigo(p.data);
}

export async function entrarComCodigo(identificador: string, codigo: string): Promise<Res> {
  const p = z.object({ i: Identificador, c: Codigo }).safeParse({ i: identificador, c: codigo });
  if (!p.success) return invalido(p);
  const r = await repo.confirmarCodigo(p.data.i, p.data.c, "entrar");
  if (!r.ok) return r;
  await abrirSessao(r.clienteId);
  return { ok: true };
}

const Cadastro = z.object({
  nome: texto(120),
  documento: texto(20),
  email: texto(200),
  whatsapp: texto(20),
  nascimento: texto(10),
  senha: texto(200),
  marketingEmail: z.boolean(),
  marketingWhatsapp: z.boolean(),
});

export async function criarConta(dados: z.infer<typeof Cadastro>): Promise<Res & { para?: string }> {
  const p = Cadastro.safeParse(dados);
  if (!p.success) return invalido(p);
  return repo.criarConta(p.data);
}

/** Confirma o cadastro (o código vai pelo documento, que é único). */
export async function confirmarCadastro(documento: string, codigo: string): Promise<Res> {
  const p = z.object({ d: texto(20), c: Codigo }).safeParse({ d: documento, c: codigo });
  if (!p.success) return invalido(p);
  const r = await repo.confirmarCodigo(p.data.d, p.data.c, "cadastro");
  if (!r.ok) return r;
  await abrirSessao(r.clienteId);
  return { ok: true };
}

export async function sair() {
  await fecharSessao();
  revalidatePath("/conta");
}

/* ----- dados ----- */

const Dados = z.object({ nome: texto(120), whatsapp: texto(20), nascimento: texto(10), marketingEmail: z.boolean(), marketingWhatsapp: z.boolean() });

export async function salvarDados(dados: z.infer<typeof Dados>): Promise<Res> {
  const c = await clienteLogado();
  if (!c) return SEM_LOGIN;
  const p = Dados.safeParse(dados);
  if (!p.success) return invalido(p);
  const r = await repo.atualizarDados(c.id, p.data);
  revalidatePath("/conta");
  return r;
}

export async function trocarSenha(atual: string, nova: string): Promise<Res> {
  const c = await clienteLogado();
  if (!c) return SEM_LOGIN;
  const p = z.object({ a: texto(200), n: texto(200) }).safeParse({ a: atual, n: nova });
  if (!p.success) return invalido(p);
  return repo.trocarSenha(c.id, p.data.a, p.data.n);
}

export async function pedirNovoEmail(email: string): Promise<Res> {
  const c = await clienteLogado();
  if (!c) return SEM_LOGIN;
  const p = texto(200).safeParse(email);
  if (!p.success) return invalido(p);
  return repo.pedirTrocaEmail(c.id, p.data);
}

export async function confirmarNovoEmail(codigo: string): Promise<Res> {
  const c = await clienteLogado();
  if (!c) return SEM_LOGIN;
  const p = Codigo.safeParse(codigo);
  if (!p.success) return invalido(p);
  const r = await repo.confirmarCodigo("", p.data, "email", c.id);
  revalidatePath("/conta");
  return r.ok ? { ok: true } : r;
}

/* ----- endereços ----- */

const Endereco = z.object({
  apelido: texto(40),
  destinatario: texto(120),
  cep: texto(9),
  logradouro: texto(160),
  numero: texto(20),
  complemento: texto(80),
  bairro: texto(80),
  cidade: texto(80),
  uf: texto(2),
  principal: z.boolean(),
});

export async function salvarEndereco(dados: z.infer<typeof Endereco>, id?: string): Promise<Res> {
  const c = await clienteLogado();
  if (!c) return SEM_LOGIN;
  const p = z.object({ e: Endereco, id: z.string().uuid().optional() }).safeParse({ e: dados, id });
  if (!p.success) return invalido(p);
  const r = await repo.salvarEndereco(c.id, p.data.e, p.data.id);
  revalidatePath("/conta/enderecos");
  return r;
}

export async function apagarEndereco(id: string): Promise<Res> {
  const c = await clienteLogado();
  if (!c) return SEM_LOGIN;
  const p = z.string().uuid().safeParse(id);
  if (!p.success) return invalido(p);
  await repo.apagarEndereco(c.id, p.data);
  revalidatePath("/conta/enderecos");
  return { ok: true };
}

/** Contato e endereço principal para preencher o checkout (null = ninguém logado). */
export async function dadosParaCheckout() {
  const c = await clienteLogado();
  return c ? repo.dadosParaCheckout(c.id) : null;
}

/* ----- favoritos ----- */

export async function favoritar(produtoId: string): Promise<{ ok: true; favorito: boolean } | { ok: false; entrar: true }> {
  const c = await clienteLogado();
  if (!c) return { ok: false, entrar: true };
  const p = z.string().uuid().safeParse(produtoId);
  if (!p.success) return { ok: true, favorito: false };
  const favorito = await repo.alternarFavorito(c.id, p.data);
  revalidatePath("/conta/favoritos");
  return { ok: true, favorito };
}

/** null = ninguém logado (o coração aparece vazio e leva a /conta). */
export async function estadoFavorito(produtoId: string): Promise<boolean | null> {
  const c = await clienteLogado();
  if (!c) return null;
  const p = z.string().uuid().safeParse(produtoId);
  return p.success ? repo.ehFavorito(c.id, p.data) : false;
}

/* ----- LGPD ----- */

export async function pedirExclusao(): Promise<Res & { jaExistia?: boolean }> {
  const c = await clienteLogado();
  if (!c) return SEM_LOGIN;
  const r = await repo.pedirExclusao(c.id);
  revalidatePath("/conta/privacidade");
  return r;
}
