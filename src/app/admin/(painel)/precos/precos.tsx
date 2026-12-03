"use client";

import { useMemo, useState } from "react";
import { parcelasPermitidas, precoAVista, valorParcela } from "@/modules/precos/parcelamento";
import { categorias, marcas, produtos } from "@/mock/catalogo";
import { regrasParcelamento } from "@/mock/painel";
import { cn, reais } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { Abas, Interruptor, useAviso } from "@/ui/painel/controles";
import { Botao, CampoPainel, Card, Chip, SelectPainel, plural } from "@/ui/painel/ui";

/* Limite da Rede: enquanto o PV da ShopBike não confirmar 13x a 21x, vale 12x na prática.
   Quando a Rede liberar, basta virar este valor (e o interruptor "Liberar 13x a 21x"). */
const REDE_LIBERADA_ACIMA_DE_12X = false;
const LIMITE_REDE_HOJE = 12;
/** Máximo de parcelas que vale hoje para uma regra. */
const parcelasVigentes = (max: number) => (REDE_LIBERADA_ACIMA_DE_12X ? max : Math.min(max, LIMITE_REDE_HOJE));

const abas = ["Promoção em massa", "Regras de parcelamento", "Desconto à vista", "Listas de preço"] as const;

export function Precos() {
  const [aba, setAba] = useState<(typeof abas)[number]>("Promoção em massa");
  return (
    <>
      <div className="mb-4">
        <Abas abas={abas} ativa={aba} onChange={setAba} />
      </div>
      {aba === "Promoção em massa" && <Massa />}
      {aba === "Regras de parcelamento" && <Parcelamento />}
      {aba === "Desconto à vista" && <AVista />}
      {aba === "Listas de preço" && <Listas />}
    </>
  );
}

