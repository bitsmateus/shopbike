"use client";

import { useEffect, useState } from "react";

function partes(fim: string, agora: number) {
  const ms = Math.max(0, new Date(fim).getTime() - agora);
  return [Math.floor(ms / 864e5), Math.floor(ms / 36e5) % 24, Math.floor(ms / 6e4) % 60, Math.floor(ms / 1e3) % 60];
}

/** Contador regressivo (dias, horas, minutos, segundos). */
export function Contador({ termina }: { termina: string }) {
  const [agora, setAgora] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setAgora(Date.now());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  const v = agora === null ? [0, 0, 0, 0] : partes(termina, agora);
  return (
    <div className="s-cdb" role="timer" aria-live="off">
      {["dias", "horas", "min", "seg"].map((r, i) => (
        <div key={r}>
          <b>{String(v[i]).padStart(2, "0")}</b>
          <span>{r}</span>
        </div>
      ))}
    </div>
  );
}
