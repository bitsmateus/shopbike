"use client";

import { useState } from "react";
import { cn } from "@/lib/format";
import { Icon } from "@/ui/icons";

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & {
  /** rótulo visível acima do campo (padrão do painel); sem ele, use aria-label */
  label?: string;
  dica?: string;
};

/** Campo de senha com o botão de olho para mostrar ou esconder o que foi digitado. */
export function CampoSenha({ label, dica, className, ...rest }: Props) {
  const [visivel, setVisivel] = useState(false);
  const campo = (
    <span className="relative block">
      <input {...rest} type={visivel ? "text" : "password"} autoCapitalize="off" autoCorrect="off" spellCheck={false} className={cn(className, "pr-12")} />
      <button
        type="button"
        onClick={() => setVisivel((v) => !v)}
        aria-label={visivel ? "Esconder a senha" : "Mostrar a senha"}
        aria-pressed={visivel}
        title={visivel ? "Esconder a senha" : "Mostrar a senha"}
        className="absolute inset-y-0 right-1.5 my-auto grid size-9 place-items-center rounded-full text-muted transition hover:bg-black/5 hover:text-ink"
      >
        <Icon name={visivel ? "olhoFechado" : "eye"} className="size-5" />
      </button>
    </span>
  );
  if (!label) return campo;
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-ink-2">{label}</span>
      {campo}
      {dica && <span className="mt-1 block text-xs text-muted">{dica}</span>}
    </label>
  );
}
