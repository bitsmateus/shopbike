import { exigirUsuarioApi } from "@/modules/auth";
import { registrar } from "@/modules/auditoria";
import { gerarEtiquetasPdf, type DadosEtiqueta } from "@/modules/expedicao/etiqueta-pdf";
import { dadosParaEtiquetas, idsPorNumero } from "@/modules/expedicao/repositorio";

const REMETENTE = { nome: "ShopBike · JLF Comércio de Bicicletas Ltda", endereco: "Av. Presidente Getúlio Vargas, 1965, Centro", cidade: "Tubarão", uf: "SC", cep: "88704-577" };
/** Só depois da nota fiscal (faturado em diante). */
const COM_NOTA = ["faturado", "enviado", "entregue"];

/**
 * GET /admin/expedicao/etiquetas?pedidos=100021,100022[&baixar=1]
 * PDF 10 × 15 cm, uma página por pedido, lido do banco. Sem `baixar`, abre no navegador (para imprimir).
 * Permissão "expedicao"; a impressão fica na auditoria. Marcar "pronto" é feito pelo quadro.
 */
export async function GET(req: Request) {
  const u = await exigirUsuarioApi("expedicao");
  if (u instanceof Response) return u;
  const sp = new URL(req.url).searchParams;
  const numeros = [...new Set((sp.get("pedidos") ?? "").split(",").map((x) => x.trim()).filter((x) => /^\d{4,8}$/.test(x)))].slice(0, 100).map(Number);
  const fichas = await dadosParaEtiquetas(await idsPorNumero(numeros));
  if (!fichas.length) return new Response("Nenhum pedido válido", { status: 400 });
  const retirada = fichas.filter((f) => f.retirada || !f.entrega);
  if (retirada.length) return new Response(`Retirada na loja não tem etiqueta de envio: ${retirada.map((f) => `#${f.numero}`).join(", ")}`, { status: 409 });
  const semNota = fichas.filter((f) => !COM_NOTA.includes(f.status));
  if (semNota.length) return new Response(`Ainda sem nota fiscal: ${semNota.map((f) => `#${f.numero}`).join(", ")}`, { status: 409 });
  const retidos = fichas.filter((f) => f.retido);
  if (retidos.length) return new Response(`Retido pelo antifraude: ${retidos.map((f) => `#${f.numero}`).join(", ")}`, { status: 409 });

  const dados: DadosEtiqueta[] = fichas.map((f) => ({
    pedido: String(f.numero),
    servico: f.transportadora ?? f.envio,
    rastreio: f.codigo ?? `PEDIDO ${f.numero}`,
    nf: f.nf ? `NF ${f.nf}` : undefined,
    volumes: 1,
    itens: f.itens,
    remetente: REMETENTE,
    destinatario: { nome: f.entrega!.destinatario, endereco: f.entrega!.endereco, bairro: f.entrega!.bairro, cidade: f.entrega!.cidade, uf: f.entrega!.uf, cep: f.entrega!.cep.replace(/^(\d{5})(\d{3})$/, "$1-$2"), tel: f.contato.whatsapp || undefined },
  }));
  const pdf = await gerarEtiquetasPdf(dados);
  await registrar({ categoria: "acao", acao: "expedicao.etiquetas", descricao: `${sp.get("baixar") ? "Baixou" : "Imprimiu"} ${fichas.length === 1 ? "a etiqueta do pedido" : `etiquetas de ${fichas.length} pedidos`}`, usuario: u, alvo: fichas.map((f) => `#${f.numero}`).join(", "), ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined });
  const nome = fichas.length === 1 ? `etiqueta-pedido-${fichas[0].numero}.pdf` : `etiquetas-${fichas.length}-pedidos.pdf`;
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${sp.get("baixar") ? "attachment" : "inline"}; filename="${nome}"`,
      "Cache-Control": "no-store",
    },
  });
}
