import { describe, expect, it } from "vitest";
import { htmlParaTexto, lerPaginaProduto, limparNome, melhoresCandidatos, nomeParaProduto, notaDoPar, palavrasDoNome, provavel } from "./conteudo";

const PAGINA = `<html><head><meta property="og:title" content="Pedivela Shimano Tourney TX801 48/38/28d 175mm - Shopbike" />
<script type="application/ld+json">{"@type":"Organization","name":"Shopbike"}</script>
<script>gtagEvents('event', 'view_item', {"currency":"BRL","value":null,"items":[{"item_id":"12108","item_name":"Pedivela Shimano Tourney TX801 48\\/38\\/28d 175mmㅤㅤㅤ","item_brand":"Shimano","price":0}]});
</script>
<script type="application/ld+json">{"@context":"http://schema.org/","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","name":"P\\u00e1gina Inicial","position":1},{"@type":"ListItem","name":"Pe\\u00e7as","position":2},{"@type":"ListItem","name":"Pedivela","position":3}]}</script>
<img src="https://static.shopbike.com.br/public/shopbike/imagens/produtos/pedivela-6671.png">
<img src="https://static.shopbike.com.br/public/shopbike/imagens/produtos/media/pedivela-6671.png">
<img src="https://static.shopbike.com.br/public/shopbike/imagens/produtos/tiny/outro-produto-11236.png">
<div class="texto-descricao">
<p class="ckeditor-css"><strong>Especifica&ccedil;&otilde;es:</strong></p>
<p class="ckeditor-css">&nbsp;- Marca Shimano<br />
&nbsp;- Comprimento do bra&ccedil;o 175mm</p>
<p><strong>Peso: 1,10kg (aproximadamente)</strong></p>
<div class="descricao-item-estoque"></div>
<div class="default-text-pdt"><p>Quer conhecer mais sobre nossa empresa? Tubar&atilde;o</p><iframe src="https://youtube.com/x"></iframe></div>
</div></html>`;

describe("página de produto da loja antiga", () => {
  it("lê nome sem enchimento, marca, trilha, fotos cheias e só a descrição do produto", () => {
    expect(lerPaginaProduto(PAGINA)).toEqual({
      nome: "Pedivela Shimano Tourney TX801 48/38/28d 175mm",
      marca: "Shimano",
      categoria: "Peças › Pedivela",
      descricao: "Especificações:\n- Marca Shimano\n- Comprimento do braço 175mm\n\nPeso: 1,10kg (aproximadamente)",
      imagens: ["https://static.shopbike.com.br/public/shopbike/imagens/produtos/pedivela-6671.png"],
    });
  });

  it("página sem produto devolve null; texto tira script e iframe; nome perde caracteres invisíveis", () => {
    expect(lerPaginaProduto("<html><title>Erro</title></html>")).toBeNull();
    expect(htmlParaTexto("<p>a&nbsp;&amp;&#233;</p><script>x()</script><ul><li>um</li><li>dois</li></ul>")).toBe("a &é\n- um\n- dois");
    expect(limparNome(" Rolamento 6802ㅤㅤ​ ")).toBe("Rolamento 6802");
  });
});

