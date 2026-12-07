/*
 * Foto do produto na loja: <picture> com AVIF e WebP nas larguras geradas no envio (Passo 9).
 * Sem foto, a ilustração do protótipo na cor do produto, para a vitrine não ficar com buraco.
 */
import type { ArtKind } from "@/ui/product-art";
import { ProductArt } from "@/ui/product-art";
import { larguraPara, srcSet, urlMidia } from "@/modules/midia";
import type { FotoLoja } from "@/modules/loja";

export function FotoProduto({
  foto,
  alt,
  sizes,
  arte,
  cor,
  className = "",
  prioridade = false,
}: {
  foto: FotoLoja | null;
  alt: string;
  /** largura em que a foto aparece (atributo sizes), ex.: "(min-width: 1024px) 25vw, 50vw" */
  sizes: string;
  arte: ArtKind;
  cor?: string;
  className?: string;
  /** foto principal da página: carrega na frente (LCP) */
  prioridade?: boolean;
}) {
  if (!foto) return <ProductArt kind={arte} color={cor} className={className} />;
  return (
    <picture className="contents">
      <source type="image/avif" srcSet={srcSet(foto.midiaId, foto.larguras, "avif")} sizes={sizes} />
      <img
        src={urlMidia(foto.midiaId, larguraPara(foto.larguras, 480))}
        srcSet={srcSet(foto.midiaId, foto.larguras)}
        sizes={sizes}
        alt={foto.alt || alt}
        width={foto.largura}
        height={foto.altura}
        loading={prioridade ? "eager" : "lazy"}
        fetchPriority={prioridade ? "high" : undefined}
        decoding="async"
        className={`object-contain ${className}`}
      />
    </picture>
  );
}

/** Miniatura do carrinho (160 px, WebP). */
export function urlMiniatura(foto: FotoLoja | null) {
  return foto ? urlMidia(foto.midiaId, larguraPara(foto.larguras, 160)) : null;
}
