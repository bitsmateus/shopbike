"use client";

/*
 * Nomes em lote: passa para caixa normal os nomes que vieram da Bruning todos em maiúsculas.
 * Mostra a prévia antes; nome escrito por alguém (com minúsculas) e o endereço do produto não mudam.
 */
import { useEffect, useState, useTransition } from "react";
import * as acoes from "@/modules/catalogo/acoes";
import { Gaveta } from "@/ui/painel/controles";
import { Botao } from "@/ui/painel/ui";

type Previa = { total: number; mudam: number; exemplos: { id: string; antes: string; depois: string }[] };

export function NomesLote({ alvo: alvoInicial, quantos, fechar, aoTerminar }: { alvo: acoes.AlvoLote; quantos: string; fechar: () => void; aoTerminar: (aviso: string) => void }) {
  // a seleção fica fixa enquanto a gaveta está aberta (a prévia não é refeita a cada render da lista)
  const [alvo] = useState(alvoInicial);
  const [pendente, iniciar] = useTransition();
  const [erro, setErro] = useState("");
  const [previa, setPrevia] = useState<Previa | null>(null);

  useEffect(() => {
    let vivo = true;
    acoes.previaNomesEmLote(alvo).then((r) => {
      if (!vivo) return;
      if (!r.ok) setErro(r.erro);
      else setPrevia(r);
    });
    return () => {
      vivo = false;
    };
  }, [alvo]);

  const aplicar = () =>
    iniciar(async () => {
      setErro("");
      const r = await acoes.arrumarNomesEmLote(alvo);
      if (!r.ok) return setErro(r.erro);
      aoTerminar(r.aviso);
    });

  return (
    <Gaveta
      titulo="Nomes em caixa normal"
      sub={`Seleção: ${quantos}. Só muda nome escrito todo em maiúsculas; fica no histórico de cada produto.`}
      fechar={fechar}
      largura="max-w-[640px]"
      rodape={
        <>
          <Botao tom="ghost" onClick={fechar}>
            Cancelar
          </Botao>
          <Botao onClick={aplicar} disabled={pendente || !previa?.mudam}>
            {pendente ? "Aplicando…" : previa?.mudam ? `Aplicar em ${previa.mudam.toLocaleString("pt-BR")}` : "Aplicar"}
          </Botao>
        </>
      }
    >
      {!previa && !erro && <p className="text-sm text-muted">Montando a prévia…</p>}
      {erro && (
        <p className="text-sm font-medium text-danger" role="alert">
          {erro}
        </p>
      )}
      {previa && (
        <>
          <p className="text-sm text-ink-2">
            {previa.mudam
              ? `${previa.mudam.toLocaleString("pt-BR")} de ${previa.total.toLocaleString("pt-BR")} nomes mudam. Siglas, códigos e medidas ficam como estão; o endereço do produto não muda.`
              : "Nenhum nome desta seleção está todo em maiúsculas."}
          </p>
          <p className="mt-2 text-xs text-muted">Dica: ligue antes os produtos da loja antiga (Endereços da Climba): o nome de lá, já escrito, entra primeiro.</p>
          {previa.exemplos.length > 0 && (
            <ul className="mt-4 divide-y divide-line text-sm">
              {previa.exemplos.map((e) => (
                <li key={e.id} className="py-2">
                  <span className="block text-xs text-muted">{e.antes}</span>
                  <span className="block font-medium">{e.depois}</span>
                </li>
              ))}
            </ul>
          )}
          {previa.mudam > previa.exemplos.length && <p className="mt-2 text-xs text-muted">Mostrando {previa.exemplos.length} exemplos.</p>}
        </>
      )}
    </Gaveta>
  );
}
