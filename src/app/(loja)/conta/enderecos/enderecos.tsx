"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import * as acoes from "@/modules/clientes/acoes";
import { enderecoDoCep } from "@/modules/pedidos/acoes-loja";
import { mascaraCep } from "@/ui/loja/checkout-partes";
import { UFS } from "@/ui/loja/mascaras";
import { Campo } from "@/ui/loja/pagamento";

type End = { id: string; apelido: string; destinatario: string; cep: string; logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string; principal: boolean };
const VAZIO: Omit<End, "id"> = { apelido: "", destinatario: "", cep: "", logradouro: "", numero: "", complemento: "", bairro: "", cidade: "", uf: "", principal: false };
const botao = "inline-flex h-11 items-center justify-center rounded-full bg-ink px-5 font-semibold text-white transition hover:opacity-90 disabled:opacity-60";
const leve = "inline-flex h-9 items-center rounded-full px-4 text-sm font-semibold ring-1 ring-line-2 hover:ring-ink";

export function Enderecos({ lista }: { lista: End[] }) {
  const router = useRouter();
  // null = fechado; "" = novo; id = editando
  const [editando, setEditando] = useState<string | null>(lista.length ? null : "");
  const [f, setF] = useState<Omit<End, "id">>(VAZIO);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const abrir = (e?: End) => {
    setErro("");
    setEditando(e?.id ?? "");
    setF(e ? { ...e, cep: mascaraCep(e.cep) } : VAZIO);
  };
  const mudarCep = (v: string) => {
    const cep = mascaraCep(v);
    setF((x) => ({ ...x, cep }));
    const d = cep.replace(/\D/g, "");
    if (d.length === 8) void enderecoDoCep(d).then((e) => e && setF((x) => ({ ...x, logradouro: x.logradouro || e.logradouro, bairro: x.bairro || e.bairro, cidade: e.cidade, uf: e.uf })));
  };
  const salvar = async () => {
    setOcupado(true);
    setErro("");
    const r = await acoes.salvarEndereco(f, editando || undefined).catch(() => ({ ok: false as const, erro: "Não foi possível salvar. Tente de novo." }));
    setOcupado(false);
    if (!r.ok) return setErro(r.erro);
    setEditando(null);
    router.refresh();
  };

  return (
    <div className="space-y-4">
      {lista.length > 0 && (
        <ul className="grid gap-3 md:grid-cols-2">
          {lista.map((e) => (
            <li key={e.id} className="rounded-3xl p-5 ring-1 ring-line">
              <p className="flex items-center gap-2 font-semibold">
                {e.apelido || "Endereço"}
                {e.principal && <span className="rounded-full bg-ink px-2 py-0.5 text-xs text-white">Principal</span>}
              </p>
              <p className="mt-1 text-sm text-muted">
                {e.destinatario}
                <br />
                {e.logradouro}, {e.numero}
                {e.complemento ? ` · ${e.complemento}` : ""}
                <br />
                {e.bairro} · {e.cidade}/{e.uf} · {mascaraCep(e.cep)}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button className={leve} onClick={() => abrir(e)}>
                  Editar
                </button>
                {!e.principal && (
                  <button
                    className={leve}
                    onClick={async () => {
                      await acoes.salvarEndereco({ ...e, principal: true }, e.id);
                      router.refresh();
                    }}
                  >
                    Tornar principal
                  </button>
                )}
                <button
                  className={leve}
                  onClick={async () => {
                    if (!confirm("Apagar este endereço?")) return;
                    await acoes.apagarEndereco(e.id);
                    router.refresh();
                  }}
                >
                  Apagar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editando === null ? (
        <button className={botao} onClick={() => abrir()}>
          Novo endereço
        </button>
      ) : (
        <form
          className="grid gap-3 rounded-3xl p-5 ring-1 ring-line sm:grid-cols-6"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar();
          }}
        >
          <h2 className="font-bold sm:col-span-6">{editando ? "Editar endereço" : "Novo endereço"}</h2>
          <Campo label="Nome do endereço (ex.: Casa, Trabalho)" className="sm:col-span-3" maxLength={40} value={f.apelido} onChange={(e) => setF({ ...f, apelido: e.target.value })} />
          <Campo label="Quem recebe" autoComplete="name" className="sm:col-span-3" value={f.destinatario} onChange={(e) => setF({ ...f, destinatario: e.target.value })} required />
          <Campo label="CEP" inputMode="numeric" autoComplete="postal-code" className="sm:col-span-2" value={f.cep} onChange={(e) => mudarCep(e.target.value)} required />
          <Campo label="Rua" autoComplete="address-line1" className="sm:col-span-4" value={f.logradouro} onChange={(e) => setF({ ...f, logradouro: e.target.value })} required />
          <Campo label="Número" className="sm:col-span-2" value={f.numero} onChange={(e) => setF({ ...f, numero: e.target.value })} required />
          <Campo label="Complemento" autoComplete="address-line2" className="sm:col-span-4" value={f.complemento} onChange={(e) => setF({ ...f, complemento: e.target.value })} />
          <Campo label="Bairro" className="sm:col-span-2" value={f.bairro} onChange={(e) => setF({ ...f, bairro: e.target.value })} required />
          <Campo label="Cidade" autoComplete="address-level2" className="sm:col-span-3" value={f.cidade} onChange={(e) => setF({ ...f, cidade: e.target.value })} required />
          <label className="block sm:col-span-1">
            <span className="mb-1.5 block text-sm font-medium text-ink-2">UF</span>
            <select aria-label="UF" className="h-12 w-full rounded-xl bg-white px-3 ring-1 ring-line-2 outline-none focus:ring-2 focus:ring-ink" value={f.uf} onChange={(e) => setF({ ...f, uf: e.target.value })} required>
              <option value="" />
              {UFS.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm text-muted sm:col-span-6">
            <input type="checkbox" className="size-4 accent-[var(--color-red)]" checked={f.principal} onChange={(e) => setF({ ...f, principal: e.target.checked })} /> Usar como principal (vem preenchido no checkout)
          </label>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-6">
            <button className={botao} disabled={ocupado}>
              {ocupado ? "Salvando…" : "Salvar endereço"}
            </button>
            {lista.length > 0 && (
              <button type="button" className={leve} onClick={() => setEditando(null)}>
                Cancelar
              </button>
            )}
            {erro && (
              <p role="alert" className="text-sm font-semibold text-red">
                {erro}
              </p>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
