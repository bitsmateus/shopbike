/*
 * Dados da loja (Configurações › Loja): regras puras. Ficam em `configuracao` (chave "loja").
 * Usados no aviso do checkout e nos dados estruturados da página inicial (Google: nome, CNPJ, contato).
 */
import { z } from "zod";
import { cnpjValido } from "@/modules/pedidos/regras";

const texto = (max: number) => z.string().trim().max(max, `Use até ${max} caracteres.`);
const digitos = (s: string) => s.replace(/\D/g, "");

export const DadosLojaSchema = z.object({
  nome: texto(60).min(1, "Informe o nome da loja."),
  razaoSocial: texto(120),
  cnpj: z
    .string()
    .transform(digitos)
    .refine((v) => v === "" || cnpjValido(v), "CNPJ inválido."),
  email: z.union([z.literal(""), z.string().trim().toLowerCase().email("E-mail inválido.").max(120)]),
  whatsapp: z
    .string()
    .transform(digitos)
    .refine((v) => v === "" || v.length === 10 || v.length === 11, "WhatsApp com DDD: 10 ou 11 números."),
  instagram: z
    .string()
    .trim()
    .transform((v) =>
      v
        .replace(/^@+/, "")
        .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
        .replace(/\/+$/, ""),
    )
    .refine((v) => v === "" || /^[A-Za-z0-9._]{1,30}$/.test(v), "Instagram inválido (só o @ da conta)."),
  horario: texto(120),
  endereco: texto(160),
  /** aparece no topo do checkout (ex.: prazo de despacho em feriado); vazio = nada */
  avisoCheckout: texto(300),
});
export type DadosLoja = z.infer<typeof DadosLojaSchema>;

export const DADOS_LOJA_PADRAO: DadosLoja = { nome: "ShopBike", razaoSocial: "", cnpj: "", email: "", whatsapp: "", instagram: "", horario: "", endereco: "", avisoCheckout: "" };

/** Lê o que está salvo; campo ausente ou inválido volta ao padrão (nunca quebra a loja). */
export function lerDadosLoja(valor: unknown): DadosLoja {
  const v = (valor && typeof valor === "object" ? valor : {}) as Record<string, unknown>;
  const r = { ...DADOS_LOJA_PADRAO };
  for (const k of Object.keys(DADOS_LOJA_PADRAO) as (keyof DadosLoja)[]) {
    const campo = DadosLojaSchema.shape[k].safeParse(typeof v[k] === "string" ? v[k] : DADOS_LOJA_PADRAO[k]);
    if (campo.success && (k !== "nome" || campo.data)) r[k] = campo.data;
  }
  return r;
}

export const formatarCnpj = (c: string) => (c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : c);
export const formatarFone = (f: string) => (f.length === 11 ? f.replace(/^(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3") : f.length === 10 ? f.replace(/^(\d{2})(\d{4})(\d{4})$/, "($1) $2-$3") : f);

/** Dados estruturados da página inicial (schema.org Store). Só entra o que foi preenchido. */
export function jsonLdLoja(d: DadosLoja, base: string) {
  return {
    "@context": "https://schema.org",
    "@type": "BicycleStore",
    name: d.nome,
    url: base,
    logo: `${base}/brand/shopbike.png`,
    ...(d.razaoSocial ? { legalName: d.razaoSocial } : {}),
    ...(d.cnpj ? { taxID: formatarCnpj(d.cnpj) } : {}),
    ...(d.email ? { email: d.email } : {}),
    ...(d.whatsapp ? { telephone: `+55${d.whatsapp}` } : {}),
    ...(d.endereco ? { address: d.endereco } : {}),
    ...(d.instagram ? { sameAs: [`https://www.instagram.com/${d.instagram}`] } : {}),
  };
}
