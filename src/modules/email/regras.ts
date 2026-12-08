/*
 * Trava de e-mail fora da produção (Passo 27).
 * Na homologação o banco pode ter clientes de verdade (restauração da Climba ou da produção):
 * fora de APP_AMBIENTE=producao, só recebem e-mail os endereços de EMAIL_PERMITIDOS
 * (lista separada por vírgula; "@dominio.com.br" libera o domínio; "*" libera tudo).
 */
type Env = Record<string, string | undefined>;

export function ambiente(env: Env) {
  return env.APP_AMBIENTE || "local";
}

export function listaPermitidos(env: Env) {
  return (env.EMAIL_PERMITIDOS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function emailLiberado(para: string, env: Env) {
  if (ambiente(env) === "producao") return true;
  const lista = listaPermitidos(env);
  if (lista.includes("*")) return true;
  const e = para.trim().toLowerCase();
  const i = e.lastIndexOf("@");
  if (i < 1) return false;
  const dominio = e.slice(i);
  return lista.some((x) => (x.startsWith("@") ? x === dominio : x === e));
}
