"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { enviarFotoDocumento } from "@/modules/antifraude/acoes-loja";
import { FOTOS_DOCUMENTO, MAX_BYTES_FOTO, ROTULO_FOTO, type FotoDocumento } from "@/modules/antifraude/decisao";
import { Icon } from "@/ui/icons";

const DICA: Record<FotoDocumento, string> = {
  documento: "Documento aberto, sem reflexo, com nome, foto e número legíveis.",
  selfie: "Seu rosto e o documento aparecendo juntos, com boa luz.",
};

/** Uma caixa por foto: escolher (ou tirar na hora, no celular) e enviar. */
export function EnvioDocumento({ token, recebidos }: { token: string; recebidos: FotoDocumento[] }) {
  return (
    <ul className="mt-6 space-y-3">
      {FOTOS_DOCUMENTO.map((f) => (
        <Caixa key={f} token={token} foto={f} recebida={recebidos.includes(f)} />
      ))}
    </ul>
  );
}

function Caixa({ token, foto, recebida }: { token: string; foto: FotoDocumento; recebida: boolean }) {
  const [erro, setErro] = useState("");
  const [enviando, iniciar] = useTransition();
  const entrada = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const id = `foto-${foto}`;

  const escolher = (arquivo: File | undefined) => {
    setErro("");
    if (!arquivo) return;
    if (arquivo.size > MAX_BYTES_FOTO) return setErro("A foto passa de 10 MB. Tire outra ou mande uma menor.");
    const form = new FormData();
    form.set("token", token);
    form.set("foto", foto);
    form.set("arquivo", arquivo);
    iniciar(async () => {
      const r = await enviarFotoDocumento(form).catch(() => ({ ok: false as const, erro: "Não conseguimos enviar agora. Confira a internet e tente de novo." }));
      if (!r.ok) return setErro(r.erro);
      if (entrada.current) entrada.current.value = "";
      router.refresh();
    });
  };

  return (
    <li className="rounded-[22px] p-4 ring-1 ring-line">
      <div className="flex items-center gap-3">
        <span className={`grid size-10 shrink-0 place-items-center rounded-full ${recebida ? "bg-ok-50 text-ok" : "bg-snow"}`}>
          <Icon name={recebida ? "check" : foto === "selfie" ? "user" : "doc"} className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <label htmlFor={id} className="block font-semibold">
            {ROTULO_FOTO[foto]}
          </label>
          <span className="block text-xs text-muted">{recebida ? "Recebida. Se quiser, mande outra no lugar." : DICA[foto]}</span>
        </span>
      </div>
      <input
        ref={entrada}
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture={foto === "selfie" ? "user" : "environment"}
        disabled={enviando}
        onChange={(e) => escolher(e.target.files?.[0])}
        aria-describedby={erro ? `${id}-erro` : undefined}
        className="mt-3 block w-full text-sm file:mr-3 file:h-10 file:rounded-full file:border-0 file:bg-ink file:px-4 file:font-semibold file:text-white"
      />
      {enviando && <p className="mt-2 text-sm text-muted" role="status">Enviando…</p>}
      {erro && (
        <p id={`${id}-erro`} className="mt-2 text-sm text-danger" role="alert">
          {erro}
        </p>
      )}
    </li>
  );
}
