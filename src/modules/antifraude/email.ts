/*
 * Sinais de risco no próprio e-mail (sem consultar serviço externo).
 * Não pune cliente novo: muita gente faz a primeira compra na loja com um e-mail comum.
 * Decisão de 04/12/2026 em docs/DECISOES.md.
 */

/**
 * Amostra de provedores de e-mail descartável.
 * TODO(etapa1): carregar a lista pública completa (ex.: disposable-email-domains) e atualizar por job.
 */
export const DOMINIOS_DESCARTAVEIS = new Set([
  "mailinator.com",
  "yopmail.com",
  "guerrillamail.com",
  "sharklasers.com",
  "10minutemail.com",
  "temp-mail.org",
  "tempmail.com",
  "tempmail.dev",
  "trashmail.com",
  "getnada.com",
  "maildrop.cc",
  "dispostable.com",
  "emailfake.com",
  "throwawaymail.com",
  "mohmal.com",
  "tmail.ws",
]);

const sem = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Parte antes do @, sem o "+etiqueta". */
function usuario(email: string) {
  return sem(email.split("@")[0] ?? "").split("+")[0];
}

export function emailDescartavel(email: string) {
  const dominio = sem(email.split("@")[1] ?? "");
  return DOMINIOS_DESCARTAVEIS.has(dominio) || [...DOMINIOS_DESCARTAVEIS].some((d) => dominio.endsWith("." + d));
}

/**
 * "Cara de gerado": 5 ou mais números seguidos (anos como 1987 têm 4), 5 ou mais consoantes
 * seguidas, ou letras e números misturados três vezes ou mais num trecho (xk7q2pz).
 */
export function emailComCaraDeGerado(email: string) {
  const u = usuario(email);
  if (/\d{5,}/.test(u)) return true;
  if (/[bcdfghjklmnpqrstvwxz]{5,}/.test(u.replace(/[^a-z]/g, "-"))) return true;
  return u.split(/[._-]/).some((t) => t.length >= 6 && (t.match(/[a-z]\d|\d[a-z]/g) ?? []).length >= 3);
}

/** O e-mail lembra o nome? Aceita nome, sobrenome, apelido pelo começo (gabi → Gabriela) ou iniciais (phc). */
export function emailLembraONome(email: string, nome: string) {
  const u = usuario(email);
  const partes = sem(nome).split(/[^a-z]+/).filter((p) => p.length >= 2);
  if (!partes.length) return true;
  const grandes = partes.filter((p) => p.length >= 3);
  if (grandes.some((p) => u.includes(p))) return true;
  const pedacos = u.split(/[^a-z]+/).filter((p) => p.length >= 3);
  if (pedacos.some((pd) => grandes.some((p) => p.startsWith(pd)))) return true;
  const iniciais = sem(nome).split(/[^a-z]+/).filter(Boolean).map((p) => p[0]).join(""); // "Paulo H. Castro" → phc
  return [iniciais, iniciais[0] + (iniciais.at(-1) ?? "")].some((i) => i.length >= 2 && u.startsWith(i));
}

/** Códigos das regras de e-mail que disparam (ver REGRAS_PADRAO em nota.ts). */
export function regrasDoEmail(email: string, nome: string): string[] {
  const r: string[] = [];
  if (emailDescartavel(email)) r.push("email_descartavel");
  if (emailComCaraDeGerado(email)) r.push("email_gerado");
  if (!emailLembraONome(email, nome)) r.push("email_nome_diferente");
  return r;
}