describe("pareamento pelo nome", () => {
  it("normaliza abreviações, acentos e números", () => {
    expect(palavrasDoNome("Pastilha de Freio Shimano B05S C/3 Tipos")).toEqual(["pastilha", "freio", "shimano", "b05s", "3", "tipos"]);
    expect(palavrasDoNome("RAPIDFIRE 8V SHIM C/ MAÇ.")).toEqual(["rapidfire", "8v", "shimano", "macaneta"]);
    expect(palavrasDoNome("Cassete 8 Velocidades 11-32 Dentes")).toEqual(["cassete", "8v", "11", "32", "dentes"]);
  });

  it("nome igual dá nota alta; seminovo de um lado só e número diferente derrubam", () => {
    const climba = { nome: "Pedivela Shimano Tourney TX801 48/38/28d 175mm", marca: "Shimano" };
    expect(notaDoPar(climba, { nome: "PEDIVELA SHIMANO TOURNEY TX801 48/38/28D 175MM", marca: "Shimano" })).toBeGreaterThanOrEqual(0.9);
    expect(notaDoPar(climba, { nome: "PEDIVELA SEMINOVO SHIMANO TOURNEY TX801 48/38/28D 175MM", marca: "Shimano" })).toBeLessThan(0.6);
    expect(notaDoPar({ nome: "Pneu 29 x 2.10 Pirelli", marca: "" }, { nome: "PNEU 26 x 1.95 PIRELLI", marca: null })).toBeLessThan(0.4);
  });

  it("provável só com nota alta e folga sobre a segunda opção", () => {
    const climba = { nome: "Meia Nomad Apex Roxa", marca: "Nomad" };
    const cs = melhoresCandidatos(climba, [
      { id: "a", nome: "MEIA NOMAD APEX ROXA", marca: "Nomad" },
      { id: "b", nome: "MEIA NOMAD APEX BRANCA", marca: "Nomad" },
      { id: "c", nome: "CAPACETE", marca: null },
    ]);
    expect(cs.map((c) => c.id)).toEqual(["a", "b"]);
    expect(provavel(cs)).toBe(true);
    // dois produtos com o mesmo nome na loja nova: a equipe escolhe
    expect(provavel([{ nota: 0.98 }, { nota: 0.98 }])).toBe(false);
    expect(provavel([{ nota: 0.55 }])).toBe(false);
    // nome igual vence a outra cor do mesmo modelo, mesmo com nota perto; dois iguais não
    const cores = melhoresCandidatos({ nome: "Bicicleta A20 Pro-x Serie 5 BMX Azul Fosco", marca: "" }, [
      { id: "azul", nome: "BICICLETA A20 PRO-X SERIE 5 BMX AZUL FOSCO", marca: null },
      { id: "grafite", nome: "BICICLETA A20 PRO-X SERIE 5 BMX GRAFITE FOSCO", marca: null },
    ]);
    expect(cores[0]).toMatchObject({ id: "azul", igual: true });
    expect(provavel(cores)).toBe(true);
    expect(
      provavel([
        { nota: 1, igual: true },
        { nota: 1, igual: true },
      ]),
    ).toBe(false);
  });
});

describe("nome da loja antiga para o produto novo", () => {
  it("produto com uma variação: o nome inteiro", () => {
    expect(nomeParaProduto("Pneu 29x2.10 Arisun Skinwall Mount Bona", [{ cor: "PRETO", tamanho: "" }])).toBe("Pneu 29x2.10 Arisun Skinwall Mount Bona");
  });
  it("várias cores/tamanhos: tira a cor e o tamanho do fim", () => {
    const vs = [
      { cor: "CACAU", tamanho: "M" },
      { cor: "AZUL MARINHO", tamanho: "G" },
    ];
    expect(nomeParaProduto("Camisa Furbo Euro Essence Unissex Manga Longa - Cacau ㅤ", vs)).toBe("Camisa Furbo Euro Essence Unissex Manga Longa");
    expect(nomeParaProduto("Camisa Furbo Euro Essence Azul Marinho G", vs)).toBe("Camisa Furbo Euro Essence");
    expect(nomeParaProduto("Capacete Branco/Preto", [{ cor: "BRANCO", tamanho: "" }, { cor: "PRETO", tamanho: "" }])).toBe("Capacete");
  });
  it("nome todo em maiúsculas ou vazio não serve", () => {
    expect(nomeParaProduto("PNEU KENDA", [])).toBeNull();
    expect(nomeParaProduto("ㅤ", [])).toBeNull();
  });
});

describe("nome da loja antiga: casos reais", () => {
  it("duas cores ligadas por 'e' saem juntas", () => {
    const vs = [
      { cor: "BRANCA/LARANJA", tamanho: "M" },
      { cor: "PRETA", tamanho: "G" },
    ];
    expect(nomeParaProduto("Camisa Jersey Masculina Manga Curta Furbo Euro Supreme Branca e Laranja", vs)).toBe("Camisa Jersey Masculina Manga Curta Furbo Euro Supreme");
  });
  it("nome descuidado da loja antiga ganha maiúscula, acento e palavra curta minúscula", () => {
    expect(nomeParaProduto("Meia nomad apex cinza", [{ cor: "CINZA", tamanho: "" }])).toBe("Meia Nomad Apex Cinza");
    expect(nomeParaProduto("Suspensao Hupi Box 120mm Branca", [])).toBe("Suspensão Hupi Box 120mm Branca");
    expect(nomeParaProduto("Rolamento Absolute 6902-2rs Tubo Com 10", [])).toBe("Rolamento Absolute 6902-2rs Tubo com 10");
    expect(nomeParaProduto("Manopla GTS Gel Verde", [])).toBe("Manopla GTS Gel Verde");
    expect(nomeParaProduto("Eixo Central X-Time 34.7 com Rolamento 126mm", [])).toBe("Eixo Central X-Time 34.7 com Rolamento 126mm");
  });
});
