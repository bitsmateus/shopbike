import Link from "next/link";
import type { CardLoja } from "@/modules/loja";
import { Icon } from "@/ui/icons";
import { FotoProduto } from "./foto";
import { Preco } from "./preco";

export function Selo({ texto }: { texto: string }) {
  const estilo =
    texto === "Promoção"
      ? "bg-red text-white"
      : texto === "Seminova"
        ? "bg-ink text-white"
        : texto === "Lançamento"
          ? "bg-white text-ink ring-1 ring-line-2"
          : "bg-snow text-muted ring-1 ring-line";
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-wide ${estilo}`}>{texto}</span>;
}

/** % de desconto do "de/por" (inteiro, para o selo). */
export const descontoPct = (p: Pick<CardLoja, "preco" | "precoDe" | "sobConsulta">) => (p.precoDe && !p.sobConsulta && p.precoDe > p.preco ? Math.floor((100 * (p.precoDe - p.preco)) / p.precoDe) : 0);

export function ProductCard({ p }: { p: CardLoja }) {
  const desconto = descontoPct(p);
  return (
    <Link href={`/p/${p.slug}`} className="group flex flex-col rounded-[var(--radius-card)] bg-white p-3 ring-1 ring-line transition hover:shadow-[var(--shadow-soft)] hover:ring-line-2">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-snow">
        <FotoProduto
          foto={p.capa}
          alt={p.nome}
          arte={p.arte}
          cor={p.cores[0]?.hex}
          sizes="(min-width: 1280px) 22vw, (min-width: 768px) 30vw, 50vw"
          className="size-full p-3 transition duration-500 group-hover:scale-[1.04]"
        />
        <div className="absolute top-2.5 left-2.5 flex gap-1.5">
          {desconto > 0 && <span className="rounded-full bg-red px-2.5 py-1 text-[11px] font-bold text-white">-{desconto}%</span>}
          {p.selos
            .filter((s) => s !== "Promoção")
            .map((s) => (
              <Selo key={s} texto={s} />
            ))}
        </div>
        <span className="absolute top-2.5 right-2.5 grid size-8 place-items-center rounded-full bg-white/90 text-muted opacity-0 ring-1 ring-line transition group-hover:opacity-100" aria-hidden>
          <Icon name="heart" className="size-4" />
        </span>
        {p.cores.length > 1 && (
          <div className="absolute bottom-2.5 left-2.5 flex gap-1">
            {p.cores.map((c) => (
              <span key={c.nome} title={c.nome} className="size-3.5 rounded-full ring-2 ring-white" style={{ background: c.hex }} />
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 px-1.5 pt-3 pb-1">
        {p.marca && <div className="text-[11px] font-semibold tracking-[0.12em] text-faint uppercase">{p.marca}</div>}
        <h3 className="line-clamp-2 min-h-[2.6em] leading-snug font-semibold">{p.nome}</h3>
        {p.disponivel <= 0 && !p.sobConsulta && <div className="text-xs font-semibold text-muted">Esgotado</div>}
        <div className="mt-auto">
          <Preco preco={p.preco} precoDe={p.precoDe} parcelas={p.parcelas} descontoPix={p.descontoPix} sobConsulta={p.sobConsulta} />
        </div>
      </div>
    </Link>
  );
}
