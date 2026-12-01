/* Um slide do banner principal: a imagem enviada ou, sem imagem, a arte de exemplo com os textos. */
import type { Slide } from "@/modules/vitrine";
import { ProductArt } from "@/ui/product-art";
import { tx } from "./texto";

export function SlideBanner({ s, i, editor, celular }: { s: Slide; i: number; editor: boolean; celular?: boolean }) {
  const imagem = celular && s.imagemCelular ? s.imagemCelular : s.imagem;
  const p = `slides.${i}.`;
  if (imagem) {
    return (
      <>
        {/* eslint-disable-next-line @next/next/no-img-element -- imagem enviada no editor, já redimensionada */}
        <img className="s-hi" src={imagem} alt={[s.linha1, s.destaque, s.numero, s.faixa].filter(Boolean).join(" ")} />
      </>
    );
  }
  return (
    <div className={`s-art t-${s.tema}`}>
      <i className="mt m1" />
      <i className="mt m2" />
      <i className="sl l" />
      <i className="sl r" />
      <ProductArt kind="eletrica" color="#1a1a1a" className="bk b1" />
      <ProductArt kind="mtb" color="#e30613" className="bk b2" />
      <ProductArt kind="eletrica" color="#8e8e8e" className="bk b3" />
      <ProductArt kind="mtb" color="#1c2333" className="bk b4" />
      <div className="s-ht">
        <span className="a">{tx(editor, p + "linha1", s.linha1)}</span>
        <span className="b">{tx(editor, p + "destaque", s.destaque)}</span>
        <span className="c">{tx(editor, p + "linha3", s.linha3)}</span>
        <span className="d">{tx(editor, p + "numero", s.numero)}</span>
        {s.faixa && <span className="e">{tx(editor, p + "faixa", s.faixa)}</span>}
        {s.botao && <span className="f">{tx(editor, p + "botao", s.botao)}</span>}
      </div>
    </div>
  );
}