function Massa() {
  const [filtro, setFiltro] = useState({ tipo: "Produtos", valor: "" });
  /** Modo "Produtos": lista montada um a um. Nos outros modos: os que a pessoa desmarcou na prévia. */
  const [escolhidos, setEscolhidos] = useState<string[]>([]);
  const [fora, setFora] = useState<string[]>([]);
  const [busca, setBusca] = useState("");
  const [modo, setModo] = useState<"%" | "R$">("%");
  const [qtd, setQtd] = useState(10);
  const [incluirSeminovas, setIncluirSeminovas] = useState(false);
  const [etiqueta, setEtiqueta] = useState(true);
  const [inicio, setInicio] = useState("2026-11-27");
  const [fim, setFim] = useState("2026-11-30");
  const [confirmar, setConfirmar] = useState(false);
  const { avisar, aviso } = useAviso();
  const porProduto = filtro.tipo === "Produtos";
  const doFiltro = (p: (typeof produtos)[number]) =>
    porProduto ? escolhidos.includes(p.id) : filtro.tipo === "Marca" ? p.marca === filtro.valor : filtro.tipo === "Categoria" ? categorias.find((c) => c.slug === p.categoria)?.nome === filtro.valor : p.selos.includes(filtro.valor);
  const afetados = useMemo(() => produtos.filter((p) => (porProduto || incluirSeminovas || !p.seminova) && doFiltro(p)), [filtro, incluirSeminovas, escolhidos]); // eslint-disable-line react-hooks/exhaustive-deps
  const seminovasFora = incluirSeminovas || porProduto ? 0 : produtos.filter((p) => p.seminova && doFiltro(p)).length;
  const sugestoes = busca.trim().length < 2 ? [] : produtos.filter((p) => !escolhidos.includes(p.id) && `${p.nome} ${p.marca} ${p.variacoes.map((v) => v.sku).join(" ")}`.toLowerCase().includes(busca.trim().toLowerCase())).slice(0, 6);
  // A promoção nova parte do preço base da Bruning (preço "de"), não do preço já promocional
  const base = (p: (typeof produtos)[number]) => p.precoDe ?? p.preco;
  const novo = (preco: number) => Math.max(0, modo === "%" ? Math.round(preco * (1 - qtd / 100)) : preco - qtd * 100);
  const margemDe = (p: (typeof produtos)[number]) => Math.round((1 - (base(p) * 0.68) / Math.max(1, novo(base(p)))) * 100);
  /** O "novo" sai do preço base; se não ficar abaixo do preço de hoje, a promoção aumentaria o preço. */
  const piora = (p: (typeof produtos)[number]) => novo(base(p)) >= p.preco;
  const aplicados = afetados.filter((p) => !piora(p) && !fora.includes(p.id));
  const pioram = afetados.filter(piora).length;
  const selecionaveis = afetados.filter((p) => !piora(p));
  const pedemConfirmacao = aplicados.filter((p) => margemDe(p) < 15).length;
  const dataBR = (d: string) => d.split("-").reverse().slice(0, 2).join("/");
  const resumo = `−${modo === "%" ? `${qtd}%` : reais(qtd * 100)} · ${porProduto ? plural(aplicados.length, "produto escolhido", "produtos escolhidos") : `${filtro.tipo.toLowerCase()} ${filtro.valor}`} · ${dataBR(inicio)} a ${dataBR(fim)}${etiqueta ? " · etiqueta Promoção" : ""}`;
  const opcoes = filtro.tipo === "Marca" ? marcas : filtro.tipo === "Categoria" ? categorias.map((c) => c.nome) : ["Promoção", "Lançamento", "Seminova", "Exclusivo"];

  return (
    <div className="grid gap-4 xl:grid-cols-[380px_1fr]">
      <Card titulo="Regra">
        <div className="mb-4 flex items-start gap-2 rounded-2xl bg-info-50 p-3 text-sm text-info">
          <Icon name="sync" className="mt-0.5 size-4 shrink-0" />
          <span>O preço base vem da Bruning. Aqui você cria o <strong>preço promocional</strong> (de/por) com início e fim.</span>
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <SelectPainel
              label="Aplicar por"
              opcoes={["Produtos", "Marca", "Categoria", "Etiqueta"]}
              value={filtro.tipo}
              onChange={(e) => {
                setFora([]);
                setFiltro({ tipo: e.target.value, valor: e.target.value === "Marca" ? "Oggi" : e.target.value === "Categoria" ? "Mountain bike" : e.target.value === "Etiqueta" ? "Promoção" : "" });
              }}
            />
            {porProduto ? (
              <div className="flex items-end text-xs text-muted">Busque e escolha um a um</div>
            ) : (
              <SelectPainel
                label="Qual"
                opcoes={opcoes}
                value={filtro.valor}
                onChange={(e) => {
                  setFora([]);
                  setFiltro({ ...filtro, valor: e.target.value });
                }}
              />
            )}
          </div>
          {porProduto && (
            <div className="relative">
              <label className="campo flex h-11 items-center gap-2 rounded-xl px-3">
                <Icon name="search" className="size-4 text-faint" />
                <input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && sugestoes[0]) {
                      e.preventDefault();
                      setEscolhidos((x) => [...x, sugestoes[0].id]);
                      setBusca("");
                    } else if (e.key === "Escape") setBusca("");
                  }}
                  placeholder="Nome, marca ou SKU"
                  aria-label="Buscar produto para a promoção"
                  className="flex-1 bg-transparent text-sm font-medium"
                />
              </label>
              {sugestoes.length > 0 && (
                <ul className="absolute inset-x-0 top-[calc(100%+6px)] z-10 rounded-[var(--radius-tile)] bg-paper p-1.5 shadow-[var(--shadow-pop)] ring-1 ring-line">
                  {sugestoes.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setEscolhidos((x) => [...x, p.id]);
                          setBusca("");
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-snow"
                      >
                        <span className="min-w-0 flex-1 truncate font-medium">{p.nome}</span>
                        <span className="text-xs text-muted tabular">{reais(p.preco)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-1 text-xs text-muted">{escolhidos.length ? `${plural(escolhidos.length, "produto escolhido", "produtos escolhidos")}: veja e remova na prévia ao lado.` : "Nenhum produto escolhido ainda."}</p>
            </div>
          )}
          <div>
            <span className="mb-1.5 block text-sm font-medium text-ink-2">Desconto</span>
            <div className="flex gap-2">
              <div className="flex rounded-xl bg-fundo-painel p-1" role="group" aria-label="Tipo de desconto">
                {(["%", "R$"] as const).map((m) => (
                  <button key={m} aria-pressed={modo === m} onClick={() => setModo(m)} className={cn("rounded-lg px-3 py-1.5 text-sm font-semibold", modo === m ? "bg-white text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)]" : "text-muted hover:text-ink")}>
                    {m}
                  </button>
                ))}
              </div>
              <input type="number" value={qtd} onChange={(e) => setQtd(Number(e.target.value))} className="campo h-11 w-full rounded-xl px-3 text-sm font-semibold tabular" aria-label="Valor do desconto" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <CampoPainel label="Início" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
            <CampoPainel label="Fim" type="date" value={fim} onChange={(e) => setFim(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={etiqueta} onChange={(e) => setEtiqueta(e.target.checked)} className="size-4" /> Aplicar etiqueta “Promoção”
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" /> Frete grátis nesses produtos
          </label>
          {!porProduto && <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={incluirSeminovas} onChange={(e) => setIncluirSeminovas(e.target.checked)} className="size-4" /> Incluir seminovas
            {seminovasFora > 0 && <span className="text-xs text-muted">({plural(seminovasFora, "seminova fica", "seminovas ficam")} de fora)</span>}
          </label>}
        </div>
        {/* resumo do que vai acontecer, antes do botão */}
        <p className="mt-5 rounded-[var(--radius-tile)] bg-snow px-3 py-2 text-sm text-ink-2">{resumo}</p>
        <Botao className="mt-2 w-full" disabled={aplicados.length === 0} onClick={() => setConfirmar(true)}>
          {aplicados.length ? `Aplicar em ${plural(aplicados.length, "produto", "produtos")}` : porProduto ? "Escolha os produtos" : "Nenhum produto selecionado"}
        </Botao>
        {confirmar && (
          <div className="fixed inset-0 z-[60] grid place-items-center p-4" role="alertdialog" aria-modal aria-labelledby="titulo-promo">
            <button className="absolute inset-0 bg-ink/30 backdrop-blur-[2px]" aria-label="Fechar" onClick={() => setConfirmar(false)} />
            <div className="rise relative w-full max-w-md rounded-[var(--radius-card)] bg-paper p-5 shadow-[var(--shadow-pop)]">
              <h2 id="titulo-promo" className="text-lg font-bold">
                Aplicar promoção em {plural(aplicados.length, "produto", "produtos")}?
              </h2>
              <p className="mt-2 rounded-[var(--radius-tile)] bg-snow px-3 py-2 text-sm">{resumo}</p>
              <p className="mt-2 text-sm text-muted">Promoções que já existem nesses produtos são substituídas por esta. Fica registrado na auditoria.</p>
              {pedemConfirmacao > 0 && (
                <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-danger">
                  <Icon name="alert" className="size-4" /> {plural(pedemConfirmacao, "produto fica", "produtos ficam")} com margem abaixo de 15% e pede confirmação do administrador.
                </p>
              )}
              <div className="mt-5 flex justify-end gap-2">
                <Botao tom="ghost" onClick={() => setConfirmar(false)}>
                  Voltar
                </Botao>
                <Botao
                  onClick={() => {
                    setConfirmar(false);
                    avisar(`Promoção agendada em ${plural(aplicados.length, "produto", "produtos")} · registrada na auditoria`);
                  }}
                >
                  Aplicar promoção
                </Botao>
              </div>
            </div>
          </div>
        )}
      </Card>
      <Card titulo={`Prévia · ${plural(aplicados.length, "produto selecionado", "produtos selecionados")}`} className="overflow-hidden p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
        <div className="overflow-x-auto">
          {pioram > 0 && (
            <p className="mx-5 mb-2 flex items-start gap-1.5 rounded-[var(--radius-tile)] bg-warn-50 px-3 py-2 text-xs font-semibold text-warn">
              <Icon name="info" className="mt-px size-3.5 shrink-0" />
              {plural(pioram, "produto já tem", "produtos já têm")} preço menor que o desta promoção e {pioram === 1 ? "fica" : "ficam"} de fora: aplicar subiria o preço.
            </p>
          )}
          <table className="tabela min-w-[600px]">
            <thead>
              <tr>
                <th className="w-10">
                  {porProduto ? null : (
                    <input
                      type="checkbox"
                      aria-label="Selecionar todos"
                      disabled={selecionaveis.length === 0}
                      checked={selecionaveis.length > 0 && selecionaveis.every((p) => !fora.includes(p.id))}
                      onChange={(e) => setFora(e.target.checked ? [] : selecionaveis.map((p) => p.id))}
                      className="size-4 accent-[var(--color-ink)]"
                    />
                  )}
                </th>
                <th>Produto</th>
                <th className="text-right">Preço atual</th>
                <th className="text-right">Novo preço</th>
                <th className="text-right">Margem*</th>
              </tr>
            </thead>
            <tbody>
              {afetados.map((p) => {
                const n = novo(base(p));
                const margem = margemDe(p);
                const sobe = piora(p);
                const marcado = !sobe && !fora.includes(p.id);
                return (
                  <tr key={p.id} className={cn(!marcado && "opacity-60")}>
                    <td>
                      {porProduto ? (
                        <button onClick={() => setEscolhidos((x) => x.filter((id) => id !== p.id))} className="grid size-7 place-items-center rounded-full hover:bg-snow" aria-label={`Remover ${p.nome}`} title="Remover">
                          <Icon name="close" className="size-3.5" />
                        </button>
                      ) : (
                        <input
                          type="checkbox"
                          aria-label={`Incluir ${p.nome}`}
                          checked={marcado}
                          disabled={sobe}
                          onChange={(e) => setFora((f) => (e.target.checked ? f.filter((id) => id !== p.id) : [...f, p.id]))}
                          className="size-4 accent-[var(--color-ink)]"
                        />
                      )}
                    </td>
                    <td>
                      <span className="block font-medium">{p.nome}</span>
                      {sobe ? (
                        <span className="text-xs font-semibold text-warn">Fica de fora: hoje já custa menos que o novo preço</span>
                      ) : (
                        p.precoDe && <span className="text-xs text-muted">Já em promoção · base {reais(p.precoDe)}</span>
                      )}
                    </td>
                    <td className="text-right text-muted tabular">{reais(p.preco)}</td>
                    <td className={cn("text-right tabular", sobe ? "text-faint line-through" : "font-bold")}>{reais(n)}</td>
                    <td className="text-right">
                      {/* cor pela regra escrita: só abaixo de 15% é problema */}
                      {margem < 15 ? (
                        <span className="inline-flex flex-col items-end">
                          <Chip tom="red">{margem}%</Chip>
                          <span className="mt-0.5 text-xs text-danger">pede confirmação</span>
                        </span>
                      ) : margem < 20 ? (
                        <Chip tom="warn">{margem}%</Chip>
                      ) : (
                        <span className="font-semibold tabular">{margem}%</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {afetados.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-muted">
                    {porProduto ? "Busque e escolha os produtos ao lado." : "Nenhum produto com esse filtro."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line px-5 py-3 text-xs text-muted">*Margem estimada com o custo vindo da Bruning. Abaixo de 15% pede confirmação do administrador; entre 15% e 19%, atenção.</p>
      </Card>
      {aviso}
    </div>
  );
}

function Parcelamento() {
  const { avisar, aviso } = useAviso();
  const [valor, setValor] = useState(449_900);
  const [regra, setRegra] = useState(regrasParcelamento[0].alvo);
  const regraSim = regrasParcelamento.find((x) => x.alvo === regra)!;
  const nSim = parcelasPermitidas(valor, parcelasVigentes(regraSim.max));
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
      <Card titulo="Regras" ferramentas={<Botao tom="ink"><Icon name="plus" className="size-4" /> Nova regra</Botao>} className="overflow-hidden">
        <p className="-mt-2 mb-3 text-sm text-muted">Vale sempre a regra mais específica: produto → marca → categoria → loja.</p>
        <div className="-mx-5 overflow-x-auto">
          <table className="tabela min-w-[600px]">
            <thead>
              <tr>
                <th>Aplica a</th>
                <th>Tipo</th>
                <th className="text-right">Máximo de parcelas</th>
                <th className="text-right">Parcela mínima</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {regrasParcelamento.map((r) => (
                <tr key={r.alvo}>
                  <td className="font-semibold">{r.alvo}</td>
                  <td>
                    <Chip>{r.tipo}</Chip>
                  </td>
                  <td className="text-right">
                    <span className="font-bold tabular">{r.max}x</span>
                    {/* conflito com a Rede: diz o que vale de fato */}
                    {parcelasVigentes(r.max) < r.max && (
                      <span className="mt-0.5 block">
                        <Chip tom="warn">Limitado a {parcelasVigentes(r.max)}x até a Rede liberar</Chip>
                      </span>
                    )}
                  </td>
                  <td className="text-right tabular">{reais(r.minimo)}</td>
                  <td className="text-right">
                    <button className="inline-flex h-8 items-center rounded-full px-2.5 text-sm font-semibold hover:bg-snow">Editar</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="space-y-4">
        <Card titulo="Simulador">
          <CampoPainel label="Valor do pedido" inputMode="numeric" value={reais(valor)} onChange={(e) => setValor(Number(e.target.value.replace(/[^0-9]/g, "").slice(0, 9) || "0"))} />
          <SelectPainel label="Regra" opcoes={regrasParcelamento.map((x) => x.alvo)} value={regra} onChange={(e) => setRegra(e.target.value)} className="mt-3" />
          <div className="mt-4 rounded-[var(--radius-tile)] bg-white p-4 text-sm ring-1 ring-line">
            <p className="text-muted">O cliente vê hoje</p>
            <p className="text-lg font-bold">{nSim > 1 ? `até ${nSim}x de ${reais(valorParcela(valor, nSim))}` : `${reais(valor)} à vista`}</p>
            <p className="font-semibold text-ok">{reais(precoAVista(valor))} no Pix</p>
            {parcelasVigentes(regraSim.max) < regraSim.max && <p className="mt-1 text-xs text-warn">Vai até {regraSim.max}x quando a Rede liberar acima de 12x.</p>}
          </div>
        </Card>
        <Card titulo="Limite da Rede">
          <p className="text-sm text-muted">Acima de 12x só depois de a Rede confirmar no PV da ShopBike.</p>
          <div className="mt-3 flex items-center justify-between text-sm">
            <span>Liberar 13x a 21x</span>
            <Interruptor ligado={false} onChange={() => avisar("Bloqueado até a confirmação da Rede")} rotulo="Liberar 13x a 21x" />
          </div>
          <Chip tom="warn">Aguardando teste com transação real</Chip>
        </Card>
      </div>
      {aviso}
    </div>
  );
}

function AVista() {
  const formas = [
    ["Pix", 10, true],
    ["Cartão 1x", 10, true],
    ["Cartão parcelado", 0, false],
    ["Pagamento na retirada", 5, true],
    ["Depósito", 0, false],
  ] as const;
  return (
    <Card titulo="Desconto por forma de pagamento" className="max-w-3xl">
      {/* rótulo, campo e situação próximos */}
      <ul className="divide-y divide-line">
        {formas.map(([f, pct, on]) => (
          <li key={f} className="grid grid-cols-[200px_auto_1fr] items-center gap-4 py-3">
            <span className="font-medium">{f}</span>
            <span className="flex items-center gap-1">
              <input defaultValue={pct} inputMode="numeric" className="campo h-11 w-16 rounded-xl text-center font-semibold tabular" aria-label={`Desconto ${f}`} />%
            </span>
            <span>
              <Chip tom={on ? "ok" : "apagado"}>{on ? "Ativo" : "Sem desconto"}</Chip>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">O desconto aparece na vitrine (“R$ X no Pix”), no produto e no checkout. Não soma com cupom de mais de 10% (configurável).</p>
    </Card>
  );
}

function Listas() {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {[
        ["Varejo", "Padrão do site", "Todos os clientes, menos lojistas", "28.401"],
        ["Lojista (B2B)", "Bruning − 18%", "Grupo Lojista, pedido mínimo R$ 2.000", "11"],
        ["Equipes de pedal", "Varejo − 5% em peças", "Grupo Equipe de pedal", "64"],
      ].map(([n, base, quem, cli]) => (
        <Card key={n} titulo={n}>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted">Base</dt>
              <dd className="font-medium">{base}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Para</dt>
              <dd className="text-right font-medium">{quem}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">Clientes</dt>
              <dd className="font-medium tabular">{cli}</dd>
            </div>
          </dl>
          <div className="mt-4 flex gap-2">
            <Botao tom="ghost">Editar</Botao>
            <Botao tom="ghost">
              <Icon name="copy" className="size-4" /> Copiar lista
            </Botao>
          </div>
        </Card>
      ))}
    </div>
  );
}
