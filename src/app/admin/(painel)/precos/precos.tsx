"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { cn, reais } from "@/lib/format";
import { centavosDeTexto, textoDeCentavos } from "@/modules/catalogo/regras";
import * as acoes from "@/modules/precos/acoes";
import { LIMITE_SEM_CONFIRMACAO_REDE, limiteDaLoja, parcelamentoDe, precoAVista, type ConfigPrecos } from "@/modules/precos/parcelamento";
import { ROTULO_SITUACAO, type StatusPromocao } from "@/modules/precos/promocao";
import type { ItemPrevia } from "@/modules/precos/repositorio";
import { Icon } from "@/ui/icons";
import { Abas, Interruptor, useAviso } from "@/ui/painel/controles";
import { Botao, CampoPainel, Card, Chip, SelectPainel, plural, type Tom } from "@/ui/painel/ui";

export type AbaPrecos = "Promoções" | "Alterar em massa" | "Parcelamento" | "Desconto à vista" | "Listas de preço";
const ABAS: readonly AbaPrecos[] = ["Promoções", "Alterar em massa", "Parcelamento", "Desconto à vista", "Listas de preço"];
const PARAM: Record<AbaPrecos, string> = { Promoções: "promocoes", "Alterar em massa": "massa", Parcelamento: "parcelamento", "Desconto à vista": "avista", "Listas de preço": "listas" };

type Regra = { id: string; tipo: "categoria" | "marca"; alvoId: string; alvo: string; maxParcelas: number; parcelaMinimaCentavos: number | null; ativo: boolean };
type Promocao = {
  id: string;
  nome: string;
  tipo: string;
  valor: number;
  inicio: string;
  fim: string;
  filtro: string;
  canceladaEm: string | null;
  criadoPorNome: string | null;
  produtos: number;
  status: StatusPromocao;
};
type Opcao = { id: string; nome: string };

type Props = {
  abaInicial: AbaPrecos;
  config: ConfigPrecos;
  redeAcimaDe12x: boolean;
  regras: Regra[];
  promocoes: Promocao[];
  categorias: Opcao[];
  marcas: Opcao[];
  tags: string[];
};

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "2-digit" });
/** fim guardado como 00:00 do dia seguinte: mostra o último dia */
const ultimoDia = (iso: string) => data(new Date(new Date(iso).getTime() - 1).toISOString());
const hojeISO = (somaDias = 0) => new Date(Date.now() + somaDias * 864e5).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const inteiro = (t: string) => (/^\d+$/.test(t.trim()) ? Number(t.trim()) : NaN);

export function Precos(p: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [aba, setAba] = useState<AbaPrecos>(p.abaInicial);
  // o aviso fica aqui em cima: sobrevive à troca de aba depois de criar a promoção
  const { avisar, aviso } = useAviso();
  const trocar = (a: AbaPrecos) => {
    setAba(a);
    router.replace(`${pathname}?aba=${PARAM[a]}`, { scroll: false });
  };
  return (
    <>
      <div className="mb-4">
        <Abas abas={ABAS} ativa={aba} onChange={trocar} />
      </div>
      {aba === "Promoções" && <Promocoes promocoes={p.promocoes} onNova={() => trocar("Alterar em massa")} avisar={avisar} />}
      {aba === "Alterar em massa" && <Massa categorias={p.categorias} marcas={p.marcas} tags={p.tags} aoAplicar={() => trocar("Promoções")} avisar={avisar} />}
      {aba === "Parcelamento" && <Parcelamento config={p.config} rede={p.redeAcimaDe12x} regras={p.regras} categorias={p.categorias} marcas={p.marcas} avisar={avisar} />}
      {aba === "Desconto à vista" && <AVista config={p.config} avisar={avisar} />}
      {aba === "Listas de preço" && <Listas />}
      {aviso}
    </>
  );
}

/* ---------------------------------------------------------------- promoções */

const tomStatus: Record<StatusPromocao, Tom> = { ativa: "ok", agendada: "info", encerrada: "apagado", cancelada: "apagado" };
const rotuloStatus: Record<StatusPromocao, string> = { ativa: "Valendo", agendada: "Agendada", encerrada: "Encerrada", cancelada: "Cancelada" };

type Avisar = (t: string) => void;

