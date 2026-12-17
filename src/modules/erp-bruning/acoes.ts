"use server";

/*
 * Ações do painel para a integração com a Bruning (Passo 11), auditadas no repositório.
 * - Sincronizar produtos agora: tela Integrações ("usuarios").
 * - Reenviar venda com erro: tela Integrações ou detalhe do pedido ("usuarios" ou "pedidos.alterar").
 * - Venda de teste (conferir, enviar, consultar): tela Integrações ("usuarios").
 */
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { exigirUsuarioAcao } from "@/modules/auth";
import { pode } from "@/modules/auth/permissoes";
import { cnpjValido, cpfValido } from "@/modules/pedidos";
import * as repo from "./repositorio";
import { FAIXA_VENDA_TESTE, type DadosVendaTeste } from "./venda";

async function contexto() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, navegador: h.get("user-agent") ?? undefined };
}

export async function sincronizarProdutos() {
  const u = await exigirUsuarioAcao("usuarios");
  const r = await repo.sincronizarAgora(u, await contexto());
  revalidatePath("/admin/integracoes");
  revalidatePath("/admin/catalogo");
  return r;
}

export async function reenviarVenda(pedidoId: string) {
  const u = await exigirUsuarioAcao();
  if (!pode(u.permissoes, "usuarios") && !pode(u.permissoes, "pedidos.alterar")) throw new Error("O seu perfil não tem permissão para isso.");
  const r = await repo.reprocessarVenda(z.string().uuid().parse(pedidoId), u, await contexto());
  revalidatePath("/admin/integracoes");
  revalidatePath("/admin/pedidos");
  return r;
}

export async function verVendaErp(pedidoId: string) {
  await exigirUsuarioAcao("pedidos.ver");
  return repo.vendaErpDoPedido(z.string().uuid().parse(pedidoId));
}

/* Venda de teste (tela Integrações, "usuarios"): só no dia combinado com a Bruning. */
const digitosZ = (min: number, max: number, msg: string) =>
  z
    .string()
    .transform((s) => s.replace(/\D/g, ""))
    .refine((s) => s.length >= min && s.length <= max, msg);
const VendaTesteSchema = z.object({
  numero: z.coerce.number().int().min(FAIXA_VENDA_TESTE.min, `Use um número de ${FAIXA_VENDA_TESTE.min} a ${FAIXA_VENDA_TESTE.max}.`).max(FAIXA_VENDA_TESTE.max, `Use um número de ${FAIXA_VENDA_TESTE.min} a ${FAIXA_VENDA_TESTE.max}.`),
  codigoErp: z.string().trim().min(1, "Informe o código da Bruning do item.").max(40),
  qtd: z.coerce.number().int().min(1).max(5),
  cliente: z.object({
    nome: z.string().trim().min(3, "Informe o nome do cliente de teste.").max(100),
    documento: digitosZ(11, 14, "CPF ou CNPJ com 11 ou 14 dígitos.").refine((s) => (s.length === 11 ? cpfValido(s) : cnpjValido(s)), "CPF ou CNPJ inválido."),
    fone: z.string().trim().max(20).default(""),
  }),
  endereco: z.object({
    cep: digitosZ(8, 8, "CEP com 8 dígitos."),
    logradouro: z.string().trim().min(2, "Informe a rua.").max(120),
    numero: z.string().trim().min(1, "Informe o número.").max(20),
    complemento: z.string().trim().max(60).default(""),
    bairro: z.string().trim().min(2, "Informe o bairro.").max(80),
    cidade: z.string().trim().min(2, "Informe a cidade.").max(80),
    uf: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, "UF com 2 letras."),
  }),
  formaPagamento: z.enum(["pix", "cartao"]),
});

function lerVendaTeste(bruto: unknown): { ok: true; dados: DadosVendaTeste } | { ok: false; erro: string } {
  const r = VendaTesteSchema.safeParse(bruto);
  return r.success ? { ok: true, dados: r.data } : { ok: false, erro: r.error.issues[0]?.message ?? "Dados inválidos." };
}

export async function conferirVendaTeste(bruto: unknown) {
  await exigirUsuarioAcao("usuarios");
  const d = lerVendaTeste(bruto);
  if (!d.ok) return d;
  return repo.prepararVendaTeste(d.dados);
}

export async function enviarVendaTeste(bruto: unknown) {
  const u = await exigirUsuarioAcao("usuarios");
  const d = lerVendaTeste(bruto);
  if (!d.ok) return d;
  const r = await repo.enviarVendaTeste(d.dados, u, await contexto());
  revalidatePath("/admin/integracoes");
  return r;
}

export async function consultarVendaTeste(numero: number) {
  await exigirUsuarioAcao("usuarios");
  return repo.consultarVendaTeste(z.coerce.number().int().min(FAIXA_VENDA_TESTE.min).max(FAIXA_VENDA_TESTE.max).parse(numero));
}
