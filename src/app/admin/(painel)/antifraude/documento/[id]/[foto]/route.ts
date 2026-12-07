import { registrar } from "@/modules/auditoria";
import { exigirUsuarioApi } from "@/modules/auth";
import { FOTOS_DOCUMENTO, ROTULO_FOTO, type FotoDocumento } from "@/modules/antifraude/decisao";
import { lerFoto } from "@/modules/antifraude/documentos";
import { documentoParaVer } from "@/modules/antifraude/repositorio";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * GET /admin/antifraude/documento/<id>/<documento|selfie>
 * Foto do documento do antifraude (Passo 21): só com "Fila do antifraude", sem cache em lugar
 * nenhum, e cada abertura fica na auditoria (LGPD: registro de quem acessou dado pessoal).
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string; foto: string }> }) {
  const u = await exigirUsuarioApi("antifraude.fila");
  if (u instanceof Response) return u;
  const { id, foto } = await ctx.params;
  if (!UUID.test(id) || !(FOTOS_DOCUMENTO as readonly string[]).includes(foto)) return new Response("Não encontrado", { status: 404 });
  const d = await documentoParaVer(id);
  if (!d || d.apagadoEm || !d.recebidos.includes(foto)) return new Response("Foto não encontrada ou já apagada", { status: 404 });
  const jpeg = await lerFoto(id, foto as FotoDocumento);
  if (!jpeg) return new Response("Foto não encontrada", { status: 404 });
  await registrar({
    categoria: "acesso",
    acao: "antifraude.documento_visto",
    descricao: `Abriu "${ROTULO_FOTO[foto as FotoDocumento].toLowerCase()}" do pedido #${d.numero}`,
    usuario: u,
    alvo: `pedido:${d.pedidoId}`,
    ip: _req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined,
  });
  return new Response(new Uint8Array(jpeg), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