function Promocoes({ promocoes, onNova, avisar }: { promocoes: Promocao[]; onNova: () => void; avisar: Avisar }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [cancelar, setCancelar] = useState<Promocao | null>(null);
  const confirmar = () =>
    cancelar &&
    iniciar(async () => {
      const r = await acoes.cancelarPromocao(cancelar.id);
      setCancelar(null);
      avisar(r.ok ? `${cancelar.nome} ${cancelar.status === "ativa" ? "encerrada" : "cancelada"} · registrado na auditoria` : r.erro);
      router.refresh();
    });
  return (
    <Card
      titulo="Promoções"
      ferramentas={
        <Botao onClick={onNova}>
          <Icon name="plus" className="size-4" /> Nova promoção
        </Botao>
      }
      className="overflow-hidden"
    >
      <p className="-mt-2 mb-3 text-sm text-muted">Cada promoção tem início e fim. Fora do período, o produto volta sozinho ao preço normal.</p>
      <div className="-mx-4 overflow-x-auto">
        <table className="tabela min-w-[760px]">
          <thead>
            <tr>
              <th>Promoção</th>
              <th>Desconto</th>
              <th>Período</th>
              <th className="text-right">Produtos</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {promocoes.map((x) => (
              <tr key={x.id} data-promocao={x.nome}>
                <td>
                  <span className="block font-semibold">{x.nome}</span>
                  <span className="text-xs text-muted">
                    {x.filtro}
                    {x.criadoPorNome ? ` · por ${x.criadoPorNome}` : ""}
                  </span>
                </td>
                <td className="font-semibold tabular">−{x.tipo === "percentual" ? `${x.valor}%` : reais(x.valor)}</td>
                <td className="tabular">
                  {data(x.inicio)} a {ultimoDia(x.fim)}
                </td>
                <td className="text-right tabular">{x.produtos}</td>
                <td>
                  <Chip tom={tomStatus[x.status]}>{rotuloStatus[x.status]}</Chip>
                </td>
                <td className="text-right">
                  {(x.status === "ativa" || x.status === "agendada") && (
                    <button onClick={() => setCancelar(x)} className="inline-flex h-8 items-center rounded-full px-2.5 text-sm font-semibold text-danger hover:bg-danger-50">
                      {x.status === "ativa" ? "Encerrar agora" : "Cancelar"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {promocoes.length === 0 && (
              <tr>
                <td colSpan={6} className="py-10 text-center text-muted">
                  Nenhuma promoção ainda. Crie a primeira em “Nova promoção”.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {cancelar && (
        <Dialogo titulo={`${cancelar.status === "ativa" ? "Encerrar" : "Cancelar"} ${cancelar.nome}?`} onFechar={() => setCancelar(null)}>
          <p className="mt-2 text-sm text-muted">{plural(cancelar.produtos, "produto volta", "produtos voltam")} ao preço normal na hora. Fica registrado na auditoria.</p>
          <div className="mt-5 flex justify-end gap-2">
            <Botao tom="ghost" onClick={() => setCancelar(null)}>
              Voltar
            </Botao>
            <Botao tom="perigo" onClick={confirmar} disabled={pendente}>
              {cancelar.status === "ativa" ? "Encerrar agora" : "Cancelar promoção"}
            </Botao>
          </div>
        </Dialogo>
      )}
    </Card>
  );
}

function Dialogo({ titulo, onFechar, children }: { titulo: string; onFechar: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center p-4" role="alertdialog" aria-modal aria-labelledby="titulo-dialogo">
      <button className="absolute inset-0 bg-ink/30 backdrop-blur-[2px]" aria-label="Fechar" onClick={onFechar} />
      <div className="rise relative w-full max-w-md rounded-[var(--radius-card)] bg-paper p-5 shadow-[var(--shadow-pop)]">
        <h2 id="titulo-dialogo" className="text-lg font-bold">
          {titulo}
        </h2>
        {children}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- alterar em massa */

type ModoFiltro = "produtos" | "marca" | "categoria" | "tag";
type Escolhido = { id: string; nome: string; codigo: string; precoCentavos: number; marca: string | null };

function Massa({ categorias, marcas, tags, aoAplicar, avisar }: { categorias: Opcao[]; marcas: Opcao[]; tags: string[]; aoAplicar: () => void; avisar: Avisar }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [acao, setAcao] = useState<"promocao" | "reajuste">("promocao");
  const [modo, setModo] = useState<ModoFiltro>("marca");
  const [alvo, setAlvo] = useState("");
  const [escolhidos, setEscolhidos] = useState<Escolhido[]>([]);
  const [busca, setBusca] = useState("");
  const [sugestoes, setSugestoes] = useState<Escolhido[]>([]);
  const [tipo, setTipo] = useState<"percentual" | "valor">("percentual");
  const [valorTxt, setValorTxt] = useState("10");
  const [direcao, setDirecao] = useState<"aumentar" | "reduzir">("aumentar");
  const [nome, setNome] = useState("");
  const [inicio, setInicio] = useState(hojeISO());
  const [fim, setFim] = useState(hojeISO(3));
  const [seminovas, setSeminovas] = useState(false);
  const [fora, setFora] = useState<string[]>([]);
  const [previa, setPrevia] = useState<{ itens: ItemPrevia[]; seminovasFora: number } | null>(null);
  const [erroPrevia, setErroPrevia] = useState("");
  const [carregando, setCarregando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState("");

  const valor = tipo === "percentual" ? inteiro(valorTxt) : (centavosDeTexto(valorTxt) ?? NaN);
  const filtro = useMemo(
    () =>
      modo === "produtos" ? { modo, ids: escolhidos.map((e) => e.id) } : modo === "tag" ? { modo, tag: alvo } : { modo, id: alvo },
    [modo, alvo, escolhidos],
  );
  const opcoes = modo === "marca" ? marcas.map((m) => ({ valor: m.id, rotulo: m.nome })) : modo === "categoria" ? categorias.map((c) => ({ valor: c.id, rotulo: c.nome })) : tags.map((t) => ({ valor: t, rotulo: t }));
  const filtroTexto =
    modo === "produtos"
      ? plural(escolhidos.length, "produto escolhido", "produtos escolhidos")
      : `${modo} ${opcoes.find((o) => o.valor === alvo)?.rotulo ?? ""}${seminovas ? " (com seminovas)" : ""}`;
  const pronto = Number.isFinite(valor) && valor > 0 && (modo === "produtos" ? escolhidos.length > 0 : Boolean(alvo));

  // prévia calculada no servidor (preço de hoje, promoções valendo, produtos da Bruning)
  useEffect(() => {
    if (!pronto) return;
    let vivo = true;
    const t = setTimeout(async () => {
      setCarregando(true);
      const entrada =
        acao === "promocao"
          ? { acao, filtro, incluirSeminovas: seminovas, desconto: { tipo, valor } }
          : { acao, filtro, incluirSeminovas: seminovas, reajuste: { tipo, valor, direcao } };
      const r = await acoes.previa(entrada);
      if (!vivo) return;
      setCarregando(false);
      if (r.ok) {
        setPrevia({ itens: r.itens, seminovasFora: r.seminovasFora });
        setErroPrevia("");
      } else setErroPrevia(r.erro);
    }, 350);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [pronto, acao, filtro, seminovas, tipo, valor, direcao]);

  // busca de produtos para escolher um a um
  useEffect(() => {
    if (modo !== "produtos" || busca.trim().length < 2) return;
    let vivo = true;
    const t = setTimeout(async () => {
      const r = await acoes.buscarProdutos(busca);
      if (vivo) setSugestoes(r);
    }, 250);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [busca, modo]);

  const itens = pronto ? (previa?.itens ?? []) : [];
  const entram = itens.filter((i) => i.situacao === "ok" && !fora.includes(i.id));
  const deFora = itens.filter((i) => i.situacao !== "ok").length;
  const sinal = acao === "promocao" || direcao === "reduzir" ? "−" : "+";
  const valorTexto = Number.isFinite(valor) ? (tipo === "percentual" ? `${valor}%` : reais(valor)) : "?";
  const resumo =
    acao === "promocao"
      ? `${nome || "Promoção"} · −${valorTexto} · ${filtroTexto} · ${inicio.split("-").reverse().join("/")} a ${fim.split("-").reverse().join("/")}`
      : `Reajuste permanente ${sinal}${valorTexto} · ${filtroTexto}`;
  const MOSTRAR = 300;

  const aplicar = () =>
    iniciar(async () => {
      const excluidos = fora;
      const r =
        acao === "promocao"
          ? await acoes.aplicarPromocao({ nome, filtro, filtroTexto, incluirSeminovas: seminovas, desconto: { tipo, valor }, inicio, fim, excluidos })
          : await acoes.aplicarReajuste({ filtro, filtroTexto, incluirSeminovas: seminovas, reajuste: { tipo, valor, direcao }, excluidos });
      setConfirmar(false);
      if (!r.ok) {
        setErro(r.erro);
        return;
      }
      setErro("");
      avisar(acao === "promocao" ? `Promoção criada em ${plural(r.produtos, "produto", "produtos")} · registrada na auditoria` : `Preço reajustado em ${plural(r.produtos, "produto", "produtos")} · registrado na auditoria`);
      setPrevia(null);
      setFora([]);
      router.refresh();
      if (acao === "promocao") aoAplicar();
    });

  return (
    <div className="grid gap-4 xl:grid-cols-[380px_1fr]">
      <Card titulo="O que fazer">
        <div className="mb-4 flex rounded-xl bg-fundo-painel p-1" role="group" aria-label="Tipo de alteração">
          {(
            [
              ["promocao", "Promoção com data"],
              ["reajuste", "Reajuste permanente"],
            ] as const
          ).map(([v, r]) => (
            <button key={v} aria-pressed={acao === v} onClick={() => setAcao(v)} className={cn("flex-1 rounded-lg px-3 py-1.5 text-sm font-semibold", acao === v ? "bg-white text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)]" : "text-muted hover:text-ink")}>
              {r}
            </button>
          ))}
        </div>
        <div className="mb-4 flex items-start gap-2 rounded-2xl bg-info-50 p-3 text-sm text-info">
          <Icon name="info" className="mt-0.5 size-4 shrink-0" />
          {acao === "promocao" ? (
            <span>
              Cria um <strong>preço promocional</strong> (de/por) com início e fim, a partir do preço normal. No fim, o produto volta sozinho ao preço normal.
            </span>
          ) : (
            <span>
              Muda o <strong>preço normal</strong> de vez. Produtos ligados à Bruning ficam de fora: o preço deles vem do ERP.
            </span>
          )}
        </div>
        <div className="space-y-3">
          {acao === "promocao" && <CampoPainel label="Nome da promoção" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Black Friday" maxLength={80} />}
          <div className="grid grid-cols-2 gap-2">
            <SelectPainel
              label="Aplicar por"
              opcoes={[
                { valor: "marca", rotulo: "Marca" },
                { valor: "categoria", rotulo: "Categoria" },
                { valor: "tag", rotulo: "Tag" },
                { valor: "produtos", rotulo: "Produtos" },
              ]}
              value={modo}
              onChange={(e) => {
                setModo(e.target.value as ModoFiltro);
                setAlvo("");
                setFora([]);
                setPrevia(null);
              }}
            />
            {modo === "produtos" ? (
              <div className="flex items-end pb-2 text-xs text-muted">Busque e escolha um a um</div>
            ) : (
              <SelectPainel
                label="Qual"
                opcoes={[{ valor: "", rotulo: "Escolha…" }, ...opcoes]}
                value={alvo}
                onChange={(e) => {
                  setAlvo(e.target.value);
                  setFora([]);
                }}
              />
            )}
          </div>
          {modo === "produtos" && (
            <div className="relative">
              <label className="campo flex h-11 items-center gap-2 rounded-xl px-3">
                <Icon name="search" className="size-4 text-faint" />
                <input
                  value={busca}
                  onChange={(e) => {
                    setBusca(e.target.value);
                    if (e.target.value.trim().length < 2) setSugestoes([]);
                  }}
                  onKeyDown={(e) => e.key === "Escape" && setBusca("")}
                  placeholder="Nome, código, marca ou SKU"
                  aria-label="Buscar produto"
                  className="flex-1 bg-transparent text-sm font-medium"
                />
              </label>
              {busca.trim().length >= 2 && sugestoes.filter((s) => !escolhidos.some((e) => e.id === s.id)).length > 0 && (
                <ul className="absolute inset-x-0 top-[calc(100%+6px)] z-10 rounded-[var(--radius-tile)] bg-paper p-1.5 shadow-[var(--shadow-pop)] ring-1 ring-line">
                  {sugestoes
                    .filter((s) => !escolhidos.some((e) => e.id === s.id))
                    .map((s) => (
                      <li key={s.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setEscolhidos((x) => [...x, s]);
                            setBusca("");
                            setSugestoes([]);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-snow"
                        >
                          <span className="min-w-0 flex-1 truncate font-medium">{s.nome}</span>
                          <span className="text-xs text-muted tabular">{reais(s.precoCentavos)}</span>
                        </button>
                      </li>
                    ))}
                </ul>
              )}
              {escolhidos.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {escolhidos.map((e) => (
                    <li key={e.id} className="inline-flex items-center gap-1 rounded-full bg-snow py-1 pr-1 pl-2.5 text-xs font-medium ring-1 ring-black/5">
                      {e.nome}
                      <button onClick={() => setEscolhidos((x) => x.filter((y) => y.id !== e.id))} className="grid size-5 place-items-center rounded-full hover:bg-white" aria-label={`Tirar ${e.nome}`}>
                        <Icon name="close" className="size-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div>
            <span className="mb-1.5 block text-sm font-medium text-ink-2">{acao === "promocao" ? "Desconto" : "Reajuste"}</span>
            <div className="flex gap-2">
              {acao === "reajuste" && (
                <select value={direcao} onChange={(e) => setDirecao(e.target.value as "aumentar" | "reduzir")} aria-label="Aumentar ou reduzir" className="campo h-11 rounded-xl px-2 text-sm font-semibold">
                  <option value="aumentar">Aumentar</option>
                  <option value="reduzir">Reduzir</option>
                </select>
              )}
              <div className="flex rounded-xl bg-fundo-painel p-1" role="group" aria-label="Percentual ou valor">
                {(
                  [
                    ["percentual", "%"],
                    ["valor", "R$"],
                  ] as const
                ).map(([v, r]) => (
                  <button
                    key={v}
                    aria-pressed={tipo === v}
                    onClick={() => {
                      setTipo(v);
                      setValorTxt(v === "percentual" ? "10" : "100,00");
                    }}
                    className={cn("rounded-lg px-3 py-1.5 text-sm font-semibold", tipo === v ? "bg-white text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)]" : "text-muted hover:text-ink")}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input value={valorTxt} onChange={(e) => setValorTxt(e.target.value)} inputMode="decimal" className="campo h-11 w-full rounded-xl px-3 text-sm font-semibold tabular" aria-label="Valor" />
            </div>
            {!Number.isFinite(valor) && <span className="mt-1 block text-xs font-medium text-danger">{tipo === "percentual" ? "Use um percentual inteiro (ex.: 15)." : "Valor inválido. Use o formato 150,00."}</span>}
          </div>
          {acao === "promocao" && (
            <div className="grid grid-cols-2 gap-2">
              <CampoPainel label="Início" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} dica="A partir de 00:00" />
              <CampoPainel label="Fim" type="date" value={fim} onChange={(e) => setFim(e.target.value)} dica="Até 23:59" />
            </div>
          )}
          {modo !== "produtos" && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={seminovas} onChange={(e) => setSeminovas(e.target.checked)} className="size-4" /> Incluir seminovas
              {!seminovas && (previa?.seminovasFora ?? 0) > 0 && <span className="text-xs text-muted">({plural(previa!.seminovasFora, "fica", "ficam")} de fora)</span>}
            </label>
          )}
        </div>
        <p className="mt-5 rounded-[var(--radius-tile)] bg-snow px-3 py-2 text-sm text-ink-2">{resumo}</p>
        {erro && (
          <p role="alert" className="mt-2 rounded-xl bg-danger-50 px-3 py-2 text-sm font-medium text-danger">
            {erro}
          </p>
        )}
        <Botao className="mt-2 w-full" disabled={!pronto || entram.length === 0 || carregando || (acao === "promocao" && nome.trim().length < 3)} onClick={() => setConfirmar(true)}>
          {!pronto ? "Escolha os produtos e o valor" : acao === "promocao" && nome.trim().length < 3 ? "Dê um nome à promoção" : entram.length ? `Aplicar em ${plural(entram.length, "produto", "produtos")}` : "Nenhum produto entra"}
        </Botao>
        {confirmar && (
          <Dialogo titulo={`${acao === "promocao" ? "Criar promoção" : "Reajustar preço"} em ${plural(entram.length, "produto", "produtos")}?`} onFechar={() => setConfirmar(false)}>
            <p className="mt-2 rounded-[var(--radius-tile)] bg-snow px-3 py-2 text-sm">{resumo}</p>
            <p className="mt-2 text-sm text-muted">
              {acao === "promocao"
                ? "Se algum desses produtos já tiver promoção no mesmo período, ela é substituída por esta. Fica registrado na auditoria e no histórico de cada produto."
                : "O preço normal muda de vez (não volta sozinho). Fica registrado na auditoria e no histórico de cada produto."}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Botao tom="ghost" onClick={() => setConfirmar(false)}>
                Voltar
              </Botao>
              <Botao onClick={aplicar} disabled={pendente}>
                {pendente ? "Aplicando…" : acao === "promocao" ? "Criar promoção" : "Reajustar"}
              </Botao>
            </div>
          </Dialogo>
        )}
      </Card>

      <Card titulo={pronto ? `Prévia · ${plural(entram.length, "produto entra", "produtos entram")}` : "Prévia"} className="overflow-hidden p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
        {erroPrevia && <p className="mx-5 mb-2 text-sm font-medium text-danger">{erroPrevia}</p>}
        {deFora > 0 && (
          <p className="mx-5 mb-2 flex items-start gap-1.5 rounded-[var(--radius-tile)] bg-warn-50 px-3 py-2 text-xs font-semibold text-warn">
            <Icon name="info" className="mt-px size-3.5 shrink-0" />
            {plural(deFora, "produto fica", "produtos ficam")} de fora (motivo em cada linha).
          </p>
        )}
        <div className={cn("overflow-x-auto", carregando && "opacity-60")}>
          <table className="tabela min-w-[640px]">
            <thead>
              <tr>
                <th className="w-10">
                  <input
                    type="checkbox"
                    aria-label="Selecionar todos"
                    disabled={!itens.some((i) => i.situacao === "ok")}
                    checked={itens.some((i) => i.situacao === "ok") && itens.filter((i) => i.situacao === "ok").every((i) => !fora.includes(i.id))}
                    onChange={(e) => setFora(e.target.checked ? [] : itens.filter((i) => i.situacao === "ok").map((i) => i.id))}
                    className="size-4 accent-[var(--color-ink)]"
                  />
                </th>
                <th>Produto</th>
                <th className="text-right">Preço hoje</th>
                <th className="text-right">Novo preço</th>
              </tr>
            </thead>
            <tbody>
              {itens.slice(0, MOSTRAR).map((i) => {
                const ok = i.situacao === "ok";
                const marcado = ok && !fora.includes(i.id);
                return (
                  <tr key={i.id} data-previa={i.codigo} className={cn(!marcado && "opacity-60")}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Incluir ${i.nome}`}
                        checked={marcado}
                        disabled={!ok}
                        onChange={(e) => setFora((f) => (e.target.checked ? f.filter((id) => id !== i.id) : [...f, i.id]))}
                        className="size-4 accent-[var(--color-ink)]"
                      />
                    </td>
                    <td>
                      <span className="block font-medium">{i.nome}</span>
                      {ok ? (
                        <span className="text-xs text-muted">
                          {i.marca ?? "sem marca"} · {i.codigo}
                          {i.promocaoAtual && ` · hoje na promoção ${i.promocaoAtual}`}
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-warn">{ROTULO_SITUACAO[i.situacao]}</span>
                      )}
                    </td>
                    <td className="text-right text-muted tabular">
                      {reais(i.precoHoje)}
                      {i.precoHoje !== i.precoBase && <span className="block text-xs line-through">{reais(i.precoBase)}</span>}
                    </td>
                    <td className={cn("text-right tabular", ok ? "font-bold" : "text-faint line-through")}>{i.novo ? reais(i.novo) : "—"}</td>
                  </tr>
                );
              })}
              {itens.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-muted">
                    {!pronto ? "Escolha os produtos e o valor ao lado." : carregando ? "Calculando…" : "Nenhum produto com esse filtro."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {itens.length > MOSTRAR && <p className="border-t border-line px-5 py-3 text-xs text-muted">Mostrando {MOSTRAR} de {itens.length}. Todos entram ao aplicar (menos os desmarcados).</p>}
        <p className="border-t border-line px-5 py-3 text-xs text-muted">A margem por produto aparece quando o custo vier da Bruning (Passo 11).</p>
      </Card>
    </div>
  );
}

/* ---------------------------------------------------------------- parcelamento */

function Parcelamento({ config, rede, regras, categorias, marcas, avisar }: { config: ConfigPrecos; rede: boolean; regras: Regra[]; categorias: Opcao[]; marcas: Opcao[]; avisar: Avisar }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [limiteTxt, setLimiteTxt] = useState(String(config.limiteParcelas));
  const [minimaTxt, setMinimaTxt] = useState(textoDeCentavos(config.parcelaMinimaCentavos));
  const [erroLoja, setErroLoja] = useState("");
  const [form, setForm] = useState<{ id?: string; tipo: "categoria" | "marca"; alvoId: string; max: string; minima: string; ativo: boolean } | null>(null);
  const [erroRegra, setErroRegra] = useState("");
  const [simValor, setSimValor] = useState("4.499,00");
  const [simRegra, setSimRegra] = useState("");

  const limiteLoja = limiteDaLoja(config, rede);
  const salvarLoja = () =>
    iniciar(async () => {
      const minima = centavosDeTexto(minimaTxt);
      if (minima === null) return setErroLoja("Parcela mínima inválida. Use o formato 50,00.");
      const r = await acoes.salvarConfig({ ...config, limiteParcelas: inteiro(limiteTxt), parcelaMinimaCentavos: minima });
      if (!r.ok) return setErroLoja(r.erro);
      setErroLoja("");
      avisar("Regra geral salva · registrada na auditoria");
      router.refresh();
    });

  const salvarRegra = () =>
    form &&
    iniciar(async () => {
      const minima = form.minima.trim() ? centavosDeTexto(form.minima) : null;
      if (form.minima.trim() && minima === null) return setErroRegra("Parcela mínima inválida. Use o formato 100,00.");
      const r = await acoes.salvarRegra({ id: form.id, tipo: form.tipo, alvoId: form.alvoId, maxParcelas: inteiro(form.max), parcelaMinimaCentavos: minima, ativo: form.ativo });
      if (!r.ok) return setErroRegra(r.erro);
      setErroRegra("");
      setForm(null);
      avisar("Regra salva · registrada na auditoria");
      router.refresh();
    });

  const excluir = (r: Regra) =>
    window.confirm(`Excluir a regra da ${r.tipo} ${r.alvo}?`) &&
    iniciar(async () => {
      await acoes.excluirRegra(r.id);
      avisar("Regra excluída");
      router.refresh();
    });

  const regraSim = regras.find((r) => r.id === simRegra);
  const sim = regraSim
    ? { maxParcelas: Math.min(regraSim.maxParcelas, limiteLoja), parcelaMinimaCentavos: regraSim.parcelaMinimaCentavos ?? config.parcelaMinimaCentavos }
    : { maxParcelas: limiteLoja, parcelaMinimaCentavos: config.parcelaMinimaCentavos };
  const valorSim = centavosDeTexto(simValor) ?? 0;
  const resSim = parcelamentoDe(valorSim, sim);

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
      <div className="space-y-4">
        <Card titulo="Regra geral da loja">
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-start">
            <CampoPainel label="Máximo de parcelas" value={limiteTxt} onChange={(e) => setLimiteTxt(e.target.value)} inputMode="numeric" dica={rede ? "De 1 a 21." : `De 1 a 21. Hoje vale até ${LIMITE_SEM_CONFIRMACAO_REDE}x (Rede).`} />
            <CampoPainel label="Parcela mínima (R$)" value={minimaTxt} onChange={(e) => setMinimaTxt(e.target.value)} inputMode="decimal" dica="Nenhuma parcela fica abaixo disso." />
            <Botao className="sm:mt-7" onClick={salvarLoja} disabled={pendente}>
              Salvar
            </Botao>
          </div>
          {erroLoja && (
            <p role="alert" className="mt-2 text-sm font-medium text-danger">
              {erroLoja}
            </p>
          )}
        </Card>

        <Card
          titulo="Regras por categoria e marca"
          ferramentas={
            <Botao tom="ink" onClick={() => setForm({ tipo: "marca", alvoId: "", max: "12", minima: "", ativo: true })}>
              <Icon name="plus" className="size-4" /> Nova regra
            </Botao>
          }
          className="overflow-hidden"
        >
          <p className="-mt-2 mb-3 text-sm text-muted">
            Vale a mais específica: limite do produto (no cadastro) → marca → categoria (e as de cima dela) → regra geral. Nenhuma passa da regra geral.
          </p>
          {form && (
            <div className="mb-4 rounded-2xl bg-snow p-3 ring-1 ring-black/5">
              <div className="grid gap-3 sm:grid-cols-2">
                <SelectPainel
                  label="Tipo"
                  opcoes={[
                    { valor: "marca", rotulo: "Marca" },
                    { valor: "categoria", rotulo: "Categoria" },
                  ]}
                  value={form.tipo}
                  onChange={(e) => setForm({ ...form, tipo: e.target.value as "marca" | "categoria", alvoId: "" })}
                  disabled={Boolean(form.id)}
                />
                <SelectPainel
                  label={form.tipo === "marca" ? "Marca" : "Categoria"}
                  opcoes={[{ valor: "", rotulo: "Escolha…" }, ...(form.tipo === "marca" ? marcas : categorias).map((o) => ({ valor: o.id, rotulo: o.nome }))]}
                  value={form.alvoId}
                  onChange={(e) => setForm({ ...form, alvoId: e.target.value })}
                  disabled={Boolean(form.id)}
                />
                <CampoPainel label="Máximo de parcelas" value={form.max} onChange={(e) => setForm({ ...form, max: e.target.value })} inputMode="numeric" />
                <CampoPainel label="Parcela mínima (R$)" value={form.minima} onChange={(e) => setForm({ ...form, minima: e.target.value })} inputMode="decimal" placeholder={`${textoDeCentavos(config.parcelaMinimaCentavos)} (geral)`} />
              </div>
              <div className="mt-3 flex items-center gap-3">
                <span className="flex items-center gap-2 text-sm">
                  Ligada <Interruptor ligado={form.ativo} onChange={(ativo) => setForm({ ...form, ativo })} rotulo="Regra ligada" />
                </span>
                {erroRegra && <span className="text-sm font-medium text-danger">{erroRegra}</span>}
                <span className="ml-auto flex gap-2">
                  <Botao tom="ghost" tamanho="card" onClick={() => setForm(null)}>
                    Cancelar
                  </Botao>
                  <Botao tamanho="card" onClick={salvarRegra} disabled={pendente}>
                    Salvar regra
                  </Botao>
                </span>
              </div>
            </div>
          )}
          <div className="-mx-4 overflow-x-auto">
            <table className="tabela min-w-[600px]">
              <thead>
                <tr>
                  <th>Aplica a</th>
                  <th>Tipo</th>
                  <th className="text-right">Máximo</th>
                  <th className="text-right">Parcela mínima</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {regras.map((r) => (
                  <tr key={r.id} data-regra={r.alvo} className={cn(!r.ativo && "opacity-60")}>
                    <td className="font-semibold">{r.alvo}</td>
                    <td>
                      <Chip>{r.tipo === "marca" ? "Marca" : "Categoria"}</Chip> {!r.ativo && <Chip tom="apagado">Desligada</Chip>}
                    </td>
                    <td className="text-right">
                      <span className="font-bold tabular">{r.maxParcelas}x</span>
                      {r.maxParcelas > limiteLoja && (
                        <span className="mt-0.5 block">
                          <Chip tom="warn">Vale {limiteLoja}x (regra geral{rede ? "" : " / Rede"})</Chip>
                        </span>
                      )}
                    </td>
                    <td className="text-right tabular">{r.parcelaMinimaCentavos === null ? <span className="text-muted">geral</span> : reais(r.parcelaMinimaCentavos)}</td>
                    <td className="text-right whitespace-nowrap">
                      <button
                        onClick={() => setForm({ id: r.id, tipo: r.tipo, alvoId: r.alvoId, max: String(r.maxParcelas), minima: r.parcelaMinimaCentavos === null ? "" : textoDeCentavos(r.parcelaMinimaCentavos), ativo: r.ativo })}
                        className="inline-flex h-8 items-center rounded-full px-2.5 text-sm font-semibold hover:bg-snow"
                      >
                        Editar
                      </button>
                      <button onClick={() => excluir(r)} className="inline-flex h-8 items-center rounded-full px-2.5 text-sm font-semibold text-danger hover:bg-danger-50">
                        Excluir
                      </button>
                    </td>
                  </tr>
                ))}
                {regras.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-muted">
                      Nenhuma regra: todos os produtos seguem a regra geral.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {/* TODO(confirmar): as regras da Climba (2 categorias, 9 marcas e 3.338 produtos) vêm na exportação (Passo 12) */}
        </Card>
      </div>

      <div className="space-y-4">
        <Card titulo="Simulador">
          <CampoPainel label="Valor (R$)" value={simValor} onChange={(e) => setSimValor(e.target.value)} inputMode="decimal" />
          <SelectPainel label="Regra" opcoes={[{ valor: "", rotulo: "Regra geral da loja" }, ...regras.map((r) => ({ valor: r.id, rotulo: `${r.tipo === "marca" ? "Marca" : "Categoria"} ${r.alvo}` }))]} value={simRegra} onChange={(e) => setSimRegra(e.target.value)} className="mt-3" />
          <div className="mt-4 rounded-[var(--radius-tile)] bg-white p-4 text-sm ring-1 ring-line" data-simulador>
            <p className="text-muted">O cliente vê</p>
            <p className="text-lg font-bold tabular">{resSim.parcelas > 1 ? `até ${resSim.parcelas}x de ${reais(resSim.valor)}` : `${reais(valorSim)} à vista`}</p>
            <p className="font-semibold text-ok tabular">{reais(precoAVista(valorSim, config.descontoPix))} no Pix</p>
          </div>
        </Card>
        <Card titulo="Limite da Rede">
          {rede ? (
            <>
              <Chip tom="ok">Liberado até 21x</Chip>
              <p className="mt-2 text-sm text-muted">A Rede confirmou 13x a 21x no PV da ShopBike.</p>
            </>
          ) : (
            <>
              <Chip tom="warn">Travado em {LIMITE_SEM_CONFIRMACAO_REDE}x</Chip>
              <p className="mt-2 text-sm text-muted">
                Acima de {LIMITE_SEM_CONFIRMACAO_REDE}x só depois de uma transação real confirmar que o PV da ShopBike aceita. Quem libera é a NX, na configuração do servidor; até lá, nenhuma regra passa de {LIMITE_SEM_CONFIRMACAO_REDE}x.
              </p>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- desconto à vista */

function AVista({ config, avisar }: { config: ConfigPrecos; avisar: Avisar }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [pix, setPix] = useState(String(config.descontoPix));
  const [cartao, setCartao] = useState(String(config.descontoCartao1x));
  const [erro, setErro] = useState("");
  const salvar = () =>
    iniciar(async () => {
      const r = await acoes.salvarConfig({ ...config, descontoPix: inteiro(pix), descontoCartao1x: inteiro(cartao) });
      if (!r.ok) return setErro(r.erro);
      setErro("");
      avisar("Desconto à vista salvo · registrado na auditoria");
      router.refresh();
    });
  const exemplo = 449_900;
  const linhas: [string, string, (v: string) => void][] = [
    ["Pix", pix, setPix],
    ["Cartão em 1x", cartao, setCartao],
  ];
  return (
    <Card titulo="Desconto por forma de pagamento" className="max-w-3xl">
      <ul className="divide-y divide-line">
        {linhas.map(([f, v, set]) => (
          <li key={f} className="grid grid-cols-[160px_auto_1fr] items-center gap-4 py-3">
            <span className="font-medium">{f}</span>
            <span className="flex items-center gap-1">
              <input value={v} onChange={(e) => set(e.target.value)} inputMode="numeric" className="campo h-11 w-16 rounded-xl text-center font-semibold tabular" aria-label={`Desconto ${f} (%)`} />%
            </span>
            <span className="text-sm text-muted tabular">{Number.isFinite(inteiro(v)) ? `${reais(exemplo)} → ${reais(precoAVista(exemplo, inteiro(v)))}` : "Use um número inteiro"}</span>
          </li>
        ))}
        <li className="grid grid-cols-[160px_auto_1fr] items-center gap-4 py-3 text-muted">
          <span className="font-medium">Cartão parcelado</span>
          <span>sem desconto</span>
        </li>
      </ul>
      {erro && (
        <p role="alert" className="mt-2 text-sm font-medium text-danger">
          {erro}
        </p>
      )}
      <div className="mt-4 flex items-center gap-3">
        <p className="text-sm text-muted">O desconto aparece na vitrine (“R$ X no Pix”), no produto e no checkout. Até 30%.</p>
        <Botao className="ml-auto" onClick={salvar} disabled={pendente}>
          Salvar
        </Botao>
      </div>
      <p className="mt-4 text-sm text-muted">Forma manual: só <strong>Pagar na retirada</strong>, com a entrega “retirada na loja”, sem desconto à vista. Boleto, depósito e financiamento não entram (decisão de 10/12/2026).</p>
    </Card>
  );
}

/* ---------------------------------------------------------------- listas de preço */

function Listas() {
  return (
    <Card titulo="Listas de preço" className="max-w-3xl">
      <p className="text-sm text-ink-2">
        Desligado: a ShopBike não vende para lojista pelo site (decisão de 10/12/2026). Todo cliente vê o preço do site.
      </p>
      <p className="mt-2 text-sm text-muted">Os grupos de cliente continuam só para organizar. Se a venda para lojista voltar, o preço por grupo entra como evolução.</p>
    </Card>
  );
}
