import { reais } from "@/lib/format";
import { parcelamentoDe, precoAVista } from "@/modules/precos/parcelamento";
import type { RegraParcelasLoja } from "@/modules/loja";

/** Preço da loja: "de" riscado, preço, parcelas pela regra do produto e o valor à vista no Pix. */
export function Preco({
  preco,
  precoDe,
  parcelas,
  descontoPix,
  sobConsulta = false,
  tamanho = "md",
}: {
  preco: number;
  precoDe?: number | null;
  parcelas: RegraParcelasLoja;
  descontoPix: number;
  sobConsulta?: boolean;
  tamanho?: "md" | "lg";
}) {
  const lg = tamanho === "lg";
  if (sobConsulta)
    return (
      <div>
        <div className={lg ? "text-3xl font-bold tracking-tight" : "text-lg font-bold tracking-tight"}>Consulte</div>
        <div className={lg ? "text-base text-muted" : "text-[13px] text-muted"}>preço com um vendedor</div>
      </div>
    );
  const { parcelas: n, valor } = parcelamentoDe(preco, parcelas);
  return (
    <div className="tabular">
      {precoDe && precoDe > preco && <div className={lg ? "text-sm text-faint line-through" : "text-xs text-faint line-through"}>{reais(precoDe)}</div>}
      <div className={lg ? "text-3xl font-bold tracking-tight" : "text-lg font-bold tracking-tight"}>{reais(preco)}</div>
      {n > 1 && (
        <div className={lg ? "text-base text-muted" : "text-[13px] text-muted"}>
          em até <strong className="font-semibold text-ink">{n}x</strong> de <strong className="font-semibold text-ink">{reais(valor)}</strong> sem juros
        </div>
      )}
      {descontoPix > 0 && <div className={lg ? "mt-1 text-base font-semibold text-ok" : "text-[13px] font-semibold text-ok"}>{reais(precoAVista(preco, descontoPix))} no Pix</div>}
    </div>
  );
}
