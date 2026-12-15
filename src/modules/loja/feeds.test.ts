import { describe, expect, it } from "vitest";
import { feedGoogle, feedMeta, gtinValido, itensValidos, type ItemFeed } from "./feeds";

const item = (o: Partial<ItemFeed> = {}): ItemFeed => ({
  sku: "SKU-1",
  ean: "7891234567895",
  grupo: "bike-aro-29",
  titulo: "Bike Aro 29",
  descricao: "Quadro de alumínio",
  link: "https://loja.test/p/bike-aro-29",
  imagem: "https://loja.test/api/midia/1/1600.webp",
  marca: "Caloi",
  precoCentavos: 199_990,
  precoDeCentavos: null,
  disponivel: 2,
  cor: "Preto",
  tamanho: "M",
  seminova: false,
  categoria: "Bicicletas > Mountain Bike",
  ...o,
});
const LOJA = { nome: "ShopBike", base: "https://loja.test" };

describe("feeds", () => {
  it("GTIN só com 8, 12, 13 ou 14 dígitos", () => {
    expect(gtinValido("7891234567895")).toBe(true);
    expect(gtinValido("12345678")).toBe(true);
    expect(gtinValido("123")).toBe(false);
    expect(gtinValido("ABC1234567890")).toBe(false);
    expect(gtinValido(null)).toBe(false);
  });

  it("sem foto não entra e é contado", () => {
    const r = itensValidos([item(), item({ sku: "SKU-2", imagem: null }), item({ sku: "SKU-3", precoCentavos: 0 })]);
    expect(r.ok.map((i) => i.sku)).toEqual(["SKU-1"]);
    expect(r.semFoto).toBe(1);
    expect(feedGoogle([item({ imagem: null })], LOJA)).not.toContain("<item>");
  });

  it("Google: preço cheio e promoção, estoque, GTIN, cor e tamanho no título, texto escapado", () => {
    const xml = feedGoogle([item({ precoDeCentavos: 249_990, titulo: "Bike <Pro> & Cia" })], LOJA);
    expect(xml).toContain("<g:price>2499.90 BRL</g:price>");
    expect(xml).toContain("<g:sale_price>1999.90 BRL</g:sale_price>");
    expect(xml).toContain("<g:availability>in_stock</g:availability>");
    expect(xml).toContain("<g:gtin>7891234567895</g:gtin>");
    expect(xml).not.toContain("identifier_exists");
    expect(xml).toContain("<g:title>Bike &lt;Pro&gt; &amp; Cia Preto Tam. M</g:title>");
    expect(xml).toContain("<g:item_group_id>bike-aro-29</g:item_group_id>");
    expect(xml).toContain("<g:condition>new</g:condition>");
  });

  it("Google: sem GTIN válido avisa identifier_exists=no; seminova é usada; esgotado", () => {
    const xml = feedGoogle([item({ ean: "123", seminova: true, disponivel: 0, precoDeCentavos: 100 })], LOJA);
    expect(xml).toContain("<g:identifier_exists>no</g:identifier_exists>");
    expect(xml).not.toContain("<g:gtin>");
    expect(xml).toContain("<g:condition>used</g:condition>");
    expect(xml).toContain("<g:availability>out_of_stock</g:availability>");
    // "preço de" menor que o preço não é promoção
    expect(xml).not.toContain("sale_price");
  });

  it("Meta: CSV com vírgula, cabeçalho em inglês e texto com vírgula entre aspas", () => {
    const csv = feedMeta([item({ descricao: "- Quadro, garfo e rodas" })]);
    const [cab, linha] = csv.trim().split("\r\n");
    expect(cab.startsWith("id,item_group_id,title,description,availability")).toBe(true);
    expect(linha).toContain('"- Quadro, garfo e rodas"');
    expect(linha).toContain("in stock,new,1999.90 BRL,,");
  });
});
