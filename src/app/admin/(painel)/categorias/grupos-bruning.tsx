"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { numero } from "@/lib/format";
import * as acoes from "@/modules/catalogo/acoes";
import type { LinhaGrupo } from "@/modules/catalogo/grupos-bruning-repositorio";
import { useAviso } from "@/ui/painel/controles";
import { Botao, Card, Chip } from "@/ui/painel/ui";

type Opcao = { id: string; nome: string };

/**
 * Grupos da Bruning → categorias da loja. Ligar um grupo dá a categoria a todos os produtos dele que
 * ainda não têm nenhuma, inclusive os que a Bruning trouxer depois. Categoria escolhida à mão não muda.
 */
export function GruposBruning({ grupos, categorias }: { grupos: LinhaGrupo[]; categorias: Opcao[] }) {
  const router = useRouter();
  const { avisar, aviso } = useAviso();
  const [pendente, iniciar] = useTransition();
  const [soFaltando, setSoFaltando] = useState(false);
  const total = grupos.reduce((s, g) => s + g.produtos, 0);
  const sem = grupos.reduce((s, g) => s + g.semCategoria, 0);
  const sugestoes = grupos.filter((g) => !g.ligada && g.sugestao);
  const produtosSugeridos = sugestoes.reduce((s, g) => s + g.semCategoria, 0);
  const lista = soFaltando ? grupos.filter((g) => !g.ligada && !g.peloGrupo) : grupos;

  const ligar = (g: LinhaGrupo, categoriaId: string | null) =>
    iniciar(async () => {
      const r = await acoes.ligarGrupoBruning({ grupo: g.grupo, subgrupo: g.subgrupo, categoriaId });
      if (!r.ok) return avisar(r.erro);
      avisar(categoriaId ? `${g.rotulo} ligado${r.aplicados ? `: ${numero(r.aplicados)} produto(s) receberam a categoria` : ""}` : `${g.rotulo} desligado`);
      router.refresh();
    });

  const criarTodas = () =>
    iniciar(async () => {
      const r = await acoes.criarELigarSugestoesBruning();
      avisar(
        `${numero(r.ligadas)} grupo(s) ligados, ${numero(r.criadas)} categoria(s) criadas, ${numero(r.aplicados)} produto(s) com categoria${r.erros.length ? `. ${r.erros.length} com erro` : ""}`,
      );
      router.refresh();
    });

  return (
    <>
      <Card titulo="Categorias pelos grupos da Bruning">
        <p className="-mt-2 text-sm text-muted">
          <strong className="text-ink">{numero(total - sem)}</strong> de {numero(total)} produtos da Bruning já têm categoria. Ligue cada grupo a uma categoria: os produtos dele que ainda não têm
          nenhuma recebem na hora, e os que chegarem depois também. Categoria escolhida à mão nunca é trocada.
        </p>
        {sugestoes.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-[var(--radius-tile)] bg-snow p-3">
            <p className="min-w-[240px] flex-1 text-sm">
              <strong>{numero(sugestoes.length)} grupos</strong> ({numero(produtosSugeridos)} produtos sem categoria) têm par na loja antiga. As categorias são criadas com o mesmo endereço de lá, para
              o redirecionamento da virada funcionar sozinho.
            </p>
            <Botao type="button" tamanho="card" disabled={pendente} onClick={criarTodas}>
              {pendente ? "Aplicando…" : `Criar e ligar as ${numero(sugestoes.length)} sugestões`}
            </Botao>
          </div>
        )}
      </Card>

      <Card className="mt-4 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/5 px-5 py-3">
          <p className="text-sm font-semibold">
            {numero(grupos.length)} grupos e subgrupos · {numero(sem)} produtos sem categoria
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={soFaltando} onChange={(e) => setSoFaltando(e.target.checked)} className="size-4 accent-[var(--color-ink)]" />
            Só os sem ligação
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="tabela min-w-[860px]">
            <thead>
              <tr>
                <th>Grupo da Bruning</th>
                <th className="text-right">Produtos</th>
                <th>Categoria da loja</th>
                <th>Sugestão (loja antiga)</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((g) => (
                <tr key={`${g.grupo}|${g.subgrupo}`}>
                  <td className="font-semibold">{g.rotulo}</td>
                  <td className="text-right tabular">
                    {numero(g.produtos)}
                    {g.semCategoria > 0 && <span className="block text-xs font-normal text-muted">{numero(g.semCategoria)} sem categoria</span>}
                  </td>
                  <td className="w-[300px]">
                    <select
                      aria-label={`Categoria para ${g.rotulo}`}
                      value={g.ligada?.id ?? ""}
                      disabled={pendente}
                      onChange={(e) => ligar(g, e.target.value || null)}
                      className="campo h-9 w-full rounded-xl bg-white px-2 text-sm"
                    >
                      <option value="">{g.peloGrupo ? `Pelo grupo: ${g.peloGrupo.nome}` : "Sem ligação"}</option>
                      {categorias.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nome}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="text-sm">
                    {g.sugestao ? (
                      <>
                        <span className="block">{g.sugestao.pai ? `${g.sugestao.pai.nome} › ${g.sugestao.nome}` : g.sugestao.nome}</span>
                        <span className="text-xs text-muted">
                          /c/{g.sugestao.slug} · {g.sugestao.existe ? "já existe" : "será criada"}
                        </span>
                      </>
                    ) : (
                      <Chip tom="apagado">Sem par na loja antiga</Chip>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {aviso}
    </>
  );
}
