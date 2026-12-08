"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cn, reais } from "@/lib/format";
import { centavosDeTexto, textoDeCentavos } from "@/modules/catalogo/regras";
import type { Abrangencia, TipoCupom } from "@/modules/pedidos";
import * as acoes from "@/modules/pedidos/acoes-painel";
import type { CupomLista } from "@/modules/pedidos/cupons";
import { Icon } from "@/ui/icons";
import { Gaveta, Interruptor, useAviso } from "@/ui/painel/controles";
import { Botao, CampoPainel, Card, Chip, SelectPainel, Vazio } from "@/ui/painel/ui";

type Alvo = { id: string; nome: string };
type Alvos = { categorias: Alvo[]; marcas: Alvo[]; vendedores: Alvo[] };

const ROTULO_TIPO: Record<TipoCupom, string> = { percentual: "% de desconto", valor: "R$ de desconto", frete_gratis: "Frete grátis" };
const ROTULO_ABRANGENCIA: Record<Abrangencia, string> = { todos: "Todo o site", categoria: "Categorias", marca: "Marcas", produtos: "Produtos" };
const valorTxt = (c: Pick<CupomLista, "tipo" | "valor">) => (c.tipo === "percentual" ? `${c.valor}%` : c.tipo === "valor" ? reais(c.valor) : "Frete grátis");
const dataBR = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : null);
const dataForm = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }) : "");

function regraTxt(c: CupomLista) {
  const partes = [c.abrangencia === "todos" ? "Todo o site" : `${ROTULO_ABRANGENCIA[c.abrangencia]}: ${c.alvos.map((a) => a.nome).join(", ")}`];
  if (c.primeiraCompra) partes.push("só primeira compra");
  if (c.usosPorDocumento) partes.push(`${c.usosPorDocumento} uso${c.usosPorDocumento > 1 ? "s" : ""} por CPF`);
  if (c.acumulaPix) partes.push("soma com o Pix");
  if (c.automatico) partes.push("automático");
  if (c.vendedor) partes.push(`vendedor: ${c.vendedor}`);
  return partes.join(" · ");
}

type Form = {
  id?: string;
  codigo: string;
  descricao: string;
  tipo: TipoCupom;
  valor: string;
  abrangencia: Abrangencia;
  alvos: Alvo[];
  minimo: string;
  limiteUsos: string;
  usosPorDocumento: string;
  primeiraCompra: boolean;
  acumulaPix: boolean;
  automatico: boolean;
  vendedorId: string;
  inicio: string;
  fim: string;
  ativo: boolean;
};

const novo = (): Form => ({ codigo: "", descricao: "", tipo: "percentual", valor: "", abrangencia: "todos", alvos: [], minimo: "", limiteUsos: "", usosPorDocumento: "1", primeiraCompra: false, acumulaPix: false, automatico: false, vendedorId: "", inicio: "", fim: "", ativo: true });
const doCupom = (c: CupomLista): Form => ({
  id: c.id,
  codigo: c.codigo,
  descricao: c.descricao,
  tipo: c.tipo,
  valor: c.tipo === "valor" ? textoDeCentavos(c.valor) : c.tipo === "percentual" ? String(c.valor) : "",
  abrangencia: c.abrangencia,
  alvos: c.alvos,
  minimo: c.minimoCentavos ? textoDeCentavos(c.minimoCentavos) : "",
  limiteUsos: c.limiteUsos ? String(c.limiteUsos) : "",
  usosPorDocumento: c.usosPorDocumento ? String(c.usosPorDocumento) : "",
  primeiraCompra: c.primeiraCompra,
  acumulaPix: c.acumulaPix,
  automatico: c.automatico,
  vendedorId: c.vendedorId ?? "",
  inicio: dataForm(c.inicio),
  fim: dataForm(c.fim),
  ativo: c.ativo,
});

const inteiroOuNull = (s: string) => (s.trim() ? Number(s.replace(/\D/g, "")) : null);

