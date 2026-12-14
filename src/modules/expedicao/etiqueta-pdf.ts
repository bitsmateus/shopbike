/*
 * Etiqueta de envio em PDF, 10 × 15 cm (padrão de impressora térmica), uma página por pedido.
 * Etiqueta de conferência gerada aqui (Passo 22, sem a API dos Correios). TODO(passo 22, Correios):
 * para Correios e transportadoras, usar o PDF oficial que volta da pré-postagem (código de barras e
 * DataMatrix) e só montar esta quando o serviço não tiver etiqueta própria (entrega ShopBike).
 * Só servidor.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export type DadosEtiqueta = {
  pedido: string;
  servico: string;
  rastreio: string;
  nf?: string;
  volumes: number;
  itens: number;
  remetente: { nome: string; endereco: string; cidade: string; uf: string; cep: string };
  destinatario: { nome: string; endereco: string; bairro: string; cidade: string; uf: string; cep: string; tel?: string; referencia?: string };
};

const MM = 72 / 25.4;
const LARGURA = 100 * MM;
const ALTURA = 150 * MM;
const MARGEM = 5 * MM;
const PRETO = rgb(0.1, 0.1, 0.09);
const CINZA = rgb(0.4, 0.4, 0.38);

/** Quebra o texto em linhas que cabem na largura. */
function linhas(texto: string, fonte: PDFFont, tamanho: number, largura: number): string[] {
  const out: string[] = [];
  let atual = "";
  for (const palavra of texto.split(/\s+/).filter(Boolean)) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (fonte.widthOfTextAtSize(tentativa, tamanho) <= largura || !atual) atual = tentativa;
    else {
      out.push(atual);
      atual = palavra;
    }
  }
  if (atual) out.push(atual);
  return out;
}

function escrever(pg: PDFPage, texto: string, x: number, y: number, fonte: PDFFont, tamanho: number, largura: number, cor = PRETO): number {
  for (const l of linhas(texto, fonte, tamanho, largura)) {
    pg.drawText(l, { x, y, size: tamanho, font: fonte, color: cor });
    y -= tamanho * 1.25;
  }
  return y;
}

export async function gerarEtiquetasPdf(etiquetas: DadosEtiqueta[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(etiquetas.length === 1 ? `Etiqueta pedido ${etiquetas[0].pedido}` : `Etiquetas (${etiquetas.length})`);
  doc.setCreator("ShopBike · Painel NX");
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const negrito = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.CourierBold);
  const util = LARGURA - 2 * MARGEM;

  for (const e of etiquetas) {
    const pg = doc.addPage([LARGURA, ALTURA]);
    pg.drawRectangle({ x: MARGEM / 2, y: MARGEM / 2, width: LARGURA - MARGEM, height: ALTURA - MARGEM, borderColor: PRETO, borderWidth: 1 });
    let y = ALTURA - MARGEM - 14;

    // cabeçalho: loja e serviço
    pg.drawText("SHOPBIKE", { x: MARGEM, y, size: 16, font: negrito, color: PRETO });
    const serv = e.servico.toUpperCase();
    const tamServ = Math.min(14, (util * 0.55) / Math.max(1, negrito.widthOfTextAtSize(serv, 1)));
    pg.drawText(serv, { x: LARGURA - MARGEM - negrito.widthOfTextAtSize(serv, tamServ), y, size: tamServ, font: negrito, color: PRETO });
    y -= 10;
    pg.drawText(`Pedido #${e.pedido}${e.nf ? `  ·  ${e.nf}` : ""}  ·  Volume 1/${e.volumes}  ·  ${e.itens} ${e.itens === 1 ? "item" : "itens"}`, { x: MARGEM, y, size: 7.5, font: normal, color: CINZA });
    y -= 10;
    pg.drawLine({ start: { x: MARGEM, y }, end: { x: LARGURA - MARGEM, y }, thickness: 1, color: PRETO });

    // rastreio
    y -= 24;
    const tamRastreio = Math.min(20, util / Math.max(1, mono.widthOfTextAtSize(e.rastreio, 1)));
    pg.drawText(e.rastreio, { x: MARGEM + (util - mono.widthOfTextAtSize(e.rastreio, tamRastreio)) / 2, y, size: tamRastreio, font: mono, color: PRETO });
    y -= 12;
    const aviso = /ShopBike/i.test(e.servico) ? "Entrega própria ShopBike" : "Código de barras na etiqueta oficial do transportador";
    pg.drawText(aviso, { x: MARGEM + (util - normal.widthOfTextAtSize(aviso, 6.5)) / 2, y, size: 6.5, font: normal, color: CINZA });
    y -= 10;
    pg.drawLine({ start: { x: MARGEM, y }, end: { x: LARGURA - MARGEM, y }, thickness: 1, color: PRETO });

    // destinatário
    y -= 14;
    pg.drawText("DESTINATÁRIO", { x: MARGEM, y, size: 8, font: negrito, color: PRETO });
    y -= 16;
    const d = e.destinatario;
    y = escrever(pg, d.nome, MARGEM, y, negrito, 12, util);
    y = escrever(pg, d.endereco, MARGEM, y - 1, normal, 10, util);
    y = escrever(pg, d.bairro, MARGEM, y, normal, 10, util);
    y -= 4;
    pg.drawText(d.cep, { x: MARGEM, y: y - 6, size: 18, font: negrito, color: PRETO });
    const cidade = `${d.cidade}/${d.uf}`;
    pg.drawText(cidade, { x: MARGEM + negrito.widthOfTextAtSize(d.cep, 18) + 8, y: y - 6, size: 11, font: negrito, color: PRETO });
    y -= 22;
    if (d.tel) y = escrever(pg, `Tel. ${d.tel}`, MARGEM, y, normal, 8.5, util, CINZA);
    if (d.referencia) y = escrever(pg, `Ref.: ${d.referencia}`, MARGEM, y, normal, 8.5, util, CINZA);

    // remetente (rodapé)
    const r = e.remetente;
    let yr = MARGEM + 58;
    pg.drawLine({ start: { x: MARGEM, y: yr + 14 }, end: { x: LARGURA - MARGEM, y: yr + 14 }, thickness: 0.75, color: PRETO });
    pg.drawText("REMETENTE", { x: MARGEM, y: yr, size: 7, font: negrito, color: PRETO });
    yr -= 11;
    yr = escrever(pg, r.nome, MARGEM, yr, negrito, 8, util);
    yr = escrever(pg, `${r.endereco} · ${r.cidade}/${r.uf} · CEP ${r.cep}`, MARGEM, yr, normal, 7.5, util);
    pg.drawText("Etiqueta de conferência ShopBike", { x: MARGEM, y: MARGEM + 4, size: 6, font: normal, color: CINZA });
  }
  return doc.save();
}
