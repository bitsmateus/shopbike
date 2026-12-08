/*
 * Leads e "Avise-me quando chegar" (Passo 25): regras puras, sem banco.
 * Lead = contato que aceitou receber ofertas. O texto aceito fica gravado junto (LGPD).
 */
import { z } from "zod";
import { emailValido, normalizarEmail } from "@/modules/clientes/regras";
import { soDigitos, telefoneValido } from "@/modules/pedidos/regras";

export const ORIGENS_LEAD = ["popup", "rodape", "avise_me", "outro"] as const;
export type OrigemLead = (typeof ORIGENS_LEAD)[number];
export const ROTULO_ORIGEM: Record<OrigemLead, string> = { popup: "Pop-up", rodape: "Rodapé", avise_me: "Avise-me", outro: "Outro" };

export const ROTULO_CRM: Record<string, string> = { pendente: "Pendente", enviado: "Enviado", erro: "Erro", ignorado: "Sem WhatsApp" };

/** O texto que a pessoa aceita; vai gravado no lead. Mudou o texto, os novos cadastros gravam o novo. */
export const TEXTO_CONSENTIMENTO = "Aceito receber da ShopBike novidades e promoções por e-mail e WhatsApp. Posso cancelar quando quiser.";

/** Cadastros por aparelho/rede em 1 hora: acima disso, recusa (robô ou abuso). */
export const LIMITE_POR_HORA = 5;

/** WhatsApp só dígitos, com DDD, sem o 55. */
export const normalizarWhatsapp = (v: string) => soDigitos(v).replace(/^55(?=\d{10,11}$)/, "");

export type ContatoLead = { nome: string; email: string | null; whatsapp: string | null };

/** Valida e normaliza o contato. Precisa de e-mail ou WhatsApp (pelo menos um). */
export function lerContato(e: { nome?: string; email?: string; whatsapp?: string }): { ok: true; contato: ContatoLead } | { ok: false; erro: string } {
  const nome = (e.nome ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  const emailBruto = (e.email ?? "").trim();
  const zapBruto = (e.whatsapp ?? "").trim();
  if (!emailBruto && !zapBruto) return { ok: false, erro: "Informe o e-mail ou o WhatsApp." };
  if (emailBruto && !emailValido(emailBruto)) return { ok: false, erro: "E-mail inválido." };
  if (zapBruto && !telefoneValido(zapBruto)) return { ok: false, erro: "WhatsApp com DDD, por exemplo (48) 99999-0000." };
  return { ok: true, contato: { nome, email: emailBruto ? normalizarEmail(emailBruto) : null, whatsapp: zapBruto ? normalizarWhatsapp(zapBruto) : null } };
}

/** "(48) 9****-**12" */
export function mascararWhatsapp(d: string) {
  const s = soDigitos(d);
  if (s.length < 10) return "***";
  return `(${s.slice(0, 2)}) ${s.slice(2, 3)}****-**${s.slice(-2)}`;
}

/** "(48) 99999-0000" */
export function formatarWhatsapp(d: string) {
  const s = soDigitos(d);
  if (s.length === 11) return `(${s.slice(0, 2)}) ${s.slice(2, 7)}-${s.slice(7)}`;
  if (s.length === 10) return `(${s.slice(0, 2)}) ${s.slice(2, 6)}-${s.slice(6)}`;
  return s;
}

/**
 * Célula de CSV segura: entre aspas e, se começar com = + - @ (ou tab/CR), com um apóstrofo na frente,
 * para o Excel não executar como fórmula (injeção de fórmula). O nome vem de quem se cadastrou no site.
 */
export function celulaCsv(v: string | null | undefined) {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

/* ---------------------------------------------------------------- pop-up de captação */

export const CAMPOS_POPUP = ["email", "whatsapp", "ambos"] as const;

export const PopupConfig = z.object({
  ativo: z.boolean(),
  titulo: z.string().trim().min(3, "Informe o título.").max(60, "Título com até 60 letras."),
  texto: z.string().trim().max(160, "Texto com até 160 letras."),
  campo: z.enum(CAMPOS_POPUP),
  botao: z.string().trim().min(2, "Informe o texto do botão.").max(30, "Botão com até 30 letras."),
  /** código de cupom mostrado depois do cadastro (vazio = sem cupom) */
  cupom: z
    .string()
    .trim()
    .toUpperCase()
    .max(30)
    .regex(/^[A-Z0-9_-]*$/, "Cupom só com letras, números, - e _."),
  atrasoSegundos: z.number().int().min(0, "Atraso entre 0 e 300 segundos.").max(300, "Atraso entre 0 e 300 segundos."),
  intervaloDias: z.number().int().min(1, "Frequência entre 1 e 90 dias.").max(90, "Frequência entre 1 e 90 dias."),
});
export type PopupConfig = z.infer<typeof PopupConfig>;

/** Desligado até alguém configurar: o pop-up não aparece sozinho numa loja nova. */
export const POPUP_PADRAO: PopupConfig = {
  ativo: false,
  titulo: "Ganhe 5% na primeira compra",
  texto: "Deixe seu WhatsApp e receba ofertas de bikes e peças.",
  campo: "whatsapp",
  botao: "Quero meu cupom",
  cupom: "",
  atrasoSegundos: 20,
  intervaloDias: 7,
};

/** Lê o que está gravado; o que faltar ou estiver inválido volta ao padrão. */
export function lerPopup(bruto: unknown): PopupConfig {
  const r = PopupConfig.safeParse({ ...POPUP_PADRAO, ...(bruto && typeof bruto === "object" ? bruto : {}) });
  return r.success ? r.data : POPUP_PADRAO;
}

/** O pop-up aparece se está ativo e a última vez (fechado ou cadastrado) passou do intervalo. */
export function devePopup(cfg: Pick<PopupConfig, "ativo" | "intervaloDias">, ultimaVez: number | null, agora: number, jaCadastrou: boolean) {
  if (!cfg.ativo || jaCadastrou) return false;
  if (ultimaVez === null || !Number.isFinite(ultimaVez)) return true;
  return agora - ultimaVez >= cfg.intervaloDias * 86_400_000;
}

/* ---------------------------------------------------------------- avise-me */

/** E-mail de "chegou" para quem pediu aviso: só texto, sem dado pessoal além do próprio e-mail. */
export function emailChegou(produto: { nome: string; variacao: string; url: string }) {
  return {
    assunto: `Chegou: ${produto.nome}`,
    titulo: "O produto que você esperava chegou",
    paragrafos: [`${produto.nome}${produto.variacao ? ` (${produto.variacao})` : ""} voltou ao estoque da ShopBike.`, "O estoque é limitado: garanta o seu antes que acabe de novo."],
    botao: { texto: "Ver o produto", url: produto.url },
    rodape: "Você recebeu este e-mail porque pediu o aviso na página do produto. É um aviso único: não mandaremos outro sobre este produto.",
  };
}

/** "Preta · M" a partir de cor e tamanho. */
export const nomeVariacao = (v: { cor: string; tamanho: string }) => [v.cor, v.tamanho].filter(Boolean).join(" · ");
