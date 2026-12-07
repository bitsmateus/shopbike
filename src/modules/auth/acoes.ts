"use server";

/* Server functions de segurança da conta (usadas por telas com JavaScript). */
import { exigirUsuario } from "./index";
import { gerarCodigosRecuperacao } from "./sessao";

/** Gera códigos de recuperação novos e devolve para mostrar uma única vez. */
export async function gerarMeusCodigos() {
  const u = await exigirUsuario({ permitirTrocaPendente: true });
  return gerarCodigosRecuperacao(u.id);
}
