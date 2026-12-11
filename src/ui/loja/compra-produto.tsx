"use client";

import { useEffect, useMemo, useState } from "react";
import { cn, reais } from "@/lib/format";
import { notaTexto } from "@/modules/avaliacoes";
import { corPeloSlug, textoEstoque, type FotoLoja, type ProdutoLoja } from "@/modules/loja";
import { precoAVista, tabelaParcelas } from "@/modules/precos/parcelamento";
import { Icon } from "@/ui/icons";
import { useCarrinho } from "./carrinho";
import { freteDoProduto } from "@/modules/pedidos/acoes-loja";
import { AviseMe } from "./captacao";
import { Favoritar } from "./favoritar";
import { FotoProduto } from "./foto";
import { Qtd } from "./mini-carrinho";
import { Preco } from "./preco";
import { Selo } from "./product-card";
import { rastrear } from "./rastreio";

/** Fotos da cor escolhida (as sem cor valem para todas); sem nenhuma da cor, todas. */
function fotosDaCor(fotos: FotoLoja[], cor: string) {
  const daCor = fotos.filter((f) => !f.cor || f.cor === cor);
  return daCor.length ? daCor : fotos;
}

export function CompraProduto({ p, nota, compras = true }: { p: ProdutoLoja; nota?: { media: number; total: number }; /** LOJA_COMPRAS: desligadas, a página fica sem nenhum botão de compra */ compras?: boolean }) {
  const { adicionar, ocupado } = useCarrinho();
  const [cor, setCor] = useState(p.cores[0]?.nome ?? "");
  const [tamanho, setTamanho] = useState<string | null>(p.tamanhos.length <= 1 ? (p.tamanhos[0] ?? "") : null);
  const [qtd, setQtd] = useState(1);
  const [foto, setFoto] = useState(0);
  const [erro, setErro] = useState("");
  const [verParcelas, setVerParcelas] = useState(false);
  // link com ?cor= (IA, feed de catálogo): abre na cor pedida; lido no navegador para a página continuar em cache
  useEffect(() => {
    const c = corPeloSlug(p.cores, new URLSearchParams(window.location.search).get("cor"));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lê o endereço só no navegador (a página fica em cache)
    if (c) setCor(c);
  }, [p.cores]);

  // GA4 view_item / Meta ViewContent (só com o consentimento; o id é o slug, igual ao do feed e da compra)
  useEffect(() => {
    if (!p.sobConsulta) rastrear("view_item", [{ id: p.slug, nome: p.nome, marca: p.marca, precoCentavos: p.preco, qtd: 1 }]);
  }, [p.slug, p.nome, p.marca, p.preco, p.sobConsulta]);

  const hex = p.cores.find((c) => c.nome === cor)?.hex;
  const fotos = useMemo(() => fotosDaCor(p.fotos, cor), [p.fotos, cor]);
  const atual = fotos[Math.min(foto, fotos.length - 1)] ?? null;
  const daCor = (v: { cor: string }) => !p.cores.length || v.cor === cor;
  const variacao = tamanho !== null ? p.variacoes.find((v) => (v.tamanho || "") === tamanho && daCor(v)) : undefined;
  const estoqueDoTamanho = (t: string) => p.variacoes.find((v) => v.tamanho === t && daCor(v))?.disponivel ?? 0;
  const parcelas = useMemo(() => tabelaParcelas(p.preco, p.parcelas.maxParcelas, { limiteLoja: p.parcelas.maxParcelas, parcelaMinimaCentavos: p.parcelas.parcelaMinimaCentavos }), [p]);
  const tamanhoDe = p.ehBike ? "Tamanho do quadro" : "Tamanho";

  const comprar = async () => {
    if (tamanho === null) return setErro("Escolha o tamanho.");
    if (!variacao || variacao.disponivel <= 0) return setErro("Sem estoque nessa combinação.");
    if (qtd > variacao.disponivel) return setErro(variacao.disponivel === 1 ? "Só temos 1 unidade." : `Só temos ${variacao.disponivel} unidades.`);
    setErro("");
    // o servidor confere estoque e preço de novo
    const r = await adicionar(variacao.sku, qtd);
    if (!r.ok) setErro(r.erro ?? "Não deu para adicionar.");
    else rastrear("add_to_cart", [{ id: p.slug, nome: p.nome, marca: p.marca, precoCentavos: p.preco, qtd }]);
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[1.25fr_1fr] lg:gap-12">
      {/* Galeria */}
      <div className="lg:sticky lg:top-[150px] lg:self-start">
        <div className="relative aspect-[4/3] overflow-hidden rounded-[28px] bg-snow">
          <FotoProduto
            key={`${cor}-${foto}`}
            foto={atual}
            alt={p.nome}
            arte={p.arte}
            cor={hex}
            sizes="(min-width: 1024px) 55vw, 100vw"
            prioridade
            className="rise size-full p-6"
          />
          <div className="absolute top-4 left-4 flex gap-1.5">
            {p.selos.map((s) => (
              <Selo key={s} texto={s} />
            ))}
          </div>
        </div>
        {fotos.length > 1 && (
          <div className="mt-3 grid grid-cols-5 gap-3">
            {fotos.map((f, i) => (
              <button
                key={f.midiaId}
                onClick={() => setFoto(i)}
                aria-label={`Foto ${i + 1} de ${fotos.length}`}
                aria-pressed={foto === i}
                className={cn("aspect-[4/3] overflow-hidden rounded-2xl bg-snow ring-2 transition", foto === i ? "ring-ink" : "ring-transparent hover:ring-line-2")}
              >
                <FotoProduto foto={f} alt="" arte={p.arte} sizes="120px" className="size-full p-1" />
              </button>
            ))}
          </div>
        )}
        {!p.fotos.length && <p className="mt-2 text-xs text-faint">Fotos deste produto em breve.</p>}
      </div>

      {/* Compra */}
      <div>
        {p.marca && <div className="text-xs font-semibold tracking-[0.14em] text-faint uppercase">{p.marca}</div>}
        <h1 className="mt-1.5 text-3xl leading-tight font-bold tracking-tight md:text-[34px]">{p.nome}</h1>
        <div className="mt-2 flex items-center gap-3 text-sm text-muted">
          <span>Cód. {p.codigo}</span>
          {nota && nota.total > 0 && (
            <a href="#avaliacoes" className="inline-flex items-center gap-1 font-semibold text-ink hover:underline" aria-label={`Nota ${notaTexto(nota.media)} de 5, ${nota.total} ${nota.total === 1 ? "avaliação" : "avaliações"}`}>
              <Icon name="star" className="size-4 fill-ink" /> {notaTexto(nota.media)} <span className="font-normal text-muted">({nota.total})</span>
            </a>
          )}
          {p.disponibilidade && p.disponibilidade !== "Pronta entrega" && (
            <>
              <span>·</span>
              <span>{p.disponibilidade}</span>
            </>
          )}
        </div>
        {p.descricaoCurta && <p className="mt-3 text-ink-2">{p.descricaoCurta}</p>}

        {p.seminova && (
          <div className="mt-4 rounded-2xl bg-snow p-4 text-sm">
            <div className="flex items-center gap-2 font-semibold">
              <Icon name="shield" className="size-5 text-ok" /> Seminova revisada · estado {p.seminova.estado.toLowerCase()}
              {p.seminova.ano && <span className="font-normal text-muted">· {p.seminova.ano}</span>}
            </div>
            {p.seminova.laudo && <p className="mt-1 text-muted">{p.seminova.laudo}</p>}
            {p.seminova.revisadoPor && <p className="mt-1 text-xs text-faint">Revisada por {p.seminova.revisadoPor}</p>}
          </div>
        )}

        <div className="mt-5">
          <Preco preco={p.preco} precoDe={p.precoDe} parcelas={p.parcelas} descontoPix={p.descontoPix} sobConsulta={p.sobConsulta} tamanho="lg" />
          {p.promocaoFim && <p className="mt-1 text-xs text-muted">Promoção até {new Date(p.promocaoFim).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</p>}
          {!p.sobConsulta && parcelas.length > 1 && (
            <>
              <button onClick={() => setVerParcelas((v) => !v)} aria-expanded={verParcelas} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-ink-2 underline-offset-2 hover:underline">
                Ver todas as parcelas <Icon name="chevronDown" className={cn("size-4 transition", verParcelas && "rotate-180")} />
              </button>
              {verParcelas && (
                <div className="rise mt-3 grid grid-cols-2 gap-x-6 gap-y-1 rounded-2xl bg-snow p-4 text-sm tabular sm:grid-cols-3">
                  {p.descontoPix > 0 && <div className="col-span-full mb-1 font-semibold text-ok">No Pix: {reais(precoAVista(p.preco, p.descontoPix))}</div>}
                  {parcelas.map((x) => (
                    <div key={x.parcelas} className="flex justify-between">
                      <span className="text-muted">{x.parcelas}x</span>
                      <span>{reais(x.valor)}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <div className="mt-7 space-y-5">
          {p.cores.length > 0 && (
            <div>
              <div className="mb-2 text-sm">
                Cor: <strong>{cor}</strong>
              </div>
              <div className="flex flex-wrap gap-2">
                {p.cores.map((c) => (
                  <button
                    key={c.nome}
                    onClick={() => {
                      setCor(c.nome);
                      setFoto(0);
                      setErro("");
                    }}
                    aria-label={c.nome}
                    aria-pressed={cor === c.nome}
                    className={cn("grid size-11 place-items-center rounded-full ring-2 transition", cor === c.nome ? "ring-ink" : "ring-line hover:ring-line-2")}
                  >
                    <span className="size-8 rounded-full ring-1 ring-black/10" style={{ background: c.hex }} />
                  </button>
                ))}
              </div>
            </div>
          )}

          {p.tamanhos.length > 1 && (
            <div>
              <div className="mb-2 flex items-center justify-between text-sm">
                <span>
                  {tamanhoDe}: <strong>{tamanho ?? "escolha"}</strong>
                </span>
                {p.tabelaTamanhos && (
                  <a href="#tamanhos" className="inline-flex items-center gap-1 font-semibold text-red">
                    Qual é o meu tamanho?
                  </a>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {p.tamanhos.map((t) => {
                  const est = estoqueDoTamanho(t);
                  return (
                    <button
                      key={t}
                      disabled={est <= 0}
                      onClick={() => {
                        setTamanho(t);
                        setErro("");
                      }}
                      aria-pressed={tamanho === t}
                      aria-label={est <= 0 ? `${t} (sem estoque)` : t}
                      className={cn(
                        "h-11 min-w-14 rounded-full px-4 font-semibold ring-1 transition",
                        tamanho === t ? "bg-ink text-white ring-ink" : "ring-line-2 hover:ring-ink",
                        est <= 0 && "cursor-not-allowed text-faint line-through opacity-60 hover:ring-line-2",
                      )}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {!p.sobConsulta && (
            <div className="text-sm">
              {variacao ? (
                variacao.disponivel > 0 ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-ok">
                    <span className="size-2 rounded-full bg-ok" />
                    {textoEstoque(variacao.disponivel)} · SKU {variacao.sku}
                  </span>
                ) : (
                  <span className="font-semibold text-red">{textoEstoque(0)}</span>
                )
              ) : tamanho === null ? (
                <span className="text-muted">Escolha o tamanho para ver o estoque.</span>
              ) : (
                <span className="font-semibold text-red">Indisponível no momento</span>
              )}
            </div>
          )}

          {!compras ? null : p.sobConsulta ? null : !variacao || variacao.disponivel <= 0 ? (
            tamanho !== null && variacao && <AviseMe key={variacao.sku} sku={variacao.sku} />
          ) : (
            <div className="flex gap-3">
              <Qtd valor={qtd} onChange={(n) => setQtd(Math.max(1, n))} />
              <button onClick={comprar} disabled={ocupado} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-red font-semibold text-white transition hover:bg-red-600">
                <Icon name="cart" className="size-5" /> Adicionar ao carrinho
              </button>
            </div>
          )}
          {compras && tamanho === null && !p.sobConsulta && (
            <button onClick={comprar} className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-red font-semibold text-white transition hover:bg-red-600">
              <Icon name="cart" className="size-5" /> Adicionar ao carrinho
            </button>
          )}
          {erro && (
            <p role="alert" className="text-sm font-semibold text-red">
              {erro}
            </p>
          )}
          {compras && (
            <a href="https://wa.me/" className="flex h-12 w-full items-center justify-center gap-2 rounded-full font-semibold ring-1 ring-line-2 transition hover:ring-[#1f9d55]">
              <Icon name="whatsapp" className="size-5 text-[#1f9d55]" /> {p.sobConsulta ? "Consultar preço no WhatsApp" : "Comprar pelo WhatsApp"}
            </a>
          )}
          <Favoritar produtoId={p.id} />
        </div>

        {!p.sobConsulta && (variacao?.sku ?? p.variacoes[0]?.sku) && <Frete sku={(variacao?.sku ?? p.variacoes[0]?.sku)!} qtd={qtd} />}

        <ul className="mt-6 grid gap-3 text-sm text-muted sm:grid-cols-2">
          {p.garantia && (
            <li className="flex items-center gap-2">
              <Icon name="shield" className="size-5 text-ink" /> Garantia: {p.garantia}
            </li>
          )}
          <li className="flex items-center gap-2">
            <Icon name="store" className="size-5 text-ink" /> Retire grátis em Tubarão
          </li>
          {p.ehBike && (
            <li className="flex items-center gap-2">
              <Icon name="wrench" className="size-5 text-ink" /> Montada e regulada pela oficina
            </li>
          )}
          <li className="flex items-center gap-2">
            <Icon name="lock" className="size-5 text-ink" /> Pagamento com 3D Secure
          </li>
        </ul>
      </div>
    </div>
  );
}

function Frete({ sku, qtd }: { sku: string; qtd: number }) {
  const [cep, setCep] = useState("");
  const [res, setRes] = useState<null | { nome: string; prazo: string; valor: number }[]>(null);
  const [erro, setErro] = useState("");
  const [calculando, setCalculando] = useState(false);
  const calcular = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cep.replace(/\D/g, "").length !== 8) return setErro("Digite os 8 números do CEP.");
    setCalculando(true);
    const r = await freteDoProduto(sku, qtd, cep).catch(() => ({ ok: false as const, erro: "Não conseguimos calcular agora." }));
    setCalculando(false);
    setErro(r.ok ? "" : r.erro);
    setRes(r.ok ? r.opcoes.map((o) => ({ nome: o.nome, prazo: o.prazoTexto, valor: o.valorCentavos })) : null);
  };
  return (
    <div className="mt-6 rounded-3xl p-4 ring-1 ring-line">
      <form onSubmit={calcular} className="flex items-center gap-2">
        <Icon name="truck" className="size-5 shrink-0" />
        <label className="sr-only" htmlFor="cep">
          CEP
        </label>
        <input
          id="cep"
          inputMode="numeric"
          value={cep}
          onChange={(e) => setCep(e.target.value.replace(/\D/g, "").slice(0, 8).replace(/^(\d{5})(\d)/, "$1-$2"))}
          placeholder="Calcule o frete: digite seu CEP"
          className="h-10 flex-1 rounded-full bg-snow px-4 text-sm outline-none focus:ring-1 focus:ring-line-2"
        />
        <button disabled={calculando} className="h-10 rounded-full bg-ink px-4 text-sm font-semibold text-white disabled:opacity-60">
          {calculando ? "Calculando…" : "Calcular"}
        </button>
      </form>
      {erro && (
        <p role="status" className="mt-2 text-sm text-muted">
          {erro}
        </p>
      )}
      {res && (
        <ul className="rise mt-3 divide-y divide-line text-sm">
          {res.map((r) => (
            <li key={r.nome} className="flex items-center justify-between py-2.5">
              <span>
                <span className="font-medium">{r.nome}</span>
                <span className="block text-xs text-muted">{r.prazo}</span>
              </span>
              <span className={cn("font-semibold tabular", r.valor === 0 && "text-ok")}>{r.valor === 0 ? "Grátis" : reais(r.valor)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
