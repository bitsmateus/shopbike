"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { cn, reais } from "@/lib/format";
import * as acoes from "@/modules/catalogo/acoes";
import { checklistCadastro, dadosDoCadastro, notaCadastro } from "@/modules/catalogo/qualidade";
import {
  centavosDeTexto,
  DISPONIBILIDADES,
  ESTADOS_SEMINOVA,
  gerarSlug,
  problemasParaPublicar,
  ROTULO_STATUS,
  SELOS,
  STATUS,
  TABELAS_TAMANHO,
  textoDeCentavos,
  type ProdutoEntrada,
  type VariacaoEntrada,
} from "@/modules/catalogo/regras";
import { parcelamentoDe, precoAVista } from "@/modules/precos/parcelamento";
import { Icon, type IconName } from "@/ui/icons";
import { Interruptor, useAviso } from "@/ui/painel/controles";
import { Botao, CampoPainel, Card, Chip, SelectPainel } from "@/ui/painel/ui";
import type { FotoProduto } from "@/modules/catalogo/repositorio";
import { FotosProduto } from "./fotos";

type Meta = { id: string; codigoErp: string | null; erpDados: { grupo: string; subgrupo: string; referencia: string } | null; reservado: Record<string, number>; statusSalvo: string; slugSalvo: string; fotos: FotoProduto[]; /** peso que veio do padrão da categoria (não digitado) */ pesoEstimado?: number | null } | null;
type Props = {
  inicial: ProdutoEntrada;
  meta: Meta;
  categorias: { id: string; nome: string; ativo: boolean }[];
  marcas: { id: string; nome: string }[];
  historico: { quando: string; quem: string | null; descricao: string }[];
  precos: InfoPrecos;
};

/** Regras de preço que valem para o produto (lidas do banco pela página). */
export type InfoPrecos = {
  descontoPix: number;
  /** limite da loja (já travado em 12x se a Rede não confirmou acima) */
  limiteLoja: number;
  /** regra herdada (marca, categoria ou loja), sem o limite do próprio produto */
  herdada: { maxParcelas: number; parcelaMinimaCentavos: number; origemNome: string };
  promocao: { nome: string; precoCentavos: number; fim: string } | null;
};

/** Campos numéricos ficam como texto enquanto a pessoa digita; viram número só ao salvar. */
type Textos = { preco: string; precoDe: string; parcelas: string; peso: string; altura: string; largura: string; comprimento: string; manuseio: string; tags: string };

const textosDe = (p: ProdutoEntrada): Textos => ({
  preco: p.precoCentavos ? textoDeCentavos(p.precoCentavos) : "",
  precoDe: textoDeCentavos(p.precoDeCentavos),
  parcelas: p.limiteParcelas?.toString() ?? "",
  peso: p.pesoGramas?.toString() ?? "",
  altura: p.alturaCm?.toString() ?? "",
  largura: p.larguraCm?.toString() ?? "",
  comprimento: p.comprimentoCm?.toString() ?? "",
  manuseio: String(p.manuseioDias),
  tags: p.tags.join(", "),
});

const secoes: [string, string, IconName][] = [
  ["dados", "Dados gerais", "doc"],
  ["midia", "Fotos e vídeo", "imagem"],
  ["variacoes", "Variações e estoque", "box"],
  ["descricao", "Descrição", "doc"],
  ["ficha", "Ficha técnica", "wrench"],
  ["preco", "Preço e parcelamento", "card"],
  ["frete", "Frete", "truck"],
  ["seo", "SEO", "search"],
  ["seminova", "Seminova (laudo)", "shield"],
  ["historico", "Histórico", "clock"],
];

const dataHora = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

const variacaoVazia = (): VariacaoEntrada => ({ sku: "", ean: "", tamanho: "", cor: "", corHex: "", aro: "", estoque: 0, ativo: true });

/** "12" → 12, "" → null, "abc" → NaN (o servidor devolve a mensagem certa). */
const inteiro = (t: string) => (t.trim() === "" ? null : /^\d+$/.test(t.trim()) ? Number(t.trim()) : NaN);

