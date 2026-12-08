"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import * as acoes from "@/modules/links/acoes-painel";
import type { LinkLista, ProdutoParaLink } from "@/modules/links/repositorio";
import { linkWhatsapp, mensagemDoLink, parcelasDoLink, PASSO_DESCONTO_BP, ROTULO_STATUS_LINK, totaisDoLink, VALIDADE_PADRAO, VALIDADES, valoresDoLink, type EntregaLink, type StatusLink, type Validade } from "@/modules/links/regras";
import { cn, reais } from "@/lib/format";
import { Icon } from "@/ui/icons";
import { Miniatura } from "@/ui/loja/miniatura";
import { mascaraFone } from "@/ui/loja/mascaras";
import { Abas, useAviso } from "@/ui/painel/controles";
import { Botao, Card, Chip, plural, type Tom } from "@/ui/painel/ui";

type Item = { p: ProdutoParaLink; variacaoId: string; qtd: number };
/** "valor": o vendedor digita só quanto cobrar, sem produto (não baixa estoque). "produtos": itens do catálogo. */
type Modo = "valor" | "produtos";

/** "R$" enquanto digita: só números, lidos como centavos (1990 → 19,90). */
const centavosDe = (v: string) => Number(v.replace(/\D/g, "").slice(0, 9) || "0");

/* Ativo = aguardando o cliente (azul) · em andamento = alerta · pago = verde · expirado/cancelado = neutro */
const TOM: Record<StatusLink, Tom> = { ativo: "info", em_uso: "warn", pago: "ok", expirado: "apagado", cancelado: "apagado" };
const ABAS = ["Ativos", "Todos"] as const;
const PARCELAS = [1, 3, 6, 10, 12, 18, 21];

/** Iniciais da pessoa cujo nome está ao lado (cliente), não do vendedor. */
const iniciais = (nome: string) =>
  nome
    .split(" ")
    .filter(Boolean)
    .map((p) => p[0])
    .filter((_, i, a) => i === 0 || i === a.length - 1)
    .join("")
    .toUpperCase();

