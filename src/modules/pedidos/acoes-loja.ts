"use server";

/*
 * Server functions da loja (sem login): carrinho, CEP e finalizar pedido.
 * O carrinho é achado pelo cookie httpOnly `sb_carrinho`; tudo que volta já vem calculado no servidor.
 * Entrada validada com Zod (CLAUDE.md: validação nas bordas). Nada de dado de cartão passa por aqui.
 */
import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { variacaoIdsPorSku } from "@/modules/loja/repositorio";
import * as repo from "./repositorio";
import { cepValido, FORMAS_PAGAMENTO, MAX_QTD_ITEM, soDigitos, telefoneValido, tipoDocumento } from "./regras";

const COOKIE = "sb_carrinho";
const DIAS = 60;

async function https() {
  const h = await headers();
  return h.get("x-forwarded-proto") === "https" || (process.env.APP_URL ?? "").startsWith("https://");
}

async function idDoCookie() {
  const id = (await cookies()).get(COOKIE)?.value ?? null;
  return (await repo.carrinhoExiste(id)) ? id : null;
}

/** Carrinho do visitante; cria (e grava o cookie) só quando ele põe o primeiro item. */
async function idOuNovo() {
  const id = await idDoCookie();
  if (id) return id;
  const novo = await repo.criarCarrinho();
  (await cookies()).set(COOKIE, novo, { httpOnly: true, secure: await https(), sameSite: "lax", path: "/", maxAge: DIAS * 86_400 });
  await aparelho();
  return novo;
}

/**
 * Identificação do aparelho para a rede de vínculos do antifraude: um código aleatório num cookie
 * de 2 anos, sem nenhum dado pessoal. Sinal fraco (some ao limpar os cookies), nunca decide sozinho.
 */
const COOKIE_APARELHO = "sb_aparelho";
async function aparelho() {
  const jar = await cookies();
  const atual = jar.get(COOKIE_APARELHO)?.value;
  if (atual && /^[A-Za-z0-9_-]{22}$/.test(atual)) return atual;
  const novo = randomBytes(16).toString("base64url");
  jar.set(COOKIE_APARELHO, novo, { httpOnly: true, secure: await https(), sameSite: "lax", path: "/", maxAge: 730 * 86_400 });
  return novo;
}

async function contexto() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, navegador: h.get("user-agent") ?? undefined };
}

const Escolha = z
  .object({
    freteFormaId: z.string().uuid().nullable().optional(),
    forma: z.enum(FORMAS_PAGAMENTO).optional(),
    parcelas: z.number().int().min(1).max(21).optional(),
  })
  .catch({});
type EscolhaEntrada = z.input<typeof Escolha>;

export type RespostaCarrinho = { ok: boolean; erro?: string; aviso?: string | null; visao: repo.VisaoCarrinho };

async function responder(r: { ok: true; aviso: string | null } | { ok: false; erro: string }, escolha?: EscolhaEntrada): Promise<RespostaCarrinho> {
  const visao = await repo.visaoDoCarrinho(await idDoCookie(), Escolha.parse(escolha ?? {}));
  return r.ok ? { ok: true, aviso: r.aviso, visao } : { ok: false, erro: r.erro, visao };
}

export async function lerCarrinho(escolha?: EscolhaEntrada, cep?: string | null): Promise<repo.VisaoCarrinho> {
  const c = typeof cep === "string" && cepValido(cep) ? cep : undefined;
  return repo.visaoDoCarrinho(await idDoCookie(), Escolha.parse(escolha ?? {}), c);
}

const Sku = z.string().trim().min(1).max(80);
const Qtd = z.number().int().min(1).max(MAX_QTD_ITEM);

export async function adicionarAoCarrinho(sku: string, qtd: number): Promise<RespostaCarrinho> {
  const s = Sku.safeParse(sku);
  const q = Qtd.safeParse(qtd);
  if (!s.success || !q.success) return responder({ ok: false, erro: "Quantidade inválida." });
  const variacaoId = (await variacaoIdsPorSku([s.data])).get(s.data);
  if (!variacaoId) return responder({ ok: false, erro: "Este produto não está mais à venda." });
  return responder(await repo.adicionarItem(await idOuNovo(), variacaoId, q.data));
}

