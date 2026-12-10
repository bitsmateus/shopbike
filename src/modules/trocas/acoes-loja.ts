"use server";

/* Pedido de troca pela área do cliente (Passo 23). Só pedidos do próprio cliente, com e-mail confirmado. */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clienteLogado } from "@/modules/clientes/sessao";
import * as repo from "./repositorio";
import { TIPOS_ABERTOS } from "./regras";

const Entrada = z.object({
  tipo: z.enum(TIPOS_ABERTOS, "A ShopBike não faz troca; peça a devolução."),
  motivoId: z.string().uuid("Escolha o motivo."),
  descricao: z.string().trim().max(1000, "Até 1.000 letras."),
  itens: z.array(z.object({ pedidoItemId: z.string().uuid(), qtd: z.number().int().min(0).max(999) })).max(100),
});

export async function pedirTroca(numero: number, entrada: unknown) {
  const c = await clienteLogado();
  if (!c) return { ok: false as const, erro: "Entre na sua conta de novo." };
  const e = Entrada.safeParse(entrada);
  if (!e.success) return { ok: false as const, erro: e.error.issues[0]?.message ?? "Dados inválidos." };
  const n = z.number().int().positive().safeParse(numero);
  if (!n.success) return { ok: false as const, erro: "Pedido não encontrado." };
  const r = await repo.abrirPelaArea(c.id, n.data, e.data);
  revalidatePath("/conta/trocas");
  revalidatePath("/admin/trocas");
  return r.ok ? { ok: true as const, numero: r.numero } : r;
}
