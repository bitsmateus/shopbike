/*
 * Feeds de produtos para o Google Merchant Center (XML) e o catálogo da Meta (CSV): regras puras.
 * Uma linha por variação (SKU), agrupada pelo produto. Sem foto não entra (os dois exigem imagem).
 */
import { celulaCsv } from "@/lib/csv";

export type ItemFeed = {
  sku: string;
  ean: string | null;
  /** agrupa as variações do mesmo produto (slug) */
  grupo: string;
  titulo: string;
  descricao: string;
  link: string;
  imagem: string | null;
  marca: string;
  precoCentavos: number;
  precoDeCentavos: number | null;
  disponivel: number;
  cor: string;
  tamanho: string;
  seminova: boolean;
  /** "Bicicletas > Mountain Bike" */
  categoria: string;
};

const valor = (c: number) => `${(c / 100).toFixed(2)} BRL`;
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** GTIN válido: 8, 12, 13 ou 14 dígitos. EAN interno ou errado é pior que nenhum para o Google. */
export const gtinValido = (e: string | null) => Boolean(e && /^(\d{8}|\d{12,14})$/.test(e));

/** Itens que podem ir para o feed: com foto e preço. Devolve também quantos ficaram de fora. */
export function itensValidos(itens: ItemFeed[]) {
  const ok = itens.filter((i) => i.imagem && i.precoCentavos > 0);
  return { ok, semFoto: itens.filter((i) => !i.imagem).length };
}

function precos(i: ItemFeed) {
  const promo = i.precoDeCentavos !== null && i.precoDeCentavos > i.precoCentavos;
  return { preco: valor(promo ? i.precoDeCentavos! : i.precoCentavos), promocao: promo ? valor(i.precoCentavos) : null };
}

const tituloDa = (i: ItemFeed) => [i.titulo, i.cor && !i.titulo.toLowerCase().includes(i.cor.toLowerCase()) ? i.cor : "", i.tamanho ? `Tam. ${i.tamanho}` : ""].filter(Boolean).join(" ").slice(0, 150);

export function feedGoogle(itens: ItemFeed[], loja: { nome: string; base: string }) {
  const corpo = itensValidos(itens)
    .ok.map((i) => {
      const p = precos(i);
      const campos: [string, string | null][] = [
        ["g:id", i.sku],
        ["g:item_group_id", i.grupo],
        ["g:title", tituloDa(i)],
        ["g:description", (i.descricao || i.titulo).slice(0, 5000)],
        ["g:link", i.link],
        ["g:image_link", i.imagem],
        ["g:availability", i.disponivel > 0 ? "in_stock" : "out_of_stock"],
        ["g:price", p.preco],
        ["g:sale_price", p.promocao],
        ["g:brand", i.marca || loja.nome],
        ["g:gtin", gtinValido(i.ean) ? i.ean : null],
        ["g:identifier_exists", gtinValido(i.ean) ? null : "no"],
        ["g:condition", i.seminova ? "used" : "new"],
        ["g:product_type", i.categoria || null],
        ["g:color", i.cor || null],
        ["g:size", i.tamanho || null],
      ];
      return `<item>${campos
        .filter(([, v]) => v)
        .map(([k, v]) => `<${k}>${xml(v!)}</${k}>`)
        .join("")}</item>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>${xml(loja.nome)}</title>
<link>${xml(loja.base)}</link>
<description>${xml(`Produtos da ${loja.nome}`)}</description>
${corpo}
</channel>
</rss>
`;
}

/** CSV do catálogo da Meta (Gerenciador de Comércio): separador vírgula, cabeçalhos em inglês. Lido por máquina: sem a proteção de fórmula do Excel. */
export function feedMeta(itens: ItemFeed[]) {
  const cab = ["id", "item_group_id", "title", "description", "availability", "condition", "price", "sale_price", "link", "image_link", "brand", "gtin", "color", "size", "product_type"];
  const linhas = itensValidos(itens).ok.map((i) => {
    const p = precos(i);
    return [i.sku, i.grupo, tituloDa(i), (i.descricao || i.titulo).slice(0, 5000), i.disponivel > 0 ? "in stock" : "out of stock", i.seminova ? "used" : "new", p.preco, p.promocao ?? "", i.link, i.imagem!, i.marca, gtinValido(i.ean) ? i.ean! : "", i.cor, i.tamanho, i.categoria];
  });
  return [cab, ...linhas].map((l) => l.map((c) => celulaCsv(c, ",", false)).join(",")).join("\r\n") + "\r\n";
}