/** Carrinho que ficou no navegador (antes do Passo 16): entra no do servidor uma vez. */
export async function trazerCarrinhoDoNavegador(itens: { sku: string; qtd: number }[]): Promise<RespostaCarrinho> {
  const lista = z
    .array(z.object({ sku: Sku, qtd: z.number().int().min(1).max(99) }))
    .max(30)
    .safeParse(itens);
  if (!lista.success || !lista.data.length) return responder({ ok: true, aviso: null });
  const ids = await variacaoIdsPorSku(lista.data.map((i) => i.sku));
  const id = await idOuNovo();
  for (const i of lista.data) {
    const v = ids.get(i.sku);
    if (v) await repo.adicionarItem(id, v, Math.min(i.qtd, MAX_QTD_ITEM));
  }
  return responder({ ok: true, aviso: null });
}

const Id = z.string().uuid();

export async function mudarQuantidade(variacaoId: string, qtd: number, escolha?: EscolhaEntrada): Promise<RespostaCarrinho> {
  const id = await idDoCookie();
  const v = Id.safeParse(variacaoId);
  const q = z.number().int().min(0).max(MAX_QTD_ITEM).safeParse(qtd);
  if (!id || !v.success || !q.success) return responder({ ok: false, erro: "Não deu para mudar a quantidade." }, escolha);
  return responder(await repo.alterarItem(id, v.data, q.data), escolha);
}

export async function tirarDoCarrinho(variacaoId: string, escolha?: EscolhaEntrada): Promise<RespostaCarrinho> {
  const id = await idDoCookie();
  const v = Id.safeParse(variacaoId);
  if (!id || !v.success) return responder({ ok: true, aviso: null }, escolha);
  return responder(await repo.removerItem(id, v.data), escolha);
}

export async function aplicarCupom(codigo: string, escolha?: EscolhaEntrada): Promise<RespostaCarrinho> {
  const id = await idDoCookie();
  const c = z.string().trim().min(1, "Digite o cupom.").max(30).safeParse(codigo);
  if (!c.success) return responder({ ok: false, erro: "Digite o cupom." }, escolha);
  if (!id) return responder({ ok: false, erro: "Seu carrinho está vazio." }, escolha);
  const r = await repo.definirCupom(id, c.data);
  if (!r.ok) return responder(r, escolha);
  const resp = await responder(r, escolha);
  // cupom que existe mas não vale agora: fica guardado (pode passar a valer com mais itens) e a tela explica
  return resp.visao.cupom && !resp.visao.cupom.ok ? { ...resp, ok: false, erro: resp.visao.cupom.mensagem ?? "Cupom não vale para este carrinho." } : resp;
}

export async function tirarCupom(escolha?: EscolhaEntrada): Promise<RespostaCarrinho> {
  const id = await idDoCookie();
  if (id) await repo.definirCupom(id, null);
  return responder({ ok: true, aviso: null }, escolha);
}

export async function calcularFrete(cep: string, escolha?: EscolhaEntrada): Promise<RespostaCarrinho> {
  if (!cepValido(cep)) return responder({ ok: false, erro: "CEP inválido." }, escolha);
  const id = await idDoCookie();
  if (!id) return responder({ ok: false, erro: "Seu carrinho está vazio." }, escolha);
  return responder(await repo.definirCep(id, cep), escolha);
}

/* ---------------------------------------------------------------- CEP → endereço */

const UFS = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"] as const;

