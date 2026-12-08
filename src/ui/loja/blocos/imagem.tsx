import { srcSetDaUrl } from "@/modules/midia";

/** Imagem enviada no editor. Se for mídia (Passo 13), entrega AVIF/WebP na largura de cada tela. */
export function Imagem({ src, alt = "", sizes = "(min-width: 1024px) 50vw, 100vw", className, prioridade = false }: { src: string; alt?: string; sizes?: string; className?: string; prioridade?: boolean }) {
  const r = srcSetDaUrl(src);
  const carga = prioridade ? "eager" : "lazy";
  // eslint-disable-next-line @next/next/no-img-element -- imagem enviada no editor
  if (!r) return <img className={className} src={src} alt={alt} loading={carga} />;
  return (
    <picture className="contents">
      <source type="image/avif" srcSet={r.srcSetAvif} sizes={sizes} />
      <img className={className} src={src} srcSet={r.srcSet} sizes={sizes} alt={alt} loading={carga} decoding="async" fetchPriority={prioridade ? "high" : undefined} />
    </picture>
  );
}
