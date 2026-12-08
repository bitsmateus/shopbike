/*
 * Cookie da área do cliente (sb_cliente): httpOnly, SameSite=Lax, 30 dias. Separado do painel (sb_sessao).
 * Só no servidor.
 */
import "server-only";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { clienteDaSessao, criarSessao, encerrarSessao, type ClienteSessao } from "./repositorio";

export const COOKIE_CLIENTE = "sb_cliente";

async function https() {
  const h = await headers();
  return h.get("x-forwarded-proto") === "https" || (process.env.APP_URL ?? "").startsWith("https://");
}

/** Cliente logado nesta requisição (uma consulta só por requisição). */
export const clienteLogado = cache(async (): Promise<ClienteSessao | null> => clienteDaSessao((await cookies()).get(COOKIE_CLIENTE)?.value));

export async function abrirSessao(clienteId: string) {
  const s = await criarSessao(clienteId);
  (await cookies()).set(COOKIE_CLIENTE, s.token, { httpOnly: true, secure: await https(), sameSite: "lax", path: "/", expires: s.expiraEm });
}

export async function fecharSessao() {
  const jar = await cookies();
  await encerrarSessao(jar.get(COOKIE_CLIENTE)?.value);
  jar.delete(COOKIE_CLIENTE);
}