/** Endereço pelo CEP (ViaCEP). Fora do ar ou CEP sem rua: o cliente digita. */
export async function enderecoDoCep(cep: string): Promise<{ logradouro: string; bairro: string; cidade: string; uf: string } | null> {
  if (!cepValido(cep)) return null;
  try {
    const r = await fetch(`https://viacep.com.br/ws/${soDigitos(cep)}/json/`, { signal: AbortSignal.timeout(3_000), cache: "force-cache" });
    if (!r.ok) return null;
    const j = (await r.json()) as { erro?: unknown; logradouro?: string; bairro?: string; localidade?: string; uf?: string };
    if (j.erro || !j.localidade || !(UFS as readonly string[]).includes(j.uf ?? "")) return null;
    return { logradouro: j.logradouro ?? "", bairro: j.bairro ?? "", cidade: j.localidade, uf: j.uf! };
  } catch {
    return null;
  }
}

/* ---------------------------------------------------------------- finalizar */

const texto = (min: number, max: number, msg: string) => z.string().trim().min(min, msg).max(max, msg);

const Endereco = z.object({
  destinatario: z.string().trim().max(80).default(""),
  cep: z.string().refine(cepValido, "CEP inválido."),
  logradouro: texto(2, 120, "Informe a rua."),
  numero: texto(1, 20, "Informe o número (ou S/N)."),
  complemento: z.string().trim().max(80).default(""),
  bairro: texto(2, 80, "Informe o bairro."),
  cidade: texto(2, 80, "Informe a cidade."),
  uf: z.enum(UFS, { message: "Escolha o estado." }),
});

const Finalizar = z.object({
  contato: z.object({
    nome: texto(5, 100, "Informe o nome completo.").refine((n) => n.split(/\s+/).length >= 2, "Informe o nome completo."),
    documento: z.string().refine((d) => tipoDocumento(d) !== null, "CPF ou CNPJ inválido."),
    email: z.string().trim().toLowerCase().email("E-mail inválido.").max(120),
    whatsapp: z.string().refine(telefoneValido, "WhatsApp com DDD, por exemplo (48) 99999-0000."),
  }),
  aceitaWhatsapp: z.boolean(),
  endereco: Endereco,
  entrega: Endereco.nullable(),
  freteFormaId: z.string().uuid("Escolha a forma de entrega."),
  forma: z.enum(FORMAS_PAGAMENTO),
  parcelas: z.number().int().min(1).max(21),
  totalEsperado: z.number().int().min(0),
});

export type RespostaFinalizar = { ok: true; token: string } | { ok: false; erro: string; campo?: string; visao?: repo.VisaoCarrinho };

export async function finalizarPedido(entrada: unknown): Promise<RespostaFinalizar> {
  const r = Finalizar.safeParse(entrada);
  if (!r.success) {
    const i = r.error.issues[0];
    return { ok: false, erro: i?.message ?? "Confira os dados.", campo: i?.path.join(".") };
  }
  const id = await idDoCookie();
  if (!id) return { ok: false, erro: "Seu carrinho está vazio." };
  const e = r.data;
  const comNome = (x: z.infer<typeof Endereco>) => ({ ...x, cep: soDigitos(x.cep), destinatario: x.destinatario || e.contato.nome });
  const res = await repo.criarPedido(id, { ...e, endereco: comNome(e.endereco), entrega: e.entrega ? comNome(e.entrega) : null }, { ...(await contexto()), aparelho: await aparelho() });
  if (res.ok) return { ok: true, token: res.token };
  return { ok: false, erro: res.erro, visao: res.mudou ? await repo.visaoDoCarrinho(id, { freteFormaId: e.freteFormaId, forma: e.forma, parcelas: e.parcelas }, e.entrega?.cep ?? e.endereco.cep) : undefined };
}

/** Frete na página do produto, para a variação escolhida (ou a primeira). */
export async function freteDoProduto(sku: string, qtd: number, cep: string) {
  const s = Sku.safeParse(sku);
  if (!s.success || !cepValido(cep)) return { ok: false as const, erro: "CEP inválido." };
  const id = (await variacaoIdsPorSku([s.data])).get(s.data);
  if (!id) return { ok: false as const, erro: "Produto indisponível." };
  const opcoes = await repo.simularFrete(id, Number(qtd) || 1, cep);
  return opcoes.length ? { ok: true as const, opcoes } : { ok: false as const, erro: "Ainda não entregamos neste CEP pelo site. Fale com a gente no WhatsApp." };
}