export function EditorProduto({ inicial, meta, categorias, marcas, historico, precos }: Props) {
  const novo = !meta;
  const doErp = Boolean(meta?.codigoErp);
  const router = useRouter();
  const { avisar, aviso } = useAviso();
  const [pendente, iniciar] = useTransition();
  const [f, setF] = useState(inicial);
  const [t, setT] = useState(() => textosDe(inicial));
  const [erros, setErros] = useState<Record<string, string>>({});
  const [slugManual, setSlugManual] = useState(!novo);
  const [secaoAtiva, setSecaoAtiva] = useState("dados");
  const [qtdFotos, setQtdFotos] = useState(meta?.fotos.length ?? 0);

  // depois de salvar, o servidor manda o produto gravado: o formulário passa a refletir o banco
  const [base, setBase] = useState(inicial);
  if (base !== inicial) {
    setBase(inicial);
    setF(inicial);
    setT(textosDe(inicial));
  }

  const original = useMemo(() => JSON.stringify([inicial, textosDe(inicial)]), [inicial]);
  const alterado = JSON.stringify([f, t]) !== original;

  const muda = <K extends keyof ProdutoEntrada>(k: K, v: ProdutoEntrada[K]) => setF((x) => ({ ...x, [k]: v }));
  const mudaT = (k: keyof Textos, v: string) => setT((x) => ({ ...x, [k]: v }));
  const mudaVar = (i: number, v: Partial<VariacaoEntrada>) => setF((x) => ({ ...x, variacoes: x.variacoes.map((y, j) => (j === i ? { ...y, ...v } : y)) }));
  const erro = (k: string) => erros[k];

  // Aviso do navegador ao sair com alterações não salvas
  useEffect(() => {
    if (!alterado) return;
    const sair = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", sair);
    return () => window.removeEventListener("beforeunload", sair);
  }, [alterado]);

  // Seção visível marcada no índice lateral
  const comSeminova = f.seminova !== null;
  useEffect(() => {
    const alvos = secoes.map(([id]) => document.getElementById(id)).filter(Boolean) as HTMLElement[];
    const obs = new IntersectionObserver(
      (ents) => {
        const visivel = ents.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visivel) setSecaoAtiva(visivel.target.id);
      },
      { rootMargin: "-90px 0px -60% 0px" },
    );
    alvos.forEach((a) => obs.observe(a));
    return () => obs.disconnect();
  }, [comSeminova]);

  const preco = centavosDeTexto(t.preco);
  const precoDe = centavosDeTexto(t.precoDe);
  const limite = inteiro(t.parcelas);
  const qualidade = dadosDoCadastro({ fotos: qtdFotos, videoUrl: f.videoUrl || null, descricao: f.descricao, ficha: f.ficha, seoDescricao: f.seoDescricao });
  const checklist = checklistCadastro(qualidade);
  const nota = notaCadastro(qualidade);
  const falta = problemasParaPublicar({ ...f, precoCentavos: preco ?? 0 });
  // parcelas na loja: o limite deste produto (se houver) ou a regra herdada, nunca acima do limite da loja
  const regraVale = limite && limite > 0 ? { maxParcelas: Math.min(limite, precos.limiteLoja), parcelaMinimaCentavos: precos.herdada.parcelaMinimaCentavos, origemNome: "Limite deste produto" } : precos.herdada;
  // com promoção valendo (e mais barata que o preço digitado), a loja mostra o preço dela e o normal riscado
  const emPromo = Boolean(preco && precos.promocao && precos.promocao.precoCentavos < preco);
  const vitrine = preco ? (emPromo ? { preco: precos.promocao!.precoCentavos, de: preco } : { preco, de: precoDe && precoDe > preco ? precoDe : null }) : null;
  const parc = vitrine ? parcelamentoDe(vitrine.preco, regraVale) : null;

  const salvar = () => {
    const local: Record<string, string> = {};
    if (preco === null) local.precoCentavos = "Valor inválido. Use o formato 4.499,90.";
    if (precoDe === null) local.precoDeCentavos = "Valor inválido. Use o formato 4.999,90.";
    if (Object.keys(local).length) {
      setErros(local);
      avisar("Confira os campos marcados");
      return;
    }
    const entrada: ProdutoEntrada = {
      ...f,
      precoCentavos: preco ?? 0,
      precoDeCentavos: precoDe || null,
      limiteParcelas: limite,
      pesoGramas: inteiro(t.peso),
      alturaCm: inteiro(t.altura),
      larguraCm: inteiro(t.largura),
      comprimentoCm: inteiro(t.comprimento),
      manuseioDias: inteiro(t.manuseio) ?? 0,
      tags: t.tags
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    };
    iniciar(async () => {
      const r = await acoes.salvarProduto(entrada);
      if (!r.ok) {
        setErros(r.erros);
        avisar(r.erros._ ?? "Confira os campos marcados");
        return;
      }
      setErros({});
      avisar(r.avisos[0] ?? (novo ? "Produto criado · registrado na auditoria" : "Alterações salvas · registradas na auditoria"));
      if (novo) router.replace(`/admin/catalogo/${r.id}`);
      else router.refresh();
    });
  };

  const descartar = () => {
    setF(inicial);
    setT(textosDe(inicial));
    setErros({});
  };

  const duplicar = () =>
    iniciar(async () => {
      const r = await acoes.duplicarProduto(inicial.id!);
      if (r.ok) router.push(`/admin/catalogo/${r.id}`);
      else avisar(r.erro);
    });

  const listaErros = Object.entries(erros);
  const temCategoria = (id: string) => f.categorias.some((c) => c.id === id);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/admin/catalogo" className="inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
          <Icon name="chevronLeft" className="size-4" /> Produtos
        </Link>
        <span className="flex-1" />
        {meta?.statusSalvo === "ativo" && (
          <Link href={`/p/${meta.slugSalvo}`} target="_blank" className="inline-flex h-10 items-center gap-2 rounded-full bg-snow px-4 text-sm font-semibold ring-1 ring-black/10">
            <Icon name="eye" className="size-4" /> Ver na loja
          </Link>
        )}
        {!novo && (
          <Botao tom="ghost" onClick={duplicar} disabled={pendente || alterado} title={alterado ? "Salve antes de duplicar" : undefined}>
            <Icon name="copy" className="size-4" /> Duplicar
          </Botao>
        )}
        <Botao tom="ink" onClick={salvar} disabled={pendente}>
          <Icon name="check" className="size-4" /> {pendente ? "Salvando…" : "Salvar"}
        </Botao>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <span className="grid size-20 place-items-center rounded-[20px] bg-snow ring-1 ring-black/5">
          <Icon name="imagem" className="size-7 text-faint" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl leading-tight font-bold tracking-tight">{f.nome || "Novo produto"}</h1>
          <p className="text-sm text-muted">
            {novo
              ? "Preencha os dados e salve. Começa como rascunho, fora da loja."
              : `${marcas.find((m) => m.id === f.marcaId)?.nome ?? "Sem marca"} · ${f.variacoes.length} ${f.variacoes.length === 1 ? "variação" : "variações"} · código ${inicial.codigo}${meta?.codigoErp ? ` · ERP ${meta.codigoErp}` : ""}`}
          </p>
        </div>
      </div>

      {listaErros.length > 0 && (
        <div role="alert" className="mt-4 rounded-[var(--radius-tile)] bg-danger-50 px-4 py-3 text-sm text-ink">
          <p className="font-semibold text-danger">Não foi possível salvar</p>
          <ul className="mt-1 list-disc pl-5">
            {listaErros.map(([k, m]) => (
              <li key={k}>{m}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-5 grid gap-4 pb-20 xl:grid-cols-[200px_1fr_320px]">
        {/* Índice */}
        <nav aria-label="Seções do produto" className="hidden xl:block">
          <ul className="glass sticky top-[96px] space-y-0.5 rounded-[var(--radius-card)] p-2">
            {secoes
              .filter(([id]) => (id !== "seminova" || comSeminova) && (id !== "historico" || !novo))
              .map(([id, rotulo, i]) => (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    aria-current={secaoAtiva === id ? "true" : undefined}
                    className={cn("flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-ink-2 hover:bg-snow", secaoAtiva === id ? "bg-snow font-semibold text-ink" : "font-medium")}
                  >
                    <Icon name={i} className="size-4 text-muted" /> {rotulo}
                  </a>
                </li>
              ))}
          </ul>
        </nav>

        {/* Formulário */}
        <div className="min-w-0 space-y-4">
          <Card titulo="Dados gerais">
            <div id="dados" className="grid scroll-mt-28 gap-3 sm:grid-cols-2">
              <CampoPainel
                label="Nome do produto"
                value={f.nome}
                onChange={(e) => setF((x) => ({ ...x, nome: e.target.value, slug: slugManual ? x.slug : gerarSlug(e.target.value) }))}
                className="sm:col-span-2"
                placeholder="Ex.: Oggi Big Wheel 7.0"
                erro={erro("nome")}
                maxLength={200}
              />
              <CampoPainel
                label="Endereço na loja (slug)"
                value={f.slug}
                onChange={(e) => {
                  setSlugManual(true);
                  muda("slug", e.target.value.toLowerCase());
                }}
                erro={erro("slug")}
                dica={novo ? `shopbike.com.br/p/${f.slug || "…"}` : "Mudar o endereço cria um redirecionamento 301 do antigo."}
              />
              <CampoPainel label="Código interno" value={f.codigo} onChange={(e) => muda("codigo", e.target.value)} erro={erro("codigo")} maxLength={60} />
              <CampoPainel label="Código no ERP (Bruning)" value={meta?.codigoErp ?? ""} readOnly placeholder="Ainda não ligado" dica={meta?.erpDados ? `Na Bruning: ${[meta.erpDados.grupo, meta.erpDados.subgrupo].filter(Boolean).join(" › ") || "sem grupo"}${meta.erpDados.referencia ? ` · ref. ${meta.erpDados.referencia}` : ""}` : "Preenchido pela integração com a Bruning."} />
              <CampoPainel label="EAN (produto pai)" value={f.ean} onChange={(e) => muda("ean", e.target.value.replace(/\D/g, ""))} erro={erro("ean")} inputMode="numeric" maxLength={14} />
              <SelectPainel
                label="Marca"
                opcoes={[{ valor: "", rotulo: "Sem marca" }, ...marcas.map((m) => ({ valor: m.id, rotulo: m.nome }))]}
                value={f.marcaId ?? ""}
                onChange={(e) => muda("marcaId", e.target.value || null)}
                erro={erro("marcaId")}
              />
              <CampoPainel label="Garantia" value={f.garantia} onChange={(e) => muda("garantia", e.target.value)} placeholder="Ex.: Quadro vitalício, componentes 1 ano" erro={erro("garantia")} maxLength={120} />
              <SelectPainel label="Disponibilidade" opcoes={[...DISPONIBILIDADES]} value={f.disponibilidade} onChange={(e) => muda("disponibilidade", e.target.value as ProdutoEntrada["disponibilidade"])} />
              <SelectPainel
                label="Tabela de tamanhos"
                opcoes={[{ valor: "", rotulo: "Nenhuma" }, ...TABELAS_TAMANHO.map((x) => ({ valor: x, rotulo: x }))]}
                value={f.tabelaTamanhos ?? ""}
                onChange={(e) => muda("tabelaTamanhos", (e.target.value || null) as ProdutoEntrada["tabelaTamanhos"])}
              />
            </div>
          </Card>

          <Card titulo="Fotos e vídeo">
            <div id="midia" className="scroll-mt-28">
              <FotosProduto
                produtoId={meta?.id ?? null}
                inicial={meta?.fotos ?? []}
                cores={[...new Set(f.variacoes.map((v) => v.cor.trim()).filter(Boolean))]}
                avisar={avisar}
                onQuantidade={setQtdFotos}
              />
              <div className="mt-4">
                <CampoPainel label="Link do vídeo (YouTube ou Vimeo)" value={f.videoUrl} onChange={(e) => muda("videoUrl", e.target.value)} placeholder="https://youtube.com/watch?v=…" erro={erro("videoUrl")} />
              </div>
            </div>
          </Card>

          <Card
            titulo="Variações e estoque"
            ferramentas={
              doErp ? (
                <Chip tom="info">
                  <Icon name="sync" className="size-3" /> Estoque vem da Bruning
                </Chip>
              ) : (
                <Botao tom="ghost" onClick={() => muda("variacoes", [...f.variacoes, variacaoVazia()])}>
                  <Icon name="plus" className="size-4" /> Variação
                </Botao>
              )
            }
          >
            <div id="variacoes" className="scroll-mt-28">
              {erro("variacoes") && <p className="mb-2 text-sm font-medium text-danger">{erro("variacoes")}</p>}
              <div className="-mx-4 overflow-x-auto">
                <table className="tabela min-w-[700px]">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Tamanho</th>
                      <th>Cor</th>
                      <th>Aro</th>
                      <th>EAN</th>
                      <th className="text-right">Estoque</th>
                      <th>Ativa</th>
                      <th className="w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {f.variacoes.map((v, i) => {
                      const reservado = v.id ? (meta?.reservado[v.id] ?? 0) : 0;
                      const e = (k: string) => erro(`variacoes.${i}.${k}`);
                      const cel = "campo h-9 w-full rounded-lg px-2 text-sm";
                      return (
                        <tr key={v.id ?? `nova-${i}`}>
                          <td>
                            <input value={v.sku} onChange={(x) => mudaVar(i, { sku: x.target.value.toUpperCase() })} aria-label={`SKU da variação ${i + 1}`} aria-invalid={e("sku") ? true : undefined} title={e("sku")} className={cn(cel, "min-w-[110px]", e("sku") && "ring-2 ring-danger")} />
                          </td>
                          <td>
                            <input value={v.tamanho} onChange={(x) => mudaVar(i, { tamanho: x.target.value })} aria-label={`Tamanho da variação ${i + 1}`} className={cn(cel, "w-14")} placeholder="17" />
                          </td>
                          <td>
                            <span className="flex items-center gap-1.5">
                              <input type="color" value={v.corHex || "#1a1917"} onChange={(x) => mudaVar(i, { corHex: x.target.value })} aria-label={`Amostra de cor da variação ${i + 1}`} className="size-7 shrink-0 cursor-pointer rounded-md" />
                              <input value={v.cor} onChange={(x) => mudaVar(i, { cor: x.target.value })} aria-label={`Cor da variação ${i + 1}`} className={cn(cel, "min-w-[72px]")} placeholder="Preto" />
                            </span>
                          </td>
                          <td>
                            <input value={v.aro} onChange={(x) => mudaVar(i, { aro: x.target.value })} aria-label={`Aro da variação ${i + 1}`} className={cn(cel, "w-12")} placeholder="29" />
                          </td>
                          <td>
                            <input value={v.ean} onChange={(x) => mudaVar(i, { ean: x.target.value.replace(/\D/g, "") })} aria-label={`EAN da variação ${i + 1}`} aria-invalid={e("ean") ? true : undefined} title={e("ean")} inputMode="numeric" maxLength={14} className={cn(cel, "w-32", e("ean") && "ring-2 ring-danger")} />
                          </td>
                          <td className="text-right">
                            {doErp ? (
                              <span className="inline-flex items-center gap-1 font-bold tabular">
                                <Icon name="lock" className="size-3 text-faint" />
                                {v.estoque}
                              </span>
                            ) : (
                              <input
                                type="number"
                                min={0}
                                value={v.estoque}
                                onChange={(x) => mudaVar(i, { estoque: Math.max(0, Math.trunc(Number(x.target.value) || 0)) })}
                                aria-label={`Estoque da variação ${i + 1}`}
                                className={cn(cel, "w-16 text-right tabular", v.estoque === 0 && "text-danger")}
                              />
                            )}
                            {reservado > 0 && <span className="block text-xs text-muted tabular">{reservado} reservado{reservado > 1 ? "s" : ""}</span>}
                          </td>
                          <td>
                            <Interruptor ligado={v.ativo} onChange={(ativo) => mudaVar(i, { ativo })} rotulo={`Variação ${v.sku || i + 1} ativa`} />
                          </td>
                          <td>
                            {!doErp && (
                              <button
                                type="button"
                                onClick={() => muda("variacoes", f.variacoes.filter((_, j) => j !== i))}
                                disabled={v.estoque > 0 || reservado > 0}
                                title={v.estoque > 0 || reservado > 0 ? "Zere o estoque antes de remover (ou desative a variação)" : "Remover variação"}
                                className="grid size-9 place-items-center rounded-full hover:bg-white disabled:opacity-30"
                                aria-label={`Remover variação ${v.sku || i + 1}`}
                              >
                                <Icon name="close" className="size-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {f.variacoes.length === 0 && (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-muted">
                          Nenhuma variação. Toda bike, peça ou roupa vendida precisa de pelo menos uma (o SKU que vai no pedido).
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-muted">Reservado = em pedidos aguardando pagamento (sai do estoque disponível). Variação com estoque ou reserva não pode ser removida, só desativada.</p>
            </div>
          </Card>

          <Card titulo="Descrição">
            <div id="descricao" className="scroll-mt-28">
              <CampoPainel label="Descrição curta" value={f.descricaoCurta} onChange={(e) => muda("descricaoCurta", e.target.value)} erro={erro("descricaoCurta")} maxLength={300} dica="Aparece perto do preço e nos cards." />
              <label className="mt-4 block">
                <span className="mb-1.5 block text-sm font-medium text-ink-2">Descrição completa</span>
                <textarea value={f.descricao} onChange={(e) => muda("descricao", e.target.value)} className="campo h-44 w-full resize-y rounded-xl bg-white p-3 text-sm" />
                <span className={cn("text-xs", f.descricao.trim().length >= 150 ? "text-muted" : "text-warn")}>{f.descricao.trim().length} caracteres · bom a partir de 150</span>
              </label>
            </div>
          </Card>

          <Card
            titulo="Ficha técnica"
            ferramentas={
              <Botao tom="ghost" onClick={() => muda("ficha", [...f.ficha, { nome: "", valor: "" }])}>
                <Icon name="plus" className="size-4" /> Linha
              </Botao>
            }
          >
            <ul id="ficha" className="scroll-mt-28 space-y-2">
              {f.ficha.map((l, i) => (
                <li key={i} className="flex gap-2">
                  <input value={l.nome} onChange={(e) => muda("ficha", f.ficha.map((x, j) => (j === i ? { ...x, nome: e.target.value } : x)))} placeholder="Característica" aria-label={`Característica ${i + 1}`} maxLength={60} className="campo h-10 w-40 rounded-xl bg-white px-3 text-sm font-medium sm:w-52" />
                  <input value={l.valor} onChange={(e) => muda("ficha", f.ficha.map((x, j) => (j === i ? { ...x, valor: e.target.value } : x)))} placeholder="Valor" aria-label={`Valor de ${l.nome || `característica ${i + 1}`}`} maxLength={200} className="campo h-10 min-w-0 flex-1 rounded-xl bg-white px-3 text-sm" />
                  <button type="button" onClick={() => muda("ficha", f.ficha.filter((_, j) => j !== i))} className="grid size-10 place-items-center rounded-full hover:bg-white" aria-label={`Remover linha ${i + 1}`}>
                    <Icon name="close" className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">Linhas sem valor não são salvas. Quadro, aro, câmbio, freio e suspensão viram filtros na loja.</p>
          </Card>

          <Card titulo="Preço e parcelamento" ferramentas={doErp ? <Chip tom="info"><Icon name="sync" className="size-3" /> Preço vem da Bruning</Chip> : undefined}>
            <div id="preco" className="grid scroll-mt-28 gap-3 sm:grid-cols-3">
              <CampoPainel label="Preço de venda (R$)" value={t.preco} onChange={(e) => mudaT("preco", e.target.value)} readOnly={doErp} inputMode="decimal" placeholder={f.sobConsulta ? "Opcional" : "0,00"} erro={erro("precoCentavos")} />
              <CampoPainel label="Preço “de” (riscado)" value={t.precoDe} onChange={(e) => mudaT("precoDe", e.target.value)} inputMode="decimal" placeholder="Opcional" erro={erro("precoDeCentavos")} dica="Maior que o preço de venda." />
              <CampoPainel
                label="Máximo de parcelas"
                value={t.parcelas}
                onChange={(e) => mudaT("parcelas", e.target.value)}
                inputMode="numeric"
                placeholder={`${precos.herdada.maxParcelas}x (regra)`}
                erro={erro("limiteParcelas")}
                dica={`Vazio = segue a regra: ${precos.herdada.origemNome}`}
              />
              <div className="flex items-center justify-between gap-3 rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-black/5 sm:col-span-3">
                <span>
                  <span className="font-medium">Preço sob consulta</span>
                  <span className="block text-xs text-muted">A loja mostra “Consulte” e chama no WhatsApp, sem botão de comprar.</span>
                </span>
                <Interruptor ligado={f.sobConsulta} onChange={(v) => muda("sobConsulta", v)} rotulo="Preço sob consulta" />
              </div>
              {precos.promocao && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm sm:col-span-3">
                  <Icon name="tag" className="mt-0.5 size-4 shrink-0 text-red" />
                  <span>
                    Em promoção <strong>{precos.promocao.nome}</strong> até {precos.promocao.fim}: a loja mostra <strong className="tabular">{reais(precos.promocao.precoCentavos)}</strong>.{" "}
                    <Link href="/admin/precos" className="font-semibold underline">
                      Ver promoções
                    </Link>
                  </span>
                </div>
              )}
              <div className="rounded-xl bg-snow p-3 text-sm ring-1 ring-black/5 sm:col-span-3">
                <p className="text-xs text-muted">Na loja aparece</p>
                {f.sobConsulta ? (
                  <p className="font-semibold">Consulte o preço</p>
                ) : vitrine && parc ? (
                  <p className="font-semibold tabular">
                    {vitrine.de ? <span className="mr-1.5 font-normal text-muted line-through">{reais(vitrine.de)}</span> : null}
                    <span className={cn(emPromo && "text-red")}>{reais(vitrine.preco)}</span> · {parc.parcelas > 1 ? `até ${parc.parcelas}x de ${reais(parc.valor)}` : "à vista"} · {reais(precoAVista(vitrine.preco, precos.descontoPix))} no Pix
                  </p>
                ) : (
                  <p className="text-muted">Defina o preço</p>
                )}
                <p className="mt-1 text-xs text-muted">
                  Parcelas: {regraVale.origemNome} (até {regraVale.maxParcelas}x, parcela mínima {reais(regraVale.parcelaMinimaCentavos)}). Regras em <Link href="/admin/precos?aba=parcelamento" className="underline">Preços e parcelamento</Link>.
                </p>
              </div>
            </div>
          </Card>

          <Card titulo="Frete">
            <div id="frete" className="grid scroll-mt-28 gap-3 sm:grid-cols-5">
              <CampoPainel label="Peso (gramas)" value={t.peso} onChange={(e) => mudaT("peso", e.target.value)} inputMode="numeric" placeholder="16000" erro={erro("pesoGramas")}
                dica={meta?.pesoEstimado && t.peso === String(meta.pesoEstimado) ? "Estimado pela categoria. Digite o peso real." : undefined}
              />
              <CampoPainel label="Altura (cm)" value={t.altura} onChange={(e) => mudaT("altura", e.target.value)} inputMode="numeric" erro={erro("alturaCm")} />
              <CampoPainel label="Largura (cm)" value={t.largura} onChange={(e) => mudaT("largura", e.target.value)} inputMode="numeric" erro={erro("larguraCm")} />
              <CampoPainel label="Comprimento (cm)" value={t.comprimento} onChange={(e) => mudaT("comprimento", e.target.value)} inputMode="numeric" erro={erro("comprimentoCm")} />
              <CampoPainel label="Manuseio (dias)" value={t.manuseio} onChange={(e) => mudaT("manuseio", e.target.value)} inputMode="numeric" erro={erro("manuseioDias")} dica="Montagem e embalagem." />
            </div>
          </Card>

          <Card titulo="SEO">
            <div id="seo" className="grid scroll-mt-28 gap-3">
              <CampoPainel label="Título da página" value={f.seoTitulo} onChange={(e) => muda("seoTitulo", e.target.value)} placeholder={`${f.nome || "Nome do produto"} | ShopBike`} maxLength={70} erro={erro("seoTitulo")} dica={`${f.seoTitulo.length} de 60 caracteres recomendados · vazio usa o nome`} />
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-ink-2">Descrição para o Google</span>
                <textarea value={f.seoDescricao} onChange={(e) => muda("seoDescricao", e.target.value)} maxLength={170} className="campo h-20 w-full resize-none rounded-xl bg-white p-3 text-sm" />
                <span className="text-xs text-muted">{f.seoDescricao.length} de 160 caracteres</span>
              </label>
              <div className="rounded-xl bg-white p-4 ring-1 ring-black/5">
                <p className="text-xs text-muted">Prévia no Google</p>
                <p className="mt-1 text-xs text-ok">shopbike.com.br › p › {f.slug || "…"}</p>
                <p className="text-lg leading-snug text-google">{f.seoTitulo || `${f.nome || "Título do produto"} | ShopBike`}</p>
                <p className="line-clamp-2 text-sm text-muted">{f.seoDescricao || f.descricaoCurta || "Descrição…"}</p>
              </div>
            </div>
          </Card>

          {f.seminova && (
            <Card titulo="Seminova · laudo" tom="red">
              <div id="seminova" className="grid scroll-mt-28 gap-3 sm:grid-cols-2">
                <SelectPainel label="Estado" opcoes={[...ESTADOS_SEMINOVA]} value={f.seminova.estado} onChange={(e) => muda("seminova", { ...f.seminova!, estado: e.target.value as (typeof ESTADOS_SEMINOVA)[number] })} />
                <CampoPainel label="Ano do modelo" value={f.seminova.ano} onChange={(e) => muda("seminova", { ...f.seminova!, ano: e.target.value })} maxLength={10} />
                <label className="block sm:col-span-2">
                  <span className="mb-1.5 block text-sm font-medium text-ink-2">Laudo técnico da oficina</span>
                  <textarea value={f.seminova.laudo} onChange={(e) => muda("seminova", { ...f.seminova!, laudo: e.target.value })} maxLength={2000} className="campo h-24 w-full resize-none rounded-xl bg-white p-3 text-sm" />
                </label>
                <CampoPainel label="Revisado por" value={f.seminova.revisadoPor} onChange={(e) => muda("seminova", { ...f.seminova!, revisadoPor: e.target.value })} maxLength={80} />
                <CampoPainel label="Garantia da seminova" value={f.seminova.garantia} onChange={(e) => muda("seminova", { ...f.seminova!, garantia: e.target.value })} maxLength={60} placeholder="90 dias" />
              </div>
            </Card>
          )}

          {!novo && (
            <Card titulo="Histórico de alterações">
              <ol id="historico" className="scroll-mt-28 space-y-3 text-sm">
                {historico.map((h, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="w-28 shrink-0 text-xs text-muted tabular">{dataHora.format(new Date(h.quando))}</span>
                    <span>
                      <strong>{h.quem ?? "Sistema"}</strong> · {h.descricao}
                    </span>
                  </li>
                ))}
                {historico.length === 0 && <li className="text-muted">Nada registrado ainda.</li>}
              </ol>
              <p className="mt-3 text-xs text-muted">Últimas 30. O histórico completo fica em Auditoria.</p>
            </Card>
          )}
        </div>

        {/* Lateral */}
        <aside className="space-y-4 xl:sticky xl:top-[96px] xl:self-start">
          <Card titulo="Publicação">
            <SelectPainel
              label="Situação"
              opcoes={STATUS.map((s) => ({ valor: s, rotulo: ROTULO_STATUS[s] }))}
              value={f.status}
              onChange={(e) => muda("status", e.target.value as ProdutoEntrada["status"])}
              erro={erro("status")}
            />
            <p className="mt-2 flex items-center gap-1.5 text-sm">
              <span className={cn("size-2 rounded-full", f.status === "ativo" ? "bg-ok" : "bg-line-2")} />
              {f.status === "ativo" ? "Visível na loja e para a IA" : "Fora da loja"}
            </p>
            {f.status === "ativo" && falta.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-warn">
                {falta.map((x) => (
                  <li key={x} className="flex gap-1.5">
                    <Icon name="alert" className="mt-px size-3.5 shrink-0" /> {x}
                  </li>
                ))}
              </ul>
            )}
            <label className="mt-4 flex items-center justify-between text-sm">
              Seminova (com laudo)
              <Interruptor
                ligado={f.seminova !== null}
                onChange={(on) => muda("seminova", on ? (inicial.seminova ?? { estado: "Muito bom", laudo: "", ano: "", revisadoPor: "", garantia: "90 dias" }) : null)}
                rotulo="Seminova"
              />
            </label>
          </Card>

          <Card titulo="Categorias">
            {erro("categorias") && <p className="mb-2 text-sm font-medium text-danger">{erro("categorias")}</p>}
            {categorias.length === 0 ? (
              <p className="text-sm text-muted">
                Nenhuma categoria criada. <Link href="/admin/categorias" className="font-semibold text-ink underline">Criar categorias</Link>
              </p>
            ) : (
              <ul className="max-h-72 space-y-0.5 overflow-y-auto pr-1 text-sm">
                {categorias.map((c) => {
                  const marcada = temCategoria(c.id);
                  const principal = f.categorias.find((x) => x.id === c.id)?.principal;
                  return (
                    <li key={c.id} className="flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-white/70">
                      <input
                        type="checkbox"
                        id={`cat-${c.id}`}
                        checked={marcada}
                        onChange={(e) =>
                          muda(
                            "categorias",
                            e.target.checked ? [...f.categorias, { id: c.id, principal: f.categorias.length === 0 }] : f.categorias.filter((x) => x.id !== c.id),
                          )
                        }
                        className="size-4 cursor-pointer"
                      />
                      <label htmlFor={`cat-${c.id}`} className={cn("flex-1 cursor-pointer", !c.ativo && "text-muted")}>
                        {c.nome}
                        {!c.ativo && " (inativa)"}
                      </label>
                      {marcada &&
                        (principal ? (
                          <Chip tom="ink">principal</Chip>
                        ) : (
                          <button type="button" onClick={() => muda("categorias", f.categorias.map((x) => ({ ...x, principal: x.id === c.id })))} className="text-xs font-semibold text-muted hover:text-ink">
                            tornar principal
                          </button>
                        ))}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-2 text-xs text-muted">A principal define a trilha (breadcrumb) e o endereço canônico.</p>
          </Card>

          <Card titulo="Etiquetas e tags">
            <p className="mb-2 text-sm font-medium">Selos</p>
            <div className="flex flex-wrap gap-1.5">
              {SELOS.map((s) => {
                const on = f.selos.includes(s);
                return (
                  <button
                    type="button"
                    key={s}
                    aria-pressed={on}
                    onClick={() => muda("selos", on ? f.selos.filter((x) => x !== s) : [...f.selos, s])}
                    className={cn("rounded-full px-2.5 py-1 text-xs font-semibold ring-1", on ? "bg-ink text-white ring-ink" : "bg-white ring-black/10")}
                  >
                    {s}
                  </button>
                );
              })}
            </div>
            <div className="mt-4">
              <CampoPainel label="Tags (separadas por vírgula)" value={t.tags} onChange={(e) => mudaT("tags", e.target.value)} placeholder="aro-29, trilha" erro={erro("tags")} dica="Usadas em promoções e na busca." />
            </div>
          </Card>

          <Card titulo="Qualidade do cadastro">
            <div className="flex items-center gap-3">
              <span className={cn("grid size-14 place-items-center rounded-full text-lg font-bold tabular", nota >= 80 ? "bg-ok-50 text-ok" : nota >= 50 ? "bg-warn-50 text-warn" : "bg-danger-50 text-danger")}>{nota}</span>
              <p className="text-sm text-muted">Cadastro completo vende mais e aparece melhor no Google.</p>
            </div>
            <ul className="mt-3 space-y-1.5 text-sm">
              {checklist.map(([ok, txt]) => (
                <li key={txt} className="flex items-center gap-2">
                  <Icon name={ok ? "check" : "alert"} className={cn("size-4", ok ? "text-ok" : "text-danger")} />
                  {txt}
                </li>
              ))}
            </ul>
          </Card>
        </aside>
      </div>

      {alterado && (
        <div role="region" aria-label="Alterações não salvas" className="rise fixed bottom-24 left-1/2 z-50 flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-2 rounded-full bg-ink py-2 pr-2 pl-5 text-sm text-white shadow-[0_12px_32px_-12px_rgb(26_25_23/0.5)] md:bottom-6">
          <Icon name="alert" className="size-4 shrink-0 text-warn-400" />
          <strong className="mr-2 font-semibold whitespace-nowrap">Alterações não salvas</strong>
          <button type="button" onClick={descartar} disabled={pendente} className="h-9 rounded-full px-3 font-semibold text-white ring-1 ring-white/25 hover:bg-white/10">
            Descartar
          </button>
          <button type="button" onClick={salvar} disabled={pendente} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3.5 font-semibold text-ink hover:bg-snow">
            <Icon name="check" className="size-4" /> {pendente ? "Salvando…" : "Salvar"}
          </button>
        </div>
      )}
      {aviso}
    </>
  );
}
