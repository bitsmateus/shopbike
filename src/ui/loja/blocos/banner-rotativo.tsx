"use client";

import { useEffect, useState } from "react";
import type { Slide } from "@/modules/vitrine";
import { Icon } from "@/ui/icons";
import { SlideBanner } from "./banner-arte";
import { linkSeguro } from "./texto";

/** Banner principal na loja: troca sozinho a cada 6 s e pelas setas. */
export function BannerRotativo({ slides, setas }: { slides: Slide[]; setas: boolean }) {
  const [i, setI] = useState(0);
  const [celular, setCelular] = useState(false);
  const n = slides.length;
  useEffect(() => {
    if (n < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % n), 6000);
    return () => clearInterval(t);
  }, [n]);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 600px)");
    const f = () => setCelular(mq.matches);
    f();
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);
  const s = slides[Math.min(i, n - 1)];
  if (!s) return null;
  return (
    <div className="s-hero" aria-roledescription="carrossel">
      <a href={linkSeguro(s.link)} aria-label={[s.linha1, s.destaque, s.botao].filter(Boolean).join(" ")}>
        <SlideBanner s={s} i={i} editor={false} celular={celular} />
      </a>
      {setas && n > 1 && (
        <>
          <button className="s-ar l" onClick={() => setI((i - 1 + n) % n)} aria-label="Banner anterior">
            <Icon name="chevronLeft" />
          </button>
          <button className="s-ar r" onClick={() => setI((i + 1) % n)} aria-label="Próximo banner">
            <Icon name="chevronRight" />
          </button>
        </>
      )}
    </div>
  );
}
