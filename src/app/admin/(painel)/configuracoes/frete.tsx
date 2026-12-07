"use client";

/*
 * Configurações › Frete e entrega: formas de entrega (retirada ou tabela por faixa de CEP) e frete grátis.
 * Os Correios e as transportadoras por API entram no Passo 22; até lá a tabela é da própria loja.
 */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { reais } from "@/lib/format";
import { centavosDeTexto, textoDeCentavos } from "@/modules/catalogo/regras";
import * as acoes from "@/modules/pedidos/acoes-painel";
import type { FreteLista } from "@/modules/pedidos/frete";
import { Icon } from "@/ui/icons";
import { Gaveta, Interruptor, useAviso } from "@/ui/painel/controles";
import { Botao, CampoPainel, Card, Chip, SelectPainel, Vazio } from "@/ui/painel/ui";

type Forma = FreteLista["formas"][number];
type Gratis = FreteLista["gratis"][number];
type FaixaForm = { nome: string; cepInicio: string; cepFim: string; valor: string; pesoKg: string; adicional: string; prazo: string };
type FormaForm = { id?: string; nome: string; tipo: "retirada" | "tabela"; prazoTexto: string; ativo: boolean; ordem: string; faixas: FaixaForm[] };
type GratisForm = { id?: string; nome: string; formaId: string; cepInicio: string; cepFim: string; minimo: string; somenteBicicletas: boolean; ativo: boolean };

const cepMask = (v: string) =>
  v
    .replace(/\D/g, "")
    .slice(0, 8)
    .replace(/^(\d{5})(\d)/, "$1-$2");
const kg = (g: number) => String(g / 1000).replace(".", ",");
const ROTULO_FAIXA: Record<keyof FaixaForm, string> = { nome: "Região", cepInicio: "CEP inicial", cepFim: "CEP final", valor: "Valor", pesoKg: "Kg incluídos", adicional: "R$ por kg a mais", prazo: "Dias úteis" };
const faixaVazia = (): FaixaForm => ({ nome: "", cepInicio: "", cepFim: "", valor: "", pesoKg: "5", adicional: "0,00", prazo: "" });
const daForma = (f: Forma): FormaForm => ({
  id: f.id,
  nome: f.nome,
  tipo: f.tipo,
  prazoTexto: f.prazoTexto,
  ativo: f.ativo,
  ordem: String(f.ordem),
  faixas: f.faixas.map((x) => ({ nome: x.nome, cepInicio: x.cepInicio, cepFim: x.cepFim, valor: textoDeCentavos(x.valorCentavos), pesoKg: kg(x.pesoIncluidoGramas), adicional: textoDeCentavos(x.adicionalPorKgCentavos), prazo: String(x.prazoDias) })),
});

/** Linhas coladas de uma planilha: nome; CEP inicial; CEP final; valor; kg incluídos; R$ por kg a mais; prazo (dias). */
function lerColado(texto: string): FaixaForm[] {
  return texto
    .split(/\r?\n/)
    .map((l) => l.split(/\t|;/).map((c) => c.trim()))
    .filter((c) => c.length >= 4 && /\d{5}-?\d{3}/.test(c[1] ?? ""))
    .map((c) => ({ nome: c[0], cepInicio: cepMask(c[1]), cepFim: cepMask(c[2]), valor: c[3], pesoKg: c[4] || "0", adicional: c[5] || "0,00", prazo: c[6] || "" }));
}

