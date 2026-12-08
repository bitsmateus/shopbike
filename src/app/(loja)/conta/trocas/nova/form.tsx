"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { pedirTroca } from "@/modules/trocas/acoes-loja";

type Item = { id: string; nome: string; variacaoTexto: string; qtd: number; disponivel: number };

const botao = "inline-flex h-12 items-center justify-center rounded-full bg-ink px-6 font-semibold text-white transition hover:bg-black disabled:opacity-50";
const campo = "w-full rounded-xl bg-white px-3 ring-1 ring-line-2 outline-none focus:ring-2 focus:ring-ink";

export function FormTroca({ numero, itens, motivos }: { numero: number; itens: Item[]; motivos: { id: string; nome: string }[] }) {
  const router = useRouter();
  const [qtds, setQtds] = useState<Record<string, number>>(() => (itens.length === 1 && itens[0].disponivel === 1 ? { [itens[0].id]: 1 } : {}));
  const [tipo, setTipo] = useState<"troca" | "devolucao">("troca");
  const [motivoId, setMotivoId] = useState("");
  const [descricao, setDescricao] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const algum = Object.values(qtds).some((q) => q > 0);

  const enviar = async () => {
    setOcupado(true);
    setErro("");
    const r = await pedirTroca(numero, { tipo, motivoId, descricao, itens: Object.entries(qtds).map(([pedidoItemId, qtd]) => ({ pedidoItemId, qtd })) });
    setOcupado(false);
    if (!r.ok) return setErro(r.erro);
    router.push("/conta/trocas");
  };

  return (
    <form
      className="grid max-w-2xl gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void enviar();
      }}
    >
      <p className="text-sm text-muted">Pedido #{numero}. Escolha as peças e conte o que aconteceu. A equipe responde em até 2 dias úteis.</p>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Quais peças</legend>
        <ul className="space-y-2">
          {itens.map((i) => (
            <li key={i.id} className="flex items-center gap-3 rounded-2xl p-4 ring-1 ring-line">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{i.nome}</span>
                <span className="text-xs text-muted">
                  {i.variacaoTexto || ""}
                  {i.disponivel < i.qtd && ` · ${i.qtd - i.disponivel} já em outra troca`}
                </span>
              </span>
              {i.disponivel === 0 ? (
                <span className="text-xs text-muted">Já em troca</span>
              ) : i.disponivel === 1 ? (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-5 accent-[var(--color-red)]" checked={(qtds[i.id] ?? 0) > 0} onChange={(e) => setQtds({ ...qtds, [i.id]: e.target.checked ? 1 : 0 })} />
                  <span className="sr-only">Trocar {i.nome}</span>
                </label>
              ) : (
                <label className="flex items-center gap-2 text-sm">
                  Quantas
                  <select className={`${campo} h-10 w-20`} value={qtds[i.id] ?? 0} onChange={(e) => setQtds({ ...qtds, [i.id]: Number(e.target.value) })} aria-label={`Quantas peças de ${i.nome}`}>
                    {Array.from({ length: i.disponivel + 1 }, (_, n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </li>
          ))}
        </ul>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">O que você quer</legend>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["troca", "Trocar (outro tamanho ou cor)"],
              ["devolucao", "Devolver"],
            ] as const
          ).map(([v, r]) => (
            <label key={v} className={`flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-sm font-medium ring-1 ${tipo === v ? "bg-ink text-white ring-ink" : "ring-line-2"}`}>
              <input type="radio" name="tipo" value={v} checked={tipo === v} onChange={() => setTipo(v)} className="sr-only" />
              {r}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold">Motivo</span>
        <select aria-label="Motivo" className={`${campo} h-12`} value={motivoId} onChange={(e) => setMotivoId(e.target.value)} required>
          <option value="">Escolha</option>
          {motivos.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nome}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold">Conte o que aconteceu (opcional)</span>
        <textarea className={`${campo} h-28 resize-none py-3`} value={descricao} onChange={(e) => setDescricao(e.target.value)} maxLength={1000} placeholder="Ex.: o quadro M ficou grande, quero o S" />
      </label>
      {erro && (
        <p role="alert" className="rounded-2xl bg-danger-50 px-4 py-3 text-sm font-medium text-danger">
          {erro}
        </p>
      )}
      <div>
        <button className={botao} disabled={ocupado || !algum || !motivoId}>
          {ocupado ? "Enviando…" : "Enviar pedido"}
        </button>
      </div>
    </form>
  );
}
