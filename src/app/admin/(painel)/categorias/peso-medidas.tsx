"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { numero } from "@/lib/format";
import * as acoes from "@/modules/catalogo/acoes";
import type { PesoPadrao } from "@/modules/catalogo/peso-categoria";
import type { LinhaPeso } from "@/modules/catalogo/peso-categoria-repositorio";
import { useAviso } from "@/ui/painel/controles";
import { Botao, Card, Chip } from "@/ui/painel/ui";

type Resumo = { produtos: number; reais: number; estimados: number; semPeso: number };

const txt = (n: number | null | undefined) => (n ? String(n) : "");
const caixa = (p: PesoPadrao) => (p.alturaCm || p.larguraCm || p.comprimentoCm ? ` · ${p.alturaCm ?? "?"}×${p.larguraCm ?? "?"}×${p.comprimentoCm ?? "?"} cm` : "");

/**
 * Peso e caixa padrão por categoria. Produto sem peso recebe o da categoria (ou da mãe), marcado como
 * estimado. Peso digitado no cadastro nunca é trocado; mudar o padrão atualiza só os estimados.
 */
export function PesoMedidas({ linhas, resumo }: { linhas: LinhaPeso[]; resumo: Resumo }) {
  const router = useRouter();
  const { avisar, aviso } = useAviso();
  const [pendente, iniciar] = useTransition();
  const [soSem, setSoSem] = useState(false);
  const semPadraoComSugestao = linhas.filter((l) => !l.padrao && l.sugestao).length;
  const lista = soSem ? linhas.filter((l) => !l.padrao) : linhas;

  const preencher = () =>
    iniciar(async () => {
      const r = await acoes.preencherPesosSugeridos();
      avisar(`${numero(r.preenchidas)} categoria(s) com peso sugerido · ${numero(r.aplicados)} produto(s) com peso estimado`);
      router.refresh();
    });

  return (
    <>
      <Card titulo="Peso e medidas para o frete">
        <p className="-mt-2 text-sm text-muted">
          Sem peso o frete sai errado. Cada categoria pode ter um peso e uma caixa padrão: o produto sem peso recebe o da categoria (ou da categoria mãe) e fica marcado como{" "}
          <strong className="text-ink">estimado</strong>. Quando alguém digita o peso real no cadastro, ele nunca mais é trocado. Mudar o padrão atualiza só os estimados.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Numero rotulo="Peso real (digitado)" valor={resumo.reais} total={resumo.produtos} />
          <Numero rotulo="Peso estimado pela categoria" valor={resumo.estimados} total={resumo.produtos} />
          <Numero rotulo="Sem peso" valor={resumo.semPeso} total={resumo.produtos} destaque={resumo.semPeso > 0} />
        </div>
        {semPadraoComSugestao > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-[var(--radius-tile)] bg-snow p-3">
            <p className="min-w-[240px] flex-1 text-sm">
              <strong>{numero(semPadraoComSugestao)} categorias</strong> sem padrão têm uma sugestão pelo nome (pneu, capacete, bicicleta…). São valores médios para começar: confira os de bicicleta e
              e-bike, que pesam mais no frete.
            </p>
            <Botao type="button" tamanho="card" disabled={pendente} onClick={preencher}>
              {pendente ? "Aplicando…" : "Preencher as sugestões"}
            </Botao>
          </div>
        )}
      </Card>

      <Card className="mt-4 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/5 px-5 py-3">
          <p className="text-sm font-semibold">{numero(linhas.length)} categorias</p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={soSem} onChange={(e) => setSoSem(e.target.checked)} className="size-4 accent-[var(--color-ink)]" />
            Só as sem padrão
          </label>
        </div>
        {linhas.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">Nenhuma categoria ainda. Crie as categorias (ou ligue os grupos da Bruning) primeiro.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tabela min-w-[980px]">
              <thead>
                <tr>
                  <th>Categoria</th>
                  <th className="text-right">Produtos</th>
                  <th>Peso (g) · altura × largura × comprimento (cm)</th>
                  <th>Sugestão</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((l) => (
                  <Linha key={l.id} l={l} avisar={avisar} aoSalvar={() => router.refresh()} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {aviso}
    </>
  );
}

function Numero({ rotulo, valor, total, destaque }: { rotulo: string; valor: number; total: number; destaque?: boolean }) {
  return (
    <div className="rounded-[var(--radius-tile)] bg-snow p-3">
      <p className="text-xs text-muted">{rotulo}</p>
      <p className={`text-xl font-bold tabular ${destaque ? "text-warn" : ""}`}>{numero(valor)}</p>
      <p className="text-xs text-muted">{total ? `${Math.round((valor / total) * 100)}% dos ${numero(total)} produtos` : "—"}</p>
    </div>
  );
}

function Linha({ l, avisar, aoSalvar }: { l: LinhaPeso; avisar: (m: string) => void; aoSalvar: () => void }) {
  const [pendente, iniciar] = useTransition();
  const inicial = { peso: txt(l.padrao?.pesoGramas), altura: txt(l.padrao?.alturaCm), largura: txt(l.padrao?.larguraCm), comprimento: txt(l.padrao?.comprimentoCm) };
  const [v, setV] = useState(inicial);
  const mudou = (Object.keys(inicial) as (keyof typeof inicial)[]).some((k) => v[k] !== inicial[k]);
  const muda = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value.replace(/\D/g, "") });

  const salvar = (dados = v) =>
    iniciar(async () => {
      const r = await acoes.salvarPesoPadrao({ categoriaId: l.id, ...dados });
      if (!r.ok) return avisar(r.erro);
      avisar(`${l.nome}: ${dados.peso ? "padrão salvo" : "padrão retirado"}${r.aplicados ? ` · ${numero(r.aplicados)} produto(s) com peso estimado` : ""}`);
      aoSalvar();
    });

  const campo = (k: keyof typeof v, rotulo: string, largura: string) => (
    <input
      aria-label={`${rotulo} de ${l.nome}`}
      value={v[k]}
      onChange={muda(k)}
      inputMode="numeric"
      placeholder={rotulo === "Peso" ? "g" : "cm"}
      className={`campo h-9 ${largura} rounded-xl bg-white px-2 text-sm tabular`}
    />
  );

  return (
    <tr>
      <td style={{ paddingLeft: `${20 + l.nivel * 18}px` }}>
        <span className={l.nivel ? "" : "font-semibold"}>{l.nome}</span>
        {l.nivel > 0 && <span className="block text-xs text-muted">{l.caminho}</span>}
      </td>
      <td className="text-right tabular">
        {numero(l.produtos)}
        {(l.estimados > 0 || l.semPeso > 0) && (
          <span className="block text-xs font-normal text-muted">
            {[l.estimados && `${numero(l.estimados)} estimado(s)`, l.semPeso && `${numero(l.semPeso)} sem peso`].filter(Boolean).join(" · ")}
          </span>
        )}
      </td>
      <td>
        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            salvar();
          }}
        >
          {campo("peso", "Peso", "w-20")}
          <span className="text-muted">·</span>
          {campo("altura", "Altura", "w-14")}
          <span className="text-muted">×</span>
          {campo("largura", "Largura", "w-14")}
          <span className="text-muted">×</span>
          {campo("comprimento", "Comprimento", "w-14")}
          <Botao type="submit" tamanho="card" tom="ghost" disabled={pendente || !mudou}>
            {pendente ? "…" : "Salvar"}
          </Botao>
        </form>
      </td>
      <td className="text-sm">
        {l.sugestao ? (
          l.padrao?.pesoGramas === l.sugestao.pesoGramas ? (
            <Chip tom="apagado">Em uso</Chip>
          ) : (
            <button
              type="button"
              disabled={pendente}
              className="text-left underline decoration-black/20 underline-offset-2 hover:decoration-black"
              onClick={() => {
                const s = { peso: txt(l.sugestao?.pesoGramas), altura: txt(l.sugestao?.alturaCm), largura: txt(l.sugestao?.larguraCm), comprimento: txt(l.sugestao?.comprimentoCm) };
                setV(s);
                salvar(s);
              }}
            >
              Usar {numero(l.sugestao.pesoGramas)} g{caixa(l.sugestao)}
            </button>
          )
        ) : (
          <span className="text-xs text-muted">{l.nivel ? "Vale o da mãe, se tiver" : "—"}</span>
        )}
      </td>
    </tr>
  );
}
