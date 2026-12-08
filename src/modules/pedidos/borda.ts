/*
 * Borda da loja (sem login): validação de contato e endereço e o cookie do aparelho. Usado pelo
 * checkout e pelo link de pagamento (Passo 25), para os dois seguirem exatamente as mesmas regras.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { rastreioDosCookies, type RastreioPedido } from "@/modules/rastreio";
import { cepValido, soDigitos, telefoneValido, tipoDocumento } from "./regras";

export const UFS = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"] as const;

export async function https() {
  const h = await headers();
  return h.get("x-forwarded-proto") === "https" || (process.env.APP_URL ?? "").startsWith("https://");
}

/**
 * Identificação do aparelho para a rede de vínculos do antifraude: um código aleatório num cookie
 * de 2 anos, sem nenhum dado pessoal. Sinal fraco (some ao limpar os cookies), nunca decide sozinho.
 */
const COOKIE_APARELHO = "sb_aparelho";
export async function aparelho() {
  const jar = await cookies();
  const atual = jar.get(COOKIE_APARELHO)?.value;
  if (atual && /^[A-Za-z0-9_-]{22}$/.test(atual)) return atual;
  const novo = randomBytes(16).toString("base64url");
  jar.set(COOKIE_APARELHO, novo, { httpOnly: true, secure: await https(), sameSite: "lax", path: "/", maxAge: 730 * 86_400 });
  return novo;
}

/** Consentimento de cookies e ids de navegador (_fbp, _fbc, _ga) para a compra pelo servidor (Passo 26). */
export async function rastreio(): Promise<RastreioPedido> {
  const jar = await cookies();
  return rastreioDosCookies(Object.fromEntries(jar.getAll().map((c) => [c.name, c.value])));
}

export async function contexto() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, navegador: h.get("user-agent") ?? undefined };
}

const texto = (min: number, max: number, msg: string) => z.string().trim().min(min, msg).max(max, msg);

export const Endereco = z.object({
  destinatario: z.string().trim().max(80).default(""),
  cep: z.string().refine(cepValido, "CEP inválido."),
  logradouro: texto(2, 120, "Informe a rua."),
  numero: texto(1, 20, "Informe o número (ou S/N)."),
  complemento: z.string().trim().max(80).default(""),
  bairro: texto(2, 80, "Informe o bairro."),
  cidade: texto(2, 80, "Informe a cidade."),
  uf: z.enum(UFS, { message: "Escolha o estado." }),
});
export type EnderecoEntrada = z.infer<typeof Endereco>;

export const Contato = z.object({
  nome: texto(5, 100, "Informe o nome completo.").refine((n) => n.split(/\s+/).length >= 2, "Informe o nome completo."),
  documento: z.string().refine((d) => tipoDocumento(d) !== null, "CPF ou CNPJ inválido."),
  email: z.string().trim().toLowerCase().email("E-mail inválido.").max(120),
  whatsapp: z.string().refine(telefoneValido, "WhatsApp com DDD, por exemplo (48) 99999-0000."),
});

/** CEP só com dígitos e quem recebe (se vazio, o próprio comprador). */
export const comDestinatario = (x: EnderecoEntrada, nome: string) => ({ ...x, cep: soDigitos(x.cep), destinatario: x.destinatario || nome });