const pct = (bp: number) => (bp / 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const dataHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

type Props = { lista: LinkLista[]; filtro: "ativos" | "todos"; limiteDesconto: number | null; limiteParcelas: number; descontoPixLoja: number; parcelaMinima: number; base: string; vendedorNome: string };

export function Links({ lista, filtro, limiteDesconto, limiteParcelas, descontoPixLoja, parcelaMinima, base, vendedorNome }: Props) {
  const router = useRouter();
  const [modo, setModo] = useState<Modo>("valor");
  const [busca, setBusca] = useState("");
  const [achados, setAchados] = useState<{ q: string; itens: ProdutoParaLink[] }>({ q: "", itens: [] });
  const [ativoIdx, setAtivoIdx] = useState(0);
  const [itens, setItens] = useState<Item[]>([]);
  const [descontoBp, setDescontoBp] = useState(0);
  const [valorLivre, setValorLivre] = useState(0);
  const [descricao, setDescricao] = useState("");
  const [nome, setNome] = useState("");
  const [whats, setWhats] = useState("");
  const [entrega, setEntrega] = useState<EntregaLink>("retirada");
  const [frete, setFrete] = useState(0);
  const [descontoPix, setDescontoPix] = useState(false);
  const [parcelas, setParcelas] = useState(limiteParcelas);
  const [validade, setValidade] = useState<Validade>(VALIDADE_PADRAO);
  const [gerado, setGerado] = useState<{ token: string; total: number; validoAte: string; nome: string; whats: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const { avisar, aviso } = useAviso();

  // busca no catálogo real, com uma pausa curta entre as teclas
  useEffect(() => {
    const q = busca.trim();
    if (q.length < 2) return;
    let vivo = true;
    const t = setTimeout(() => void acoes.buscarProdutosLink(q).then((r) => vivo && setAchados({ q, itens: r })), 250);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [busca]);
  const sugestoes = busca.trim().length >= 2 && achados.q === busca.trim() ? achados.itens : [];

  const soValor = modo === "valor";
  const limiteBp = limiteDesconto === null ? 9_950 : limiteDesconto * 100;
  const variacaoDe = (i: Item) => i.p.variacoes.find((v) => v.variacaoId === i.variacaoId)!;
  const valores = valoresDoLink({ modo, valorCentavos: valorLivre, itens: itens.map((i) => ({ precoCentavos: variacaoDe(i).precoCentavos, qtd: i.qtd })), descontoBp: soValor ? 0 : descontoBp });
  const freteEf = entrega === "envio" ? frete : 0;
  const base0 = { subtotal: valores.subtotal, desconto: valores.desconto, frete: freteEf, descontoPix };
  const total = totaisDoLink(base0, "cartao", descontoPixLoja).total;
  const totalPix = totaisDoLink(base0, "pix", descontoPixLoja).total;
  const n = parcelasDoLink(total, parcelas, limiteParcelas, parcelaMinima);

  const falta = [soValor ? valorLivre < 100 && "o valor" : itens.length === 0 && "um produto", nome.trim().length < 2 && "o nome do cliente"].filter(Boolean) as string[];
  const faltaTxt = falta.length ? `Adicione ${falta.length > 1 ? falta.slice(0, -1).join(", ") + " e " + falta.at(-1) : falta[0]} para gerar o link.` : "";

  const adicionar = (p: ProdutoParaLink) => {
    const v = p.variacoes.find((x) => x.disponivel > 0) ?? p.variacoes[0];
    setItens((xs) => (xs.some((x) => x.variacaoId === v.variacaoId) ? xs.map((x) => (x.variacaoId === v.variacaoId ? { ...x, qtd: x.qtd + 1 } : x)) : [...xs, { p, variacaoId: v.variacaoId, qtd: 1 }]));
    setBusca("");
    setAtivoIdx(0);
  };
  const ajustarDesconto = (bp: number) => setDescontoBp(Math.min(limiteBp, Math.max(0, Math.round(bp / PASSO_DESCONTO_BP) * PASSO_DESCONTO_BP)));
  const mudarModo = (m: Modo) => {
    setModo(m);
    setDescontoPix(m === "produtos");
    setErro(null);
  };

  const gerar = async () => {
    setEnviando(true);
    setErro(null);
    try {
      const r = await acoes.gerarLink({
        modo,
        valorCentavos: soValor ? valorLivre : 0,
        descricao,
        itens: soValor ? [] : itens.map((i) => ({ variacaoId: i.variacaoId, qtd: i.qtd })),
        descontoBp: soValor ? 0 : descontoBp,
        clienteNome: nome,
        clienteWhatsapp: whats,
        entrega,
        freteCentavos: freteEf,
        descontoPix,
        parcelasMax: parcelas,
        validade,
      });
      if (!r.ok) {
        setErro(r.erro);
        return;
      }
      const horas = VALIDADES.find((v) => v.chave === validade)!.horas;
      setGerado({ token: r.token, total, validoAte: new Date(Date.now() + horas * 3_600_000).toISOString(), nome: nome.trim(), whats });
      setItens([]);
      setValorLivre(0);
      setDescricao("");
      setDescontoBp(0);
      setNome("");
      setWhats("");
      setFrete(0);
      router.refresh();
    } catch {
      setErro("Não conseguimos falar com o servidor. Tente de novo.");
    } finally {
      setEnviando(false);
    }
  };

  const urlDe = (token: string) => `${base}/pagar/${token}`;
  const copiar = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      avisar("Link copiado");
    } catch {
      avisar("Não foi possível copiar: selecione o link e use Ctrl C");
    }
  };
  const whatsDe = (l: { token: string; clienteNome: string; vendedorNome: string; whats: string | null; total: number; validoAte: string }) => {
    const texto = mensagemDoLink({ clienteNome: l.clienteNome, vendedorNome: l.vendedorNome, url: urlDe(l.token), totalTexto: reais(l.total), validade: dataHora(l.validoAte) });
    return l.whats ? linkWhatsapp(l.whats, texto) : `https://wa.me/?text=${encodeURIComponent(texto)}`;
  };

  const cancelar = async (l: LinkLista) => {
    if (!confirm(`Cancelar o link de ${l.clienteNome}? ${l.status === "em_uso" ? "O pedido que o cliente confirmou também será cancelado." : ""}`)) return;
    const r = await acoes.cancelarLink(l.id);
    if (!r.ok) return avisar(r.erro);
    avisar(`Link de ${l.clienteNome.split(" ")[0]} cancelado${l.modo === "produtos" ? " · reserva de estoque liberada" : ""}`);
    router.refresh();
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
      <Card titulo="Novo link de pagamento">
        <p className="-mt-2 mb-4 text-sm text-muted">O link abre o checkout da loja, com antifraude. Cobre só um valor ou monte o pedido com os produtos do catálogo.</p>

        <div role="radiogroup" aria-label="Como cobrar" className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-snow p-1 ring-1 ring-line">
          {(
            [
              ["valor", "Só o valor", "Sem escolher produto"],
              ["produtos", "Produtos do catálogo", "Reserva o estoque"],
            ] as const
          ).map(([m, titulo, sub]) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={modo === m}
              onClick={() => mudarModo(m)}
              className={cn("rounded-lg px-3 py-2 text-left transition", modo === m ? "bg-white shadow-[var(--shadow-soft)] ring-1 ring-line" : "text-muted hover:text-ink")}
            >
              <span className="block text-sm font-semibold">{titulo}</span>
              <span className="block text-xs text-muted">{sub}</span>
            </button>
          ))}
        </div>

        {soValor ? (
          <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">Valor a cobrar</span>
              <input
                inputMode="numeric"
                value={valorLivre ? reais(valorLivre) : ""}
                onChange={(e) => setValorLivre(centavosDe(e.target.value))}
                placeholder="R$ 0,00"
                className="campo h-12 w-full rounded-xl px-3 text-right text-lg font-bold tabular"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">
                Descrição <span className="font-normal text-muted">(opcional, o cliente vê)</span>
              </span>
              <input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: bicicleta + revisão" maxLength={120} className="campo h-12 w-full rounded-xl px-3 text-sm" />
            </label>
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted sm:col-span-2">
              <Icon name="info" className="size-3.5 shrink-0" /> Não baixa estoque. Se for produto da loja, a baixa e a nota ficam com a Bruning.
            </p>
          </div>
        ) : (
          <>
            <div>
              <label htmlFor="busca-produto" className="mb-1.5 block text-sm font-medium">
                Produtos
              </label>
              <div className="relative min-w-0">
                <span className="campo flex h-11 items-center gap-2 rounded-xl px-3">
                  <Icon name="search" className="size-4 text-faint" />
                  <input
                    id="busca-produto"
                    value={busca}
                    onChange={(e) => {
                      setBusca(e.target.value);
                      setAtivoIdx(0);
                    }}
                    onKeyDown={(e) => {
                      if (!sugestoes.length) return;
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setAtivoIdx((i) => (i + 1) % sugestoes.length);
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setAtivoIdx((i) => (i - 1 + sugestoes.length) % sugestoes.length);
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        adicionar(sugestoes[ativoIdx]);
                      } else if (e.key === "Escape") setBusca("");
                    }}
                    placeholder="Buscar produto, código ou SKU…"
                    autoComplete="off"
                    className="flex-1 bg-transparent text-sm font-medium"
                    role="combobox"
                    aria-expanded={sugestoes.length > 0}
                    aria-controls="sugestoes-produto"
                    aria-activedescendant={sugestoes.length ? `sug-${sugestoes[ativoIdx]?.produtoId}` : undefined}
                  />
                </span>
                {sugestoes.length > 0 && (
                  <ul id="sugestoes-produto" role="listbox" className="absolute inset-x-0 top-[calc(100%+6px)] z-10 rounded-[var(--radius-tile)] bg-paper p-1.5 shadow-[0_12px_32px_-12px_rgb(26_25_23/0.35)] ring-1 ring-line">
                    {sugestoes.map((p, i) => {
                      const est = p.variacoes.reduce((s, v) => s + v.disponivel, 0);
                      const menor = Math.min(...p.variacoes.map((v) => v.precoCentavos));
                      return (
                        <li key={p.produtoId} id={`sug-${p.produtoId}`} role="option" aria-selected={i === ativoIdx}>
                          <button type="button" onMouseEnter={() => setAtivoIdx(i)} onClick={() => adicionar(p)} className={cn("flex h-12 w-full items-center gap-3 rounded-lg px-2 text-left text-sm", i === ativoIdx && "bg-fundo-painel")}>
                            <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-md bg-white">
                              <Miniatura src={p.imagem} alt="" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium">{p.nome}</span>
                              <span className={cn("block text-xs", est ? "text-muted" : "text-danger")}>{est ? `${est} disponíveis` : "Sem estoque"}</span>
                            </span>
                            <span className="font-semibold tabular">{reais(menor)}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {busca.trim().length >= 2 && achados.q === busca.trim() && !achados.itens.length && <p className="mt-2 text-xs text-muted">Nenhum produto ativo com esse nome ou código.</p>}
              </div>
            </div>

            <ul className="mt-3 space-y-2">
              {itens.length === 0 && <li className="rounded-[var(--radius-tile)] border border-dashed border-line-2 p-5 text-center text-sm text-muted">Nenhum produto ainda. Busque acima pelo nome, código ou SKU.</li>}
              {itens.map((i, idx) => {
                const v = variacaoDe(i);
                return (
                  <li key={i.variacaoId} className="tile flex flex-wrap items-center gap-3 p-2.5">
                    <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-white">
                      <Miniatura src={i.p.imagem} alt="" />
                    </span>
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block truncate font-semibold">{i.p.nome}</span>
                      {i.p.variacoes.length > 1 ? (
                        <select
                          className="mt-0.5 max-w-full rounded-md bg-transparent text-xs text-muted"
                          value={i.variacaoId}
                          onChange={(e) => setItens(itens.map((x, j) => (j === idx ? { ...x, variacaoId: e.target.value, qtd: 1 } : x)))}
                          aria-label={`Variação de ${i.p.nome}`}
                        >
                          {i.p.variacoes.map((o) => (
                            <option key={o.variacaoId} value={o.variacaoId} disabled={o.disponivel <= 0 || (o.variacaoId !== i.variacaoId && itens.some((x) => x.variacaoId === o.variacaoId))}>
                              {o.texto} · {reais(o.precoCentavos)} ({o.disponivel} disponíveis)
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="block text-xs text-muted">
                          {v.texto} · {v.disponivel} disponíveis
                        </span>
                      )}
                    </span>
                    <span className="flex items-center rounded-full ring-1 ring-line">
                      <button type="button" onClick={() => setItens(itens.map((x, j) => (j === idx ? { ...x, qtd: Math.max(1, x.qtd - 1) } : x)))} disabled={i.qtd <= 1} className="grid size-8 place-items-center disabled:text-faint" aria-label={`Diminuir quantidade de ${i.p.nome}`}>
                        <Icon name="minus" className="size-3.5" />
                      </button>
                      <span className="w-6 text-center text-sm font-semibold tabular" aria-label="Quantidade">
                        {i.qtd}
                      </span>
                      <button type="button" onClick={() => setItens(itens.map((x, j) => (j === idx ? { ...x, qtd: Math.min(v.disponivel, x.qtd + 1) } : x)))} disabled={i.qtd >= v.disponivel} className="grid size-8 place-items-center disabled:text-faint" aria-label={`Aumentar quantidade de ${i.p.nome}`}>
                        <Icon name="plus" className="size-3.5" />
                      </button>
                    </span>
                    <span className="w-24 text-right font-semibold tabular">{reais(v.precoCentavos * i.qtd)}</span>
                    <button onClick={() => setItens(itens.filter((_, j) => j !== idx))} className="grid size-8 place-items-center rounded-full hover:bg-white" aria-label={`Remover ${i.p.nome}`}>
                      <Icon name="close" className="size-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Nome do cliente</span>
            <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome completo" autoComplete="off" maxLength={100} className="campo h-11 w-full rounded-xl px-3 text-sm" />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">
              WhatsApp <span className="font-normal text-muted">(opcional)</span>
            </span>
            <input value={whats} onChange={(e) => setWhats(mascaraFone(e.target.value))} placeholder="(48) 99999-9999" inputMode="tel" autoComplete="off" className="campo h-11 w-full rounded-xl px-3 text-sm tabular" />
          </label>

          {!soValor && (
            <div>
              <span className="mb-1.5 flex items-baseline justify-between text-sm font-medium">
                <label htmlFor="desconto">Desconto</label>
                <span className="text-xs text-muted">{limiteDesconto === null ? "sem limite no seu perfil" : `limite do seu perfil: ${limiteDesconto}%`}</span>
              </span>
              <div className="campo flex h-11 w-full items-center rounded-xl">
                <button type="button" onClick={() => ajustarDesconto(descontoBp - PASSO_DESCONTO_BP)} disabled={descontoBp <= 0} className="grid size-11 place-items-center rounded-l-xl text-ink hover:bg-snow disabled:text-faint" aria-label="Diminuir desconto">
                  <Icon name="minus" className="size-4" />
                </button>
                <input
                  id="desconto"
                  inputMode="decimal"
                  value={pct(descontoBp)}
                  onChange={(e) => {
                    const v = Number(e.target.value.replace(",", ".").replace(/[^\d.]/g, ""));
                    if (!Number.isNaN(v)) ajustarDesconto(Math.round(v * 100));
                  }}
                  className="w-full min-w-0 flex-1 bg-transparent text-center text-sm font-semibold tabular"
                  aria-describedby="desconto-ajuda"
                />
                <span className="pr-1 text-sm text-muted">%</span>
                <button type="button" onClick={() => ajustarDesconto(descontoBp + PASSO_DESCONTO_BP)} disabled={descontoBp >= limiteBp} className="grid size-11 place-items-center rounded-r-xl text-ink hover:bg-snow disabled:text-faint" aria-label="Aumentar desconto">
                  <Icon name="plus" className="size-4" />
                </button>
              </div>
              <span id="desconto-ajuda" className="mt-1 block text-xs text-muted">
                Passos de 0,5%{valores.desconto > 0 ? ` · −${reais(valores.desconto)}` : ""}
              </span>
            </div>
          )}

          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Parcelas máximas</span>
            <select value={parcelas} onChange={(e) => setParcelas(Number(e.target.value))} className="campo h-11 w-full rounded-xl px-3 text-sm">
              {PARCELAS.filter((x) => x <= limiteParcelas).map((x) => (
                <option key={x} value={x}>
                  até {x}x
                </option>
              ))}
            </select>
          </label>

          <fieldset className="sm:col-span-2">
            <legend className="mb-1.5 text-sm font-medium">Entrega</legend>
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ["retirada", "Retirada na loja"],
                  ["envio", "Envio"],
                ] as const
              ).map(([v, r]) => (
                <label key={v} className={cn("inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm ring-1", entrega === v ? "bg-white font-semibold ring-ink" : "ring-line")}>
                  <input type="radio" name="entrega" checked={entrega === v} onChange={() => setEntrega(v)} className="accent-[var(--color-ink)]" /> {r}
                </label>
              ))}
              {entrega === "envio" && (
                <label className="inline-flex items-center gap-2 text-sm">
                  Frete
                  <input inputMode="numeric" value={frete ? reais(frete) : ""} onChange={(e) => setFrete(centavosDe(e.target.value))} placeholder="Grátis" aria-label="Valor do frete" className="campo h-11 w-32 rounded-xl px-3 text-right tabular" />
                </label>
              )}
            </div>
            {entrega === "envio" && <p className="mt-1 text-xs text-muted">O cliente informa o endereço ao pagar. Deixe em branco para frete grátis.</p>}
          </fieldset>

          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Validade</span>
            <select value={validade} onChange={(e) => setValidade(e.target.value as Validade)} className="campo h-11 w-full rounded-xl px-3 text-sm">
              {VALIDADES.map((v) => (
                <option key={v.chave} value={v.chave}>
                  {v.rotulo}
                </option>
              ))}
            </select>
          </label>
          {descontoPixLoja > 0 && (
            <label className="flex items-center gap-2 self-end pb-2.5 text-sm">
              <input type="checkbox" checked={descontoPix} onChange={(e) => setDescontoPix(e.target.checked)} className="size-4 accent-[var(--color-ink)]" />
              Dar o desconto do Pix da loja ({descontoPixLoja}%)
            </label>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-4 rounded-[var(--radius-card)] bg-snow p-4 ring-1 ring-line">
          <div className="min-w-[180px] flex-1">
            <p className="text-sm text-muted">Total do link</p>
            <p className="text-2xl font-bold tabular">{reais(total)}</p>
            {total > 0 && (
              <p className="text-sm text-muted">
                até {n}x de {reais(Math.ceil(total / n))} sem juros
                {descontoPix && totalPix < total ? ` · ${reais(totalPix)} no Pix` : ""}
              </p>
            )}
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <Botao disabled={falta.length > 0 || enviando} onClick={gerar} className="h-12 px-6" aria-describedby="gerar-ajuda">
              <Icon name="link" className="size-4" /> {enviando ? "Gerando…" : "Gerar link"}
            </Botao>
            {faltaTxt && (
              <p id="gerar-ajuda" className="max-w-[240px] text-right text-xs text-muted">
                {faltaTxt}
              </p>
            )}
          </div>
        </div>
        {erro && (
          <p role="alert" className="mt-3 rounded-xl bg-danger-50 p-3 text-sm font-semibold text-danger">
            {erro}
          </p>
        )}

        {gerado && (
          <div className="rise mt-4 rounded-[var(--radius-card)] bg-ok-50 p-4" role="status">
            <p className="text-sm font-semibold text-ok">Link criado · uso único · válido até {dataHora(gerado.validoAte)}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-xl bg-white px-3 py-2 text-sm">{urlDe(gerado.token)}</code>
              <Botao tom="ghost" onClick={() => copiar(urlDe(gerado.token))}>
                <Icon name="copy" className="size-4" /> Copiar
              </Botao>
              <a href={whatsDe({ token: gerado.token, clienteNome: gerado.nome, vendedorNome, whats: gerado.whats, total: gerado.total, validoAte: gerado.validoAte })} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-ink-2">
                <Icon name="whatsapp" className="size-4" /> Enviar no WhatsApp
              </a>
            </div>
          </div>
        )}
      </Card>

      <Card titulo="Links recentes" ferramentas={<Abas abas={ABAS} ativa={filtro === "todos" ? "Todos" : "Ativos"} onChange={(a) => router.push(a === "Todos" ? "/admin/links?f=todos" : "/admin/links")} />}>
        <ul className="space-y-2">
          {lista.length === 0 && <li className="rounded-[var(--radius-tile)] border border-dashed border-line-2 p-5 text-center text-sm text-muted">{filtro === "ativos" ? "Nenhum link ativo agora." : "Nenhum link criado ainda."}</li>}
          {lista.map((l) => {
            const aberto = l.status === "ativo" || l.status === "em_uso";
            return (
              <li key={l.id} className="tile p-3.5">
                <div className="flex items-start gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-cloud text-xs font-bold text-ink-2" aria-hidden>
                    {iniciais(l.clienteNome)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{l.clienteNome}</span>
                      <Chip tom={TOM[l.status]}>{ROTULO_STATUS_LINK[l.status]}</Chip>
                      {l.pedido && (
                        <Link href={`/admin/pedidos?pedido=${l.pedido.numero}`} className="text-xs font-semibold underline underline-offset-2">
                          Pedido #{l.pedido.numero}
                        </Link>
                      )}
                    </div>
                    <p className="truncate text-sm text-muted">{l.resumo}</p>
                    <p className="mt-1 text-xs text-muted">
                      {l.vendedorNome} · criado {dataHora(l.criadoEm)} · {l.status === "ativo" ? `válido até ${dataHora(l.validoAte)}` : `validade ${dataHora(l.validoAte)}`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold tabular">{reais(l.totalCentavos)}</p>
                    <p className="text-xs text-muted">até {l.parcelasMax}x</p>
                  </div>
                </div>
                {aberto && (
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                    {l.status === "ativo" && (
                      <>
                        <button onClick={() => copiar(urlDe(l.token))} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3 text-[13px] font-semibold text-white hover:bg-ink-2" title={urlDe(l.token)}>
                          <Icon name="copy" className="size-3.5" /> Copiar link
                        </button>
                        <a href={whatsDe({ token: l.token, clienteNome: l.clienteNome, vendedorNome: l.vendedorNome, whats: l.clienteWhatsapp, total: l.totalCentavos, validoAte: l.validoAte })} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-[13px] font-semibold ring-1 ring-line hover:bg-snow">
                          <Icon name="whatsapp" className="size-3.5" /> {l.clienteWhatsapp ? "Reenviar" : "WhatsApp"}
                        </a>
                      </>
                    )}
                    <Link href={`/pagar/${l.token}`} target="_blank" className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-[13px] font-semibold ring-1 ring-line hover:bg-snow">
                      <Icon name="eye" className="size-3.5" /> Ver como cliente
                    </Link>
                    <button onClick={() => cancelar(l)} className="ml-auto inline-flex h-8 items-center rounded-full px-3 text-[13px] font-semibold text-danger hover:bg-danger-50">
                      Cancelar
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-xs text-muted">{plural(lista.length, filtro === "ativos" ? "link ativo" : "link", filtro === "ativos" ? "links ativos" : "links")}</p>
      </Card>
      {aviso}
    </div>
  );
}
