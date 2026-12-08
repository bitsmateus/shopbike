"use server";

/*
 * Captação na loja (sem login): pop-up, bloco "Cadastro de e-mail" do rodapé e "Avise-me quando chegar".
 * O campo `site` é uma armadilha para robôs (fica escondido): preenchido, finge que deu certo e não grava.
 */
import { z } from "zod";
import { contexto } from "@/modules/pedidos/borda";
import * as repo from "./repositorio";

export type RespostaLead = { ok: true } | { ok: false; erro: string };

const Lead = z.object({
  nome: z.string().max(120).default(""),
  email: z.string().max(200).default(""),
  whatsapp: z.string().max(30).default(""),
  origem: z.enum(["popup", "rodape"]),
  aceite: z.literal(true, { message: "Marque a caixa para aceitar receber as ofertas." }),
  pagina: z.string().max(200).default(""),
  site: z.string().max(200).default(""),
});

export async function cadastrarLead(entrada: unknown): Promise<RespostaLead> {
  const r = Lead.safeParse(entrada);
  if (!r.success) return { ok: false, erro: r.error.issues[0]?.message ?? "Confira os dados." };
  if (r.data.site) return { ok: true };
  const { nome, email, whatsapp, origem, pagina } = r.data;
  return repo.capturarLead({ nome, email, whatsapp, origem, pagina }, await contexto());
}

const Aviso = z.object({
  sku: z.string().min(1).max(80),
  email: z.string().max(200),
  ofertas: z.boolean().default(false),
  pagina: z.string().max(200).default(""),
  site: z.string().max(200).default(""),
});

export async function pedirAvisoEstoque(entrada: unknown): Promise<RespostaLead> {
  const r = Aviso.safeParse(entrada);
  if (!r.success) return { ok: false, erro: r.error.issues[0]?.message ?? "Confira o e-mail." };
  if (r.data.site) return { ok: true };
  return repo.pedirAviso(r.data, await contexto());
}
