"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import { exigirUsuarioAcao } from "@/modules/auth";

/** Marca um erro como resolvido (volta a aparecer se acontecer de novo). */
export async function marcarErroResolvido(id: string) {
  const u = await exigirUsuarioAcao("usuarios");
  const b = banco();
  if (!b) return;
  const [e] = await b.db.update(schema.erroSistema).set({ resolvido: true }).where(eq(schema.erroSistema.id, z.string().uuid().parse(id))).returning();
  if (e) await registrar({ categoria: "acao", acao: "sistema.erro_resolvido", descricao: `Marcou como resolvido o erro em ${e.rota}`, usuario: u, alvo: e.rota, detalhe: { ocorrencias: e.ocorrencias } });
  revalidatePath("/admin/sistema");
}
