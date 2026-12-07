import { exigirUsuarioApi } from "@/modules/auth";
import { registrar } from "@/modules/auditoria";
import { expedicao } from "@/mock/painel";
import { gerarEtiquetasPdf, type DadosEtiqueta } from "@/modules/expedicao/etiqueta-pdf";
import { fichaDoPedido } from "../detalhe";

const REMETENTE = { nome: "ShopBike · JLF Comércio de Bicicletas Ltda", endereco: "Av. Presidente Getúlio Vargas, 1965, Centro", cidade: "Tubarão", uf: "SC", cep: "88704-577" };

/** Mesmo código que o quadro mostra ao despachar (Correios); transportadoras usam a minuta. */
function rastreioDe(pedido: string, servico: string, atual?: string) {
  if (atual) return atual;
  if (/PAC|Sedex/i.test(servico)) return `QB1200${pedido}BR`;
  if (/ShopBike/i.test(servico)) return `SB-${pedido}`;
  return `MINUTA ${pedido}0`;
}

/**
 * GET /admin/expedicao/etiquetas?pedidos=48209,48201[&baixar=1]
 * PDF 10 × 15 cm, uma página por pedido. Sem `baixar`, abre no navegador (para imprimir).
 * Permissão "expedicao" (Passo 5); a impressão fica na auditoria.
 */
export async function GET(req: Request) {
  const u = await exigirUsuarioApi("expedicao");
  if (u instanceof Response) return u;
  const sp = new URL(req.url).searchParams;
  const numeros = (sp.get("pedidos") ?? "").split(",").map((x) => x.trim()).filter((x) => /^\d{4,8}$/.test(x));
  const cards = numeros.map((n) => expedicao.find((e) => e.pedido === n)).filter((c) => c !== undefined);
  if (!cards.length) return new Response("Nenhum pedido válido", { status: 400 });
  // Etapa 0: a nota fiscal é conferida no quadro (o estado dele vive no navegador). Etapa 1: conferir aqui no banco.
  const retirada = cards.filter((c) => c.envio === "Retirada na loja");
  if (retirada.length) return new Response(`Retirada na loja não tem etiqueta de envio: ${retirada.map((c) => `#${c.pedido}`).join(", ")}`, { status: 409 });

  const dados: DadosEtiqueta[] = cards.map((c) => {
    const f = fichaDoPedido(c.pedido, c.cliente);
    return {
      pedido: c.pedido,
      servico: c.envio,
      rastreio: rastreioDe(c.pedido, c.envio, "rastreio" in c ? c.rastreio : undefined),
      nf: f.nf,
      volumes: 1,
      itens: c.itens,
      remetente: REMETENTE,
      destinatario: { nome: f.entrega.destinatario, endereco: f.entrega.endereco, bairro: f.entrega.bairro, cidade: f.entrega.cidade, uf: f.entrega.uf, cep: f.entrega.cep, tel: f.cliente.tel !== "—" ? f.cliente.tel : undefined, referencia: f.entrega.referencia },
    };
  });
  const pdf = await gerarEtiquetasPdf(dados);
  await registrar({ categoria: "acao", acao: "expedicao.etiquetas", descricao: `${sp.get("baixar") ? "Baixou" : "Imprimiu"} ${cards.length === 1 ? "a etiqueta do pedido" : `etiquetas de ${cards.length} pedidos`}`, usuario: u, alvo: cards.map((c) => `#${c.pedido}`).join(", "), ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined });
  const nome = cards.length === 1 ? `etiqueta-pedido-${cards[0].pedido}.pdf` : `etiquetas-${cards.length}-pedidos.pdf`;
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${sp.get("baixar") ? "attachment" : "inline"}; filename="${nome}"`,
      "Cache-Control": "no-store",
    },
  });
}