export function Cupons({ cupons, alvos }: { cupons: CupomLista[]; alvos: Alvos }) {
  const router = useRouter();
  const { avisar, aviso } = useAviso();
  const [f, setF] = useState<Form | null>(null);
  const [erro, setErro] = useState("");
  const [pendente, comecar] = useTransition();

  const rodar = (fn: () => Promise<{ ok: boolean; erro?: string }>, ok: string, depois?: () => void) =>
    comecar(async () => {
      const r = await fn();
      if (!r.ok) return setErro(r.erro ?? "Não deu certo.");
      setErro("");
      depois?.();
      avisar(ok);
      router.refresh();
    });

  const salvar = () => {
    if (!f) return;
    const valor = f.tipo === "valor" ? centavosDeTexto(f.valor) : f.tipo === "percentual" ? Number(f.valor.replace(",", ".")) : 0;
    const minimo = centavosDeTexto(f.minimo);
    if (valor === null || Number.isNaN(valor) || !Number.isInteger(valor)) return setErro(f.tipo === "percentual" ? "Percentual inteiro, de 1 a 90." : "Valor inválido.");
    if (minimo === null) return setErro("Pedido mínimo inválido.");
    rodar(
      () =>
        acoes.salvarCupom({
          id: f.id,
          codigo: f.codigo,
          descricao: f.descricao,
          tipo: f.tipo,
          valor,
          abrangencia: f.abrangencia,
          alvoIds: f.alvos.map((a) => a.id),
          minimoCentavos: minimo,
          limiteUsos: inteiroOuNull(f.limiteUsos),
          usosPorDocumento: inteiroOuNull(f.usosPorDocumento),
          primeiraCompra: f.primeiraCompra,
          acumulaPix: f.acumulaPix,
          automatico: f.automatico,
          vendedorId: f.automatico ? null : f.vendedorId || null,
          inicio: f.inicio || null,
          fim: f.fim || null,
          ativo: f.ativo,
        }),
      "Cupom salvo",
      () => setF(null),
    );
  };

  return (
    <>
      <div className="mb-3 flex justify-end">
        <Botao
          tom="ink"
          onClick={() => {
            setErro("");
            setF(novo());
          }}
        >
          <Icon name="plus" className="size-4" /> Novo cupom
        </Botao>
      </div>
      <Card className="overflow-hidden p-0">
        {cupons.length === 0 ? (
          <Vazio icone="tag" titulo="Nenhum cupom ainda" texto="Crie o primeiro em “Novo cupom”." />
        ) : (
          <div className="overflow-x-auto">
            <table className="tabela min-w-[980px]">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Desconto</th>
                  <th>Regra</th>
                  <th className="text-right">Mínimo</th>
                  <th>Usos</th>
                  <th>Validade</th>
                  <th>Ativo</th>
                </tr>
              </thead>
              <tbody>
                {cupons.map((x) => (
                  <tr
                    key={x.id}
                    onClick={() => {
                      setErro("");
                      setF(doCupom(x));
                    }}
                    className="cursor-pointer"
                  >
                    <td>
                      <span className="rounded-lg bg-ink px-2 py-1 font-mono text-xs font-bold text-white">{x.codigo}</span>
                      {x.descricao && <span className="mt-1 block text-xs text-muted">{x.descricao}</span>}
                    </td>
                    <td className="font-bold">{valorTxt(x)}</td>
                    <td className="max-w-[280px] text-sm">{regraTxt(x)}</td>
                    <td className="text-right tabular">{x.minimoCentavos ? reais(x.minimoCentavos) : "—"}</td>
                    <td className="w-40">
                      <span className="text-sm tabular">
                        {x.usos}
                        {x.limiteUsos ? ` / ${x.limiteUsos}` : ""}
                      </span>
                      {x.limiteUsos && (
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/5">
                          <div className="h-full rounded-full bg-ink" style={{ width: `${Math.min(100, (x.usos / x.limiteUsos) * 100)}%` }} />
                        </div>
                      )}
                    </td>
                    <td className="text-sm tabular">{x.inicio || x.fim ? [dataBR(x.inicio) ?? "…", dataBR(x.fim) ?? "…"].join(" a ") : "Sem prazo"}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <Interruptor ligado={x.ativo} rotulo={`Ativar ${x.codigo}`} onChange={(v) => rodar(() => acoes.mudarAtivoCupom(x.id, v), `${x.codigo} ${v ? "ativado" : "pausado"}`)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {f && (
        <Gaveta
          titulo={f.id ? `Cupom ${f.codigo}` : "Novo cupom"}
          sub="O desconto vale só para os produtos escolhidos; o pedido mínimo conta o carrinho todo."
          fechar={() => setF(null)}
          rodape={
            <>
              {f.id ? (
                <Botao tom="ghost" disabled={pendente} onClick={() => rodar(() => acoes.excluirCupom(f.id!), "Cupom excluído", () => setF(null))}>
                  Excluir
                </Botao>
              ) : (
                <Botao tom="ghost" onClick={() => setF(null)}>
                  Cancelar
                </Botao>
              )}
              <Botao tom="ink" disabled={pendente} onClick={salvar}>
                Salvar cupom
              </Botao>
            </>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <CampoPainel label="Código" value={f.codigo} onChange={(e) => setF({ ...f, codigo: e.target.value.toUpperCase().replace(/\s/g, "") })} placeholder="EX.: NATAL10" maxLength={30} />
            <CampoPainel label="Descrição interna" value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} maxLength={120} />
            <SelectPainel label="Tipo" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as TipoCupom })} opcoes={(Object.keys(ROTULO_TIPO) as TipoCupom[]).map((t) => ({ valor: t, rotulo: ROTULO_TIPO[t] }))} />
            {f.tipo === "frete_gratis" ? (
              <p className="self-end pb-2 text-xs text-muted">Zera a forma de entrega paga mais barata.</p>
            ) : (
              <CampoPainel label={f.tipo === "percentual" ? "Desconto (%)" : "Desconto (R$)"} inputMode="decimal" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} placeholder={f.tipo === "percentual" ? "10" : "50,00"} />
            )}
            <SelectPainel label="Vale para" value={f.abrangencia} onChange={(e) => setF({ ...f, abrangencia: e.target.value as Abrangencia, alvos: [] })} opcoes={(Object.keys(ROTULO_ABRANGENCIA) as Abrangencia[]).map((a) => ({ valor: a, rotulo: ROTULO_ABRANGENCIA[a] }))} />
            <CampoPainel label="Pedido mínimo (R$)" inputMode="decimal" value={f.minimo} onChange={(e) => setF({ ...f, minimo: e.target.value })} placeholder="Sem mínimo" />
            {f.abrangencia !== "todos" && (
              <div className="sm:col-span-2">
                <EscolherAlvos tipo={f.abrangencia} opcoes={f.abrangencia === "categoria" ? alvos.categorias : f.abrangencia === "marca" ? alvos.marcas : null} escolhidos={f.alvos} mudar={(a) => setF({ ...f, alvos: a })} />
              </div>
            )}
            <CampoPainel label="Limite total de usos" inputMode="numeric" value={f.limiteUsos} onChange={(e) => setF({ ...f, limiteUsos: e.target.value })} placeholder="Sem limite" />
            <CampoPainel label="Usos por CPF/CNPJ" inputMode="numeric" value={f.usosPorDocumento} onChange={(e) => setF({ ...f, usosPorDocumento: e.target.value })} placeholder="Sem limite" />
            <CampoPainel label="Início" type="date" value={f.inicio} onChange={(e) => setF({ ...f, inicio: e.target.value })} dica="Vazio: já vale" />
            <CampoPainel label="Fim" type="date" value={f.fim} onChange={(e) => setF({ ...f, fim: e.target.value })} dica="Vale até 23:59 deste dia" />
          </div>
          <div className="mt-5 space-y-3 rounded-2xl bg-white p-4 text-sm ring-1 ring-black/5">
            {(
              [
                ["ativo", "Ativo"],
                ["primeiraCompra", "Só na primeira compra (conferido pelo CPF/CNPJ)"],
                ["acumulaPix", "Soma com o desconto do Pix (senão, vale o maior)"],
                ["automatico", "Automático: aplica sozinho no carrinho, sem digitar"],
              ] as const
            ).map(([k, t]) => (
              <label key={k} className="flex items-center justify-between gap-3">
                {t}
                <Interruptor ligado={f[k]} rotulo={t} onChange={(v) => setF({ ...f, [k]: v })} />
              </label>
            ))}
          </div>
          {f.automatico ? (
            <p className="mt-3 text-xs text-muted">Entre os automáticos que valem para o carrinho, a loja aplica o que dá mais desconto. Se o cliente digitar outro cupom, vale o digitado.</p>
          ) : (
            <div className="mt-4">
              <SelectPainel label="Cupom do vendedor" value={f.vendedorId} onChange={(e) => setF({ ...f, vendedorId: e.target.value })} opcoes={[{ valor: "", rotulo: "Nenhum (cupom da loja)" }, ...alvos.vendedores.map((v) => ({ valor: v.id, rotulo: v.nome }))]} />
              <p className="mt-1 text-xs text-muted">A venda feita no site com este cupom fica atribuída ao vendedor.</p>
            </div>
          )}
          {erro && (
            <p role="alert" className="mt-3 text-sm font-semibold text-danger">
              {erro}
            </p>
          )}
        </Gaveta>
      )}
      {aviso}
    </>
  );
}

function EscolherAlvos({ tipo, opcoes, escolhidos, mudar }: { tipo: Abrangencia; opcoes: Alvo[] | null; escolhidos: Alvo[]; mudar: (a: Alvo[]) => void }) {
  const [q, setQ] = useState("");
  const [achados, setAchados] = useState<Alvo[]>([]);
  const ids = new Set(escolhidos.map((a) => a.id));
  const lista = opcoes ? opcoes.filter((o) => !q || o.nome.toLowerCase().includes(q.toLowerCase())).slice(0, 30) : achados;
  const buscar = async (t: string) => {
    setQ(t);
    if (!opcoes) setAchados(t.trim().length >= 2 ? (await acoes.procurarProdutosCupom(t)).map((p) => ({ id: p.id, nome: `${p.nome} (${p.codigo})` })) : []);
  };
  return (
    <div className="rounded-2xl bg-white p-3 ring-1 ring-black/5">
      <div className="mb-2 flex flex-wrap gap-1.5">
        {escolhidos.length === 0 && <span className="text-xs text-muted">Nenhum escolhido.</span>}
        {escolhidos.map((a) => (
          <button key={a.id} type="button" onClick={() => mudar(escolhidos.filter((x) => x.id !== a.id))} className="inline-flex items-center gap-1 rounded-full bg-ink px-2.5 py-1 text-xs font-semibold text-white" aria-label={`Tirar ${a.nome}`}>
            {a.nome} <Icon name="close" className="size-3" />
          </button>
        ))}
      </div>
      <input value={q} onChange={(e) => void buscar(e.target.value)} placeholder={tipo === "produtos" ? "Buscar produto por nome ou código" : `Filtrar ${ROTULO_ABRANGENCIA[tipo].toLowerCase()}`} aria-label="Buscar" className="h-9 w-full rounded-xl bg-snow px-3 text-sm campo" />
      <ul className="mt-2 max-h-48 overflow-y-auto text-sm">
        {lista.map((o) => (
          <li key={o.id}>
            <label className={cn("flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-snow", ids.has(o.id) && "font-semibold")}>
              <input type="checkbox" checked={ids.has(o.id)} onChange={(e) => mudar(e.target.checked ? [...escolhidos, o] : escolhidos.filter((x) => x.id !== o.id))} className="size-4 accent-[var(--color-ink)]" />
              {o.nome}
            </label>
          </li>
        ))}
        {!lista.length && <li className="px-2 py-1.5 text-xs text-muted">{tipo === "produtos" ? "Digite ao menos 2 letras." : "Nada encontrado."}</li>}
      </ul>
      {tipo === "categoria" && <p className="mt-1 text-xs text-muted">Vale também para as subcategorias.</p>}
      <Chip tom="neutro">{escolhidos.length} escolhido(s)</Chip>
    </div>
  );
}
