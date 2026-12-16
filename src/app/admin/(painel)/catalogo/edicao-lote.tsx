"use client";

import { useState, useTransition } from "react";
import * as acoes from "@/modules/catalogo/acoes";
import { Gaveta } from "@/ui/painel/controles";
import { Botao, CampoPainel } from "@/ui/painel/ui";

export type TipoLote = "categoria" | "marca" | "peso";
type Opcao = { id: string; nome: string };

const TITULO: Record<TipoLote, string> = { categoria: "Categoria em lote", marca: "Marca em lote", peso: "Peso em lote" };

/** Gaveta da edição em lote: uma mudança (categoria, marca ou peso) para todos os produtos selecionados. */
export function EdicaoLote({
  tipo,
  alvo,
  quantos,
  categorias,
  marcas,
  fechar,
  aoTerminar,
}: {
  tipo: TipoLote;
  alvo: acoes.AlvoLote;
  quantos: string;
  categorias: Opcao[];
  marcas: Opcao[];
  fechar: () => void;
  aoTerminar: (aviso: string) => void;
}) {
  const [pendente, iniciar] = useTransition();
  const [erro, setErro] = useState("");
  const [categoriaId, setCategoriaId] = useState("");
  const [modo, setModo] = useState<"trocar" | "adicionar">("trocar");
  const [marcaId, setMarcaId] = useState("");
  const [peso, setPeso] = useState({ peso: "", altura: "", largura: "", comprimento: "" });
  const so = (k: keyof typeof peso) => (e: React.ChangeEvent<HTMLInputElement>) => setPeso({ ...peso, [k]: e.target.value.replace(/\D/g, "") });

  const pronto = tipo === "categoria" ? Boolean(categoriaId) : tipo === "marca" ? true : Boolean(peso.peso);
  const aplicar = () =>
    iniciar(async () => {
      setErro("");
      const mudanca = tipo === "categoria" ? { tipo, categoriaId, modo } : tipo === "marca" ? { tipo, marcaId: marcaId || null } : { tipo, ...peso };
      const r = await acoes.editarEmLote(alvo, mudanca);
      if (!r.ok) return setErro(r.erro);
      aoTerminar(r.aviso);
    });

  return (
    <Gaveta
      titulo={TITULO[tipo]}
      sub={`Vale para ${quantos}. Fica no histórico de cada produto.`}
      fechar={fechar}
      largura="max-w-[480px]"
      rodape={
        <>
          <Botao tom="ghost" onClick={fechar}>
            Cancelar
          </Botao>
          <Botao type="submit" form="form-lote" disabled={pendente || !pronto}>
            {pendente ? "Aplicando…" : "Aplicar"}
          </Botao>
        </>
      }
    >
      <form
        id="form-lote"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (pronto) aplicar();
        }}
      >
        {tipo === "categoria" && (
          <>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-ink-2">Categoria</span>
              <select autoFocus value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)} className="campo h-10 w-full rounded-xl bg-white px-3 text-sm">
                <option value="">Escolha…</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="space-y-2 text-sm">
              <legend className="mb-1.5 font-medium text-ink-2">Como</legend>
              <label className="flex items-start gap-2">
                <input type="radio" name="modo" checked={modo === "trocar"} onChange={() => setModo("trocar")} className="mt-0.5 size-4 accent-[var(--color-ink)]" />
                <span>
                  <strong>Trocar</strong>: passa a ser a única categoria (a principal). As outras saem.
                </span>
              </label>
              <label className="flex items-start gap-2">
                <input type="radio" name="modo" checked={modo === "adicionar"} onChange={() => setModo("adicionar")} className="mt-0.5 size-4 accent-[var(--color-ink)]" />
                <span>
                  <strong>Adicionar</strong>: entra junto com as que o produto já tem (vira principal só se ele não tinha nenhuma).
                </span>
              </label>
            </fieldset>
          </>
        )}
        {tipo === "marca" && (
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-ink-2">Marca</span>
            <select autoFocus value={marcaId} onChange={(e) => setMarcaId(e.target.value)} className="campo h-10 w-full rounded-xl bg-white px-3 text-sm">
              <option value="">Sem marca</option>
              {marcas.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nome}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-muted">A sincronização com a Bruning não troca a marca escolhida aqui.</span>
          </label>
        )}
        {tipo === "peso" && (
          <>
            <CampoPainel autoFocus label="Peso (gramas)" value={peso.peso} onChange={so("peso")} inputMode="numeric" placeholder="800" dica="Peso real: deixa de ser estimado pela categoria." />
            <div className="grid grid-cols-3 gap-3">
              <CampoPainel label="Altura (cm)" value={peso.altura} onChange={so("altura")} inputMode="numeric" />
              <CampoPainel label="Largura (cm)" value={peso.largura} onChange={so("largura")} inputMode="numeric" />
              <CampoPainel label="Comprimento (cm)" value={peso.comprimento} onChange={so("comprimento")} inputMode="numeric" />
            </div>
            <p className="text-xs text-muted">Medida vazia não muda a do produto.</p>
          </>
        )}
        {erro && (
          <p role="alert" className="text-sm font-medium text-danger">
            {erro}
          </p>
        )}
      </form>
    </Gaveta>
  );
}