export function FreteConfig({ dados }: { dados: FreteLista }) {
  const router = useRouter();
  const { avisar, aviso } = useAviso();
  const [forma, setForma] = useState<FormaForm | null>(null);
  const [gratis, setGratis] = useState<GratisForm | null>(null);
  const [colar, setColar] = useState("");
  const [erro, setErro] = useState("");
  const [pendente, comecar] = useTransition();
  const tabelas = dados.formas.filter((f) => f.tipo === "tabela");
  const nomeForma = (id: string) => dados.formas.find((f) => f.id === id)?.nome ?? "—";

  const rodar = (fn: () => Promise<{ ok: boolean; erro?: string }>, ok: string, depois: () => void) =>
    comecar(async () => {
      const r = await fn();
      if (!r.ok) return setErro(r.erro ?? "Não deu certo.");
      setErro("");
      depois();
      avisar(ok);
      router.refresh();
    });

  const salvarForma = () => {
    if (!forma) return;
    const faixas: { nome: string; cepInicio: string; cepFim: string; valorCentavos: number; pesoIncluidoGramas: number; adicionalPorKgCentavos: number; prazoDias: number }[] = [];
    for (const [i, x] of forma.faixas.entries()) {
      const valor = centavosDeTexto(x.valor);
      const adicional = centavosDeTexto(x.adicional);
      const peso = Number(x.pesoKg.replace(",", "."));
      if (valor === null || adicional === null || !Number.isFinite(peso) || peso < 0 || !/^\d+$/.test(x.prazo)) return setErro(`Confira a faixa ${i + 1}: valor, kg, R$ por kg e prazo em dias.`);
      faixas.push({ nome: x.nome, cepInicio: x.cepInicio, cepFim: x.cepFim, valorCentavos: valor, pesoIncluidoGramas: Math.round(peso * 1000), adicionalPorKgCentavos: adicional, prazoDias: Number(x.prazo) });
    }
    rodar(() => acoes.salvarFormaFrete({ id: forma.id, nome: forma.nome, tipo: forma.tipo, prazoTexto: forma.prazoTexto, ativo: forma.ativo, ordem: Number(forma.ordem) || 0, faixas }), "Forma de entrega salva", () => setForma(null));
  };

  const salvarGratis = () => {
    if (!gratis) return;
    const minimo = centavosDeTexto(gratis.minimo);
    if (minimo === null) return setErro("Valor mínimo inválido.");
    rodar(
      () => acoes.salvarFreteGratis({ id: gratis.id, nome: gratis.nome, formaId: gratis.formaId, cepInicio: gratis.cepInicio, cepFim: gratis.cepFim, minimoCentavos: minimo, somenteBicicletas: gratis.somenteBicicletas, ativo: gratis.ativo }),
      "Frete grátis salvo",
      () => setGratis(null),
    );
  };

  const mudarFaixa = (i: number, k: keyof FaixaForm, v: string) => forma && setForma({ ...forma, faixas: forma.faixas.map((x, j) => (j === i ? { ...x, [k]: k.startsWith("cep") ? cepMask(v) : v } : x)) });

  return (
    <div className="grid gap-4 xl:grid-cols-[1.3fr_1fr]">
      <Card
        titulo="Formas de entrega"
        className="overflow-hidden"
        ferramentas={
          <Botao
            tom="ink"
            tamanho="card"
            onClick={() => {
              setErro("");
              setForma({ nome: "", tipo: "tabela", prazoTexto: "", ativo: true, ordem: String(dados.formas.length), faixas: [faixaVazia()] });
            }}
          >
            <Icon name="plus" className="size-4" /> Forma
          </Botao>
        }
      >
        {dados.formas.length === 0 ? (
          <Vazio icone="truck" titulo="Nenhuma forma de entrega" texto="Sem forma ativa, o checkout não fecha pedido." />
        ) : (
          <div className="-mx-5 overflow-x-auto">
            <table className="tabela min-w-[520px]">
              <thead>
                <tr>
                  <th>Forma</th>
                  <th>Cálculo</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {dados.formas.map((f) => (
                  <tr
                    key={f.id}
                    className="cursor-pointer"
                    onClick={() => {
                      setErro("");
                      setForma(daForma(f));
                    }}
                  >
                    <td className="font-semibold">{f.nome}</td>
                    <td className="text-sm">{f.tipo === "retirada" ? `Retirada · ${f.prazoTexto}` : `Tabela própria · ${f.faixas.length} faixa${f.faixas.length === 1 ? "" : "s"} de CEP`}</td>
                    <td>{f.ativo ? <Chip tom="ok">Ativa</Chip> : <Chip>Desativada</Chip>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-muted">O cliente vê as formas ativas que atendem o CEP dele, nesta ordem. Prazo = prazo da faixa + manuseio do produto.</p>
      </Card>

      <div className="space-y-4">
        <Card
          titulo="Frete grátis"
          ferramentas={
            tabelas.length > 0 && (
              <Botao
                tom="ghost"
                tamanho="card"
                onClick={() => {
                  setErro("");
                  setGratis({ nome: "", formaId: tabelas[0].id, cepInicio: "", cepFim: "", minimo: "", somenteBicicletas: false, ativo: true });
                }}
              >
                <Icon name="plus" className="size-4" /> Regra
              </Botao>
            )
          }
        >
          {dados.gratis.length === 0 ? (
            <p className="text-sm text-muted">{tabelas.length ? "Nenhuma regra. Ex.: Sul acima de R$ 299 no PAC." : "Cadastre uma forma por tabela primeiro."}</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {dados.gratis.map((g: Gratis) => (
                <li key={g.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setErro("");
                      setGratis({ id: g.id, nome: g.nome, formaId: g.formaId, cepInicio: g.cepInicio, cepFim: g.cepFim, minimo: g.minimoCentavos ? textoDeCentavos(g.minimoCentavos) : "", somenteBicicletas: g.somenteBicicletas, ativo: g.ativo });
                    }}
                    className="tile flex w-full justify-between gap-3 p-3 text-left hover:bg-white"
                  >
                    <span>
                      <span className="font-semibold">{g.nome}</span>
                      <span className="block text-xs text-muted">
                        {nomeForma(g.formaId)} · {g.cepInicio ? `CEP ${g.cepInicio} a ${g.cepFim}` : "Brasil todo"}
                        {g.somenteBicicletas && " · com bicicleta no carrinho"}
                      </span>
                    </span>
                    <span className="text-right font-semibold whitespace-nowrap">
                      {g.minimoCentavos ? `acima de ${reais(g.minimoCentavos)}` : "sempre"}
                      {!g.ativo && <span className="block text-xs font-normal text-muted">desativada</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card titulo="Correios (contrato)">
          <p className="text-sm text-muted">Preço e prazo pela API do contrato, etiqueta e rastreio entram com as credenciais dos Correios (Passo 22). Até lá, cadastre PAC e Sedex como tabela própria.</p>
        </Card>
      </div>

      {forma && (
        <Gaveta
          titulo={forma.id ? forma.nome : "Nova forma de entrega"}
          sub={forma.tipo === "retirada" ? "Grátis; o cliente retira na loja." : "Preço por faixa de CEP. A faixa mais estreita vence (dá para fazer exceções dentro de uma faixa geral)."}
          fechar={() => setForma(null)}
          largura="max-w-[880px]"
          rodape={
            <>
              {forma.id ? (
                <Botao tom="ghost" disabled={pendente} onClick={() => rodar(() => acoes.excluirFormaFrete(forma.id!), "Forma excluída", () => setForma(null))}>
                  Excluir
                </Botao>
              ) : (
                <Botao tom="ghost" onClick={() => setForma(null)}>
                  Cancelar
                </Botao>
              )}
              <Botao tom="ink" disabled={pendente} onClick={salvarForma}>
                Salvar
              </Botao>
            </>
          }
        >
          <div className="grid gap-3 sm:grid-cols-4">
            <CampoPainel label="Nome que o cliente vê" value={forma.nome} onChange={(e) => setForma({ ...forma, nome: e.target.value })} className="sm:col-span-2" placeholder="PAC, Sedex, Entrega ShopBike…" />
            <SelectPainel
              label="Tipo"
              value={forma.tipo}
              disabled={!!forma.id}
              onChange={(e) => setForma({ ...forma, tipo: e.target.value as FormaForm["tipo"] })}
              opcoes={[
                { valor: "tabela", rotulo: "Tabela por CEP" },
                { valor: "retirada", rotulo: "Retirada na loja" },
              ]}
            />
            <CampoPainel label="Ordem" inputMode="numeric" value={forma.ordem} onChange={(e) => setForma({ ...forma, ordem: e.target.value.replace(/\D/g, "") })} />
            {forma.tipo === "retirada" && <CampoPainel label="Quando fica pronto" value={forma.prazoTexto} onChange={(e) => setForma({ ...forma, prazoTexto: e.target.value })} className="sm:col-span-4" placeholder="Pronta para retirar em até 1 dia útil, já montada" />}
          </div>
          <label className="mt-4 flex items-center justify-between rounded-2xl bg-white p-3 text-sm ring-1 ring-black/5">
            Ativa na loja
            <Interruptor ligado={forma.ativo} rotulo="Ativa" onChange={(v) => setForma({ ...forma, ativo: v })} />
          </label>
          {forma.tipo === "tabela" && (
            <div className="mt-4">
              <div className="-mx-1 overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th className="px-1 py-1 font-medium">Região</th>
                      <th className="px-1 py-1 font-medium">CEP inicial</th>
                      <th className="px-1 py-1 font-medium">CEP final</th>
                      <th className="px-1 py-1 font-medium">Valor (R$)</th>
                      <th className="px-1 py-1 font-medium">Até (kg)</th>
                      <th className="px-1 py-1 font-medium">+ R$/kg</th>
                      <th className="px-1 py-1 font-medium">Dias úteis</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {forma.faixas.map((x, i) => (
                      <tr key={i}>
                        {(["nome", "cepInicio", "cepFim", "valor", "pesoKg", "adicional", "prazo"] as const).map((k) => (
                          <td key={k} className="px-1 py-1">
                            <input value={x[k]} onChange={(e) => mudarFaixa(i, k, e.target.value)} aria-label={`${ROTULO_FAIXA[k]} da faixa ${i + 1}`} inputMode={k === "nome" ? "text" : "decimal"} className="h-9 w-full rounded-lg bg-white px-2 campo" />
                          </td>
                        ))}
                        <td className="px-1 py-1">
                          <button type="button" onClick={() => setForma({ ...forma, faixas: forma.faixas.filter((_, j) => j !== i) })} className="grid size-9 place-items-center rounded-full hover:bg-white" aria-label={`Tirar faixa ${i + 1}`}>
                            <Icon name="close" className="size-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" onClick={() => setForma({ ...forma, faixas: [...forma.faixas, faixaVazia()] })} className="mt-2 text-sm font-semibold">
                + Faixa
              </button>
              <details className="mt-3 rounded-2xl bg-white p-3 text-sm ring-1 ring-black/5">
                <summary className="cursor-pointer font-semibold">Colar faixas de uma planilha</summary>
                <p className="mt-2 text-xs text-muted">Uma faixa por linha, nas colunas: região; CEP inicial; CEP final; valor; kg incluídos; R$ por kg a mais; dias úteis.</p>
                <textarea value={colar} onChange={(e) => setColar(e.target.value)} className="mt-2 h-24 w-full rounded-xl bg-snow p-2 font-mono text-xs campo" placeholder={"Sul;80000-000;99999-999;29,90;5;3,00;4"} />
                <Botao
                  tom="ghost"
                  tamanho="card"
                  onClick={() => {
                    const novas = lerColado(colar);
                    if (!novas.length) return setErro("Nenhuma linha reconhecida.");
                    setForma({ ...forma, faixas: [...forma.faixas.filter((x) => x.cepInicio || x.valor), ...novas] });
                    setColar("");
                    setErro("");
                  }}
                >
                  Adicionar linhas
                </Botao>
              </details>
            </div>
          )}
          {erro && (
            <p role="alert" className="mt-3 text-sm font-semibold text-danger">
              {erro}
            </p>
          )}
        </Gaveta>
      )}

      {gratis && (
        <Gaveta
          titulo={gratis.id ? gratis.nome : "Nova regra de frete grátis"}
          sub="Vale para o valor dos produtos depois do cupom."
          fechar={() => setGratis(null)}
          rodape={
            <>
              {gratis.id ? (
                <Botao tom="ghost" disabled={pendente} onClick={() => rodar(() => acoes.excluirFreteGratis(gratis.id!), "Regra excluída", () => setGratis(null))}>
                  Excluir
                </Botao>
              ) : (
                <Botao tom="ghost" onClick={() => setGratis(null)}>
                  Cancelar
                </Botao>
              )}
              <Botao tom="ink" disabled={pendente} onClick={salvarGratis}>
                Salvar
              </Botao>
            </>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <CampoPainel label="Nome" value={gratis.nome} onChange={(e) => setGratis({ ...gratis, nome: e.target.value })} placeholder="Sul acima de R$ 299" className="sm:col-span-2" />
            <SelectPainel label="Forma de entrega" value={gratis.formaId} onChange={(e) => setGratis({ ...gratis, formaId: e.target.value })} opcoes={tabelas.map((f) => ({ valor: f.id, rotulo: f.nome }))} />
            <CampoPainel label="Pedido mínimo (R$)" inputMode="decimal" value={gratis.minimo} onChange={(e) => setGratis({ ...gratis, minimo: e.target.value })} placeholder="Sem mínimo" />
            <CampoPainel label="CEP inicial" value={gratis.cepInicio} onChange={(e) => setGratis({ ...gratis, cepInicio: cepMask(e.target.value) })} dica="Vazio: Brasil todo" />
            <CampoPainel label="CEP final" value={gratis.cepFim} onChange={(e) => setGratis({ ...gratis, cepFim: cepMask(e.target.value) })} />
          </div>
          <div className="mt-4 space-y-3 rounded-2xl bg-white p-4 text-sm ring-1 ring-black/5">
            <label className="flex items-center justify-between gap-3">
              Só quando houver bicicleta no carrinho
              <Interruptor ligado={gratis.somenteBicicletas} rotulo="Só com bicicleta" onChange={(v) => setGratis({ ...gratis, somenteBicicletas: v })} />
            </label>
            <label className="flex items-center justify-between gap-3">
              Ativa
              <Interruptor ligado={gratis.ativo} rotulo="Ativa" onChange={(v) => setGratis({ ...gratis, ativo: v })} />
            </label>
          </div>
          {erro && (
            <p role="alert" className="mt-3 text-sm font-semibold text-danger">
              {erro}
            </p>
          )}
        </Gaveta>
      )}
      {aviso}
    </div>
  );
}
