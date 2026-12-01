/* Ícones próprios da réplica da loja (traço 1.8, viewBox 24). Os genéricos vêm de @/ui/icons. */
import type { SVGProps } from "react";

const d: Record<string, React.ReactNode> = {
  atendimento: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M7 14v-2a5 5 0 0 1 10 0v2" />
      <rect x="6" y="13" width="2.6" height="4" rx="1" />
      <rect x="15.4" y="13" width="2.6" height="4" rx="1" />
    </>
  ),
  conta: (
    <>
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="10" r="3.2" />
      <path d="M6.2 18.4a7 7 0 0 1 11.6 0" />
    </>
  ),
  favoritos: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M16.3 9.2a2.6 2.6 0 0 0-3.7 0L12 9.8l-.6-.6a2.6 2.6 0 0 0-3.7 3.7L12 17.2l4.3-4.3a2.6 2.6 0 0 0 0-3.7z" />
    </>
  ),
  carrinho: (
    <>
      <path d="M2 3h3l2.6 11.2a1.5 1.5 0 0 0 1.5 1.2h8.8a1.5 1.5 0 0 0 1.5-1.1L21.5 7H6.2" />
      <circle cx="9.5" cy="20" r="1.4" />
      <circle cx="17.5" cy="20" r="1.4" />
    </>
  ),
  todas: <path d="M3 6h18M3 12h12M3 18h16" />,
  chat: <path d="M4 4h16v12H9l-5 4z" />,
  seta: <path d="M4 12h16M14 6l6 6-6 6" />,
  coracao: <path d="M20.8 5.6a5 5 0 0 0-7.1 0L12 7.3l-1.7-1.7a5 5 0 0 0-7.1 7.1L12 21.5l8.8-8.8a5 5 0 0 0 0-7.1z" />,
  escudo: (
    <>
      <path d="M12 3 4 6v6c0 4.4 3.4 8 8 9 4.6-1 8-4.6 8-9V6z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  telefone: <path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2" fill="currentColor" stroke="none" />,
  facebook: <path d="M14 8h3V4h-3a4 4 0 0 0-4 4v3H7v4h3v8h4v-8h3l1-4h-4V8z" fill="currentColor" stroke="none" />,
  instagram: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
    </>
  ),
  youtube: (
    <>
      <rect x="2" y="5" width="20" height="14" rx="4" fill="currentColor" stroke="none" />
      <path d="m10 9 5 3-5 3z" fill="#000" stroke="none" />
    </>
  ),
  whatsapp: (
    <>
      <path d="M3.5 20.5 5 16a8.5 8.5 0 1 1 3.2 3.2z" />
      <path d="M9 8.5c0 3.3 3.2 6.5 6.5 6.5l1-1.5-2-1-1 .8a5 5 0 0 1-2.8-2.8l.8-1-1-2z" fill="currentColor" />
    </>
  ),
  play: <path d="m8 5 11 7-11 7z" fill="currentColor" />,
};

export type IconeLoja = keyof typeof d;

export function IconeSB({ nome, ...rest }: { nome: IconeLoja } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" className="si" aria-hidden {...rest}>
      {d[nome]}
    </svg>
  );
}
