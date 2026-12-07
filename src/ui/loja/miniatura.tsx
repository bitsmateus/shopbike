import { Icon } from "@/ui/icons";

/** Miniatura do item do carrinho (a URL vem do produto, gravada ao adicionar). */
export function Miniatura({ src, alt, className = "" }: { src: string | null; alt: string; className?: string }) {
  if (!src) return <Icon name="cart" className="size-6 text-faint" />;
  // eslint-disable-next-line @next/next/no-img-element -- variante pronta do /api/midia (já em WebP)
  return <img src={src} alt={alt} loading="lazy" decoding="async" className={`size-full object-contain ${className}`} />;
}
