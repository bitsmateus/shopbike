/*
 * Regras da área do cliente (Passo 23), puras: valem no navegador e no servidor.
 */
import { soDigitos, tipoDocumento } from "@/modules/pedidos/regras";

/** senha errada 5 vezes: 15 minutos sem entrar com senha (o código por e-mail continua) */
export const LIMITE_FALHAS = 5;
export const BLOQUEIO_MINUTOS = 15;
/** código por e-mail: vale 10 minutos, 5 tentativas, no máximo 5 pedidos por hora por cadastro */
export const CODIGO_MINUTOS = 10;
export const CODIGO_TENTATIVAS = 5;
export const CODIGOS_POR_HORA = 5;
export const SESSAO_DIAS = 30;
export const SENHA_MINIMO_CLIENTE = 8;
export const MAX_ENDERECOS = 10;

export const normalizarEmail = (e: string) => (e ?? "").trim().toLowerCase();
export const emailValido = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizarEmail(e)) && e.length <= 200;

/** O que a pessoa digitou no "E-mail ou CPF/CNPJ". */
export type Identificador = { tipo: "email"; email: string } | { tipo: "documento"; documento: string } | null;

export function lerIdentificador(v: string): Identificador {
  const t = (v ?? "").trim();
  if (t.includes("@")) return emailValido(t) ? { tipo: "email", email: normalizarEmail(t) } : null;
  const d = soDigitos(t);
  return tipoDocumento(d) ? { tipo: "documento", documento: d } : null;
}

// CPF/CNPJ com o miolo escondido: para o cliente reconhecer o cadastro sem expor o número
export function mascararDocumento(d: string) {
  const s = soDigitos(d);
  if (s.length === 11) return `${s.slice(0, 3)}.***.***-${s.slice(9)}`;
  if (s.length === 14) return `${s.slice(0, 2)}.***.***/${s.slice(8, 12)}-**`;
  return "***";
}

/** "a***@g***.com" */
export function mascararEmail(e: string) {
  const [u, dominio = ""] = normalizarEmail(e).split("@");
  const [d, ...resto] = dominio.split(".");
  return `${u.slice(0, 1)}***@${d.slice(0, 1)}***${resto.length ? "." + resto.join(".") : ""}`;
}

/** Data de nascimento AAAA-MM-DD, real e de alguém entre 0 e 120 anos. Vazio = sem data. */
export function nascimentoValido(v: string, hoje = new Date()) {
  if (!v) return true;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return false;
  const anos = hoje.getUTCFullYear() - +m[1];
  return d <= hoje && anos <= 120;
}

/**
 * O pedido aparece na área do cliente se foi feito com um e-mail que ele confirmou por código.
 * O pedido é ligado ao cliente pelo documento; sem esta regra, quem cadastrasse o CPF de outra pessoa
 * veria os pedidos dela.
 */
export function pedidoVisivel(emailDoPedido: string, confirmados: string[]) {
  return confirmados.includes(normalizarEmail(emailDoPedido));
}

/** Acrescenta um e-mail aos confirmados (sem repetir; o mais recente primeiro; guarda até 10). */
export function confirmarEmail(confirmados: string[], email: string) {
  const e = normalizarEmail(email);
  return [e, ...confirmados.filter((x) => x !== e)].slice(0, 10);
}

/** Senha do cliente: mínimo de 8, não pode ser o próprio e-mail nem só números do documento. */
export function problemaSenhaCliente(senha: string, extras: { email?: string; documento?: string } = {}) {
  if (senha.length < SENHA_MINIMO_CLIENTE) return `A senha precisa de pelo menos ${SENHA_MINIMO_CLIENTE} caracteres.`;
  if (senha.length > 200) return "Senha longa demais.";
  if (extras.email && senha.toLowerCase() === normalizarEmail(extras.email)) return "A senha não pode ser o seu e-mail.";
  if (extras.documento && soDigitos(senha) === soDigitos(extras.documento) && /^[\d.\-/ ]+$/.test(senha)) return "A senha não pode ser o seu CPF ou CNPJ.";
  return null;
}

export const ROTULO_CONSENTIMENTO = { marketing_email: "Ofertas por e-mail", marketing_whatsapp: "Ofertas pelo WhatsApp" } as const;
export type TipoConsentimento = keyof typeof ROTULO_CONSENTIMENTO;

/** Prazo para responder ao titular (LGPD): a fila do painel conta a partir do pedido. */
export const PRAZO_LGPD_DIAS = 15;
