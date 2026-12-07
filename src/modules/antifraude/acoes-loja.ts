"use server";

/*
 * Envio da foto do documento e da selfie pelo cliente (Passo 21). Sem login: quem tem o link
 * (token aleatório, só o hash no banco) envia. Uma foto por chamada, para caber no limite do corpo.
 * Nada do arquivo vai para log.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { FOTOS_DOCUMENTO, MAX_BYTES_FOTO } from "./decisao";
import { receberFoto } from "./repositorio";

const Entrada = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{20,64}$/), foto: z.enum(FOTOS_DOCUMENTO) });

export async function enviarFotoDocumento(form: FormData): Promise<{ ok: true; completo: boolean } | { ok: false; erro: string }> {
  const e = Entrada.safeParse({ token: form.get("token"), foto: form.get("foto") });
  if (!e.success) return { ok: false, erro: "Link inválido." };
  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { ok: false, erro: "Escolha uma foto." };
  if (arquivo.size > MAX_BYTES_FOTO) return { ok: false, erro: "A foto passa de 10 MB. Tire outra ou mande uma menor." };
  const r = await receberFoto(e.data.token, e.data.foto, Buffer.from(await arquivo.arrayBuffer()));
  if (r.ok) revalidatePath(`/documento/${e.data.token}`);
  return r;
}
