"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { cn, numero } from "@/lib/format";
import * as acoes from "@/modules/catalogo/acoes";
import { gerarSlug, SELOS } from "@/modules/catalogo/regras";
import { MAX_BYTES, TIPOS_ACEITOS, urlMidia } from "@/modules/midia";
import { Icon } from "@/ui/icons";
import { Abas, Interruptor, useAviso } from "@/ui/painel/controles";
import { Botao, CampoPainel, Card, Chip, SelectPainel } from "@/ui/painel/ui";

type Cat = { id: string; nome: string; slug: string; paiId: string | null; ordem: number; ativo: boolean; noMenu: boolean; descricao: string | null; seoTitulo: string | null; seoDescricao: string | null; imagemId: string | null; produtos: number };
type Marca = { id: string; nome: string; slug: string; ativo: boolean; produtos: number };
type Contagem = { nome: string; produtos: number }[];

const abas = ["Categorias", "Marcas", "Tabelas de tamanho", "Etiquetas e tags"] as const;

export function Categorias({ categorias, marcas, selos, tags }: { categorias: Cat[]; marcas: Marca[]; selos: Contagem; tags: Contagem }) {
  const [aba, setAba] = useState<(typeof abas)[number]>("Categorias");
  return (
    <>
      <div className="mb-4">
        <Abas abas={abas} ativa={aba} onChange={setAba} />
      </div>
      {aba === "Categorias" && <Arvore categorias={categorias} />}
      {aba === "Marcas" && <Marcas marcas={marcas} />}
      {aba === "Tabelas de tamanho" && <Tabelas />}
      {aba === "Etiquetas e tags" && <Etiquetas selos={selos} tags={tags} />}
    </>
  );
}

/* ---------------------------------------------------------------- árvore */

type Form = { id?: string; nome: string; slug: string; paiId: string | null; ativo: boolean; noMenu: boolean; descricao: string; seoTitulo: string; seoDescricao: string };
const formDe = (c: Cat): Form => ({ id: c.id, nome: c.nome, slug: c.slug, paiId: c.paiId, ativo: c.ativo, noMenu: c.noMenu, descricao: c.descricao ?? "", seoTitulo: c.seoTitulo ?? "", seoDescricao: c.seoDescricao ?? "" });
const formNovo = (paiId: string | null): Form => ({ nome: "", slug: "", paiId, ativo: true, noMenu: true, descricao: "", seoTitulo: "", seoDescricao: "" });

/** Imagem da categoria (bloco "categorias com imagem" da home). Grava na hora. */
function ImagemCategoria({ categoria, avisar, aoMudar }: { categoria: Cat; avisar: (t: string) => void; aoMudar: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const enviar = async (a: File | undefined) => {
    if (!a) return;
    if (a.size > MAX_BYTES) return setErro(`Imagem acima de ${MAX_BYTES / 1024 / 1024} MB.`);
    setOcupado(true);
    setErro("");
    const dados = new FormData();
    dados.set("arquivo", a);
    try {
      const r = await acoes.enviarImagemCategoria(categoria.id, dados);
      if (r.ok) {
        avisar(r.avisos[0] ?? "Imagem da categoria salva");
        aoMudar();
      } else setErro(r.erro);
    } catch {
      setErro("Falha no envio (conexão ou arquivo grande demais).");
    }
    setOcupado(false);
  };
  const remover = async () => {
    if (!window.confirm("Tirar a imagem desta categoria?")) return;
    setOcupado(true);
    const r = await acoes.removerImagemCategoria(categoria.id);
    setOcupado(false);
    if (r.ok) {
      avisar("Imagem removida");
      aoMudar();
    } else setErro(r.erro);
  };
  return (
    <div>
      <span className="mb-1.5 block text-sm font-medium text-ink-2">Imagem (vitrine da home)</span>
      <div className="flex items-center gap-3">
        <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-snow ring-1 ring-black/5">
          {categoria.imagemId ? (
            // eslint-disable-next-line @next/next/no-img-element -- versão já gerada no envio
            <img src={urlMidia(categoria.imagemId, 160)} alt={`Imagem da categoria ${categoria.nome}`} className="size-full object-cover" />
          ) : (
            <Icon name="imagem" className="size-5 text-faint" />
          )}
        </span>
        <Botao tom="ghost" tamanho="card" onClick={() => input.current?.click()} disabled={ocupado}>
          {ocupado ? "Enviando…" : categoria.imagemId ? "Trocar" : "Enviar imagem"}
        </Botao>
        {categoria.imagemId && (
          <Botao tom="ghost" tamanho="card" className="text-danger" onClick={remover} disabled={ocupado}>
            Remover
          </Botao>
        )}
        <input ref={input} type="file" accept={TIPOS_ACEITOS} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { enviar(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {erro && <p role="alert" className="mt-1 text-xs font-medium text-danger">{erro}</p>}
    </div>
  );
}

function Arvore({ categorias }: { categorias: Cat[] }) {
  const router = useRouter();
  const { avisar, aviso } = useAviso();
  const [pendente, iniciar] = useTransition();
  const filhas = (pai: string | null) => categorias.filter((c) => c.paiId === pai);
  const [form, setForm] = useState<Form | null>(() => (categorias[0] ? formDe(categorias[0]) : formNovo(null)));
  const [slugManual, setSlugManual] = useState(true);
  const [fechadas, setFechadas] = useState<string[]>([]);
  const [menu, setMenu] = useState<string | null>(null);
  const [excluir, setExcluir] = useState(false);
  const [erro, setErro] = useState("");

  const atual = form?.id ? categorias.find((c) => c.id === form.id) : undefined;
  const muda = (v: Partial<Form>) => setForm((f) => (f ? { ...f, ...v } : f));
  const caminho = (id: string | null): string => {
    const c = categorias.find((x) => x.id === id);
    return c ? (c.paiId ? `${caminho(c.paiId)} › ${c.nome}` : c.nome) : "";
  };
  // a categoria não pode ir para dentro dela mesma nem de uma descendente
  const descendentes = (id: string): string[] => filhas(id).flatMap((c) => [c.id, ...descendentes(c.id)]);
  const proibidas = form?.id ? [form.id, ...descendentes(form.id)] : [];

  const selecionar = (c: Cat) => {
    setForm(formDe(c));
    setSlugManual(true);
    setErro("");
  };
  const nova = (paiId: string | null) => {
    setForm(formNovo(paiId));
    setSlugManual(false);
    setErro("");
  };

  const salvar = () =>
    form &&
    iniciar(async () => {
      const r = await acoes.salvarCategoria(form);
      if (!r.ok) {
        setErro(r.erro);
        return;
      }
      setErro("");
      setForm((f) => (f ? { ...f, id: r.id, slug: f.slug || gerarSlug(f.nome) } : f));
      setSlugManual(true);
      avisar(form.id ? "Categoria salva · registrada na auditoria" : "Categoria criada");
      router.refresh();
    });

  const mover = (id: string, d: -1 | 1) =>
    iniciar(async () => {
      setMenu(null);
      await acoes.moverCategoria(id, d);
      router.refresh();
    });

  const confirmarExclusao = () =>
    atual &&
    iniciar(async () => {
      const r = await acoes.excluirCategoria(atual.id);
      setExcluir(false);
      if (!r.ok) {
        avisar(r.erro);
        return;
      }
      avisar(`${atual.nome} excluída`);
      nova(null);
      router.refresh();
    });

  const ramo = (pai: string | null, nivel: number): React.ReactNode => {
    const lista = filhas(pai);
    if (!lista.length) return null;
    return (
      <ul className={cn(nivel > 0 && "ml-5 border-l border-black/10 pl-2")}>
        {lista.map((c, i) => {
          const temFilhas = filhas(c.id).length > 0;
          const aberta = !fechadas.includes(c.id);
          const ativa = form?.id === c.id;
          return (
            <li key={c.id}>
              <div className="relative flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setFechadas(aberta ? [...fechadas, c.id] : fechadas.filter((x) => x !== c.id))}
                  className={cn("grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-snow", !temFilhas && "invisible")}
                  aria-label={aberta ? `Recolher ${c.nome}` : `Abrir ${c.nome}`}
                  aria-expanded={aberta}
                >
                  <Icon name="chevronDown" className={cn("size-4 transition", !aberta && "-rotate-90")} />
                </button>
                {/* seleção no padrão do sistema: branco, borda 2px e barra à esquerda */}
                <button
                  type="button"
                  onClick={() => selecionar(c)}
                  aria-current={ativa ? "true" : undefined}
                  className={cn(
                    "flex min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-tile)] px-3 py-2 text-left text-sm",
                    ativa ? "border-2 border-ink bg-white px-[10px] py-[6px] shadow-[inset_3px_0_0_var(--color-ink)]" : "border border-transparent hover:bg-snow",
                  )}
                >
                  <span className={cn(nivel === 0 ? "font-bold" : "font-semibold", !c.ativo && "text-muted line-through")}>{c.nome}</span>
                  {!c.noMenu && c.ativo && <span className="text-xs text-faint">fora do menu</span>}
                  <span className="ml-auto text-xs text-muted tabular">{plural(c.produtos)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMenu(menu === c.id ? null : c.id)}
                  aria-haspopup="menu"
                  aria-expanded={menu === c.id}
                  aria-label={`Mais ações para ${c.nome}`}
                  className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-snow hover:text-ink"
                >
                  ⋯
                </button>
                {menu === c.id && (
                  <ul role="menu" className="glass-strong rise absolute top-[calc(100%+4px)] right-0 z-20 w-56 rounded-[var(--radius-tile)] p-1.5 text-sm">
                    <li>
                      <button role="menuitem" disabled={i === 0 || pendente} onClick={() => mover(c.id, -1)} className="w-full rounded-lg px-3 py-2 text-left hover:bg-snow disabled:text-faint">
                        Mover para cima
                      </button>
                    </li>
                    <li>
                      <button role="menuitem" disabled={i === lista.length - 1 || pendente} onClick={() => mover(c.id, 1)} className="w-full rounded-lg px-3 py-2 text-left hover:bg-snow disabled:text-faint">
                        Mover para baixo
                      </button>
                    </li>
                    <li>
                      <button
                        role="menuitem"
                        onClick={() => {
                          setMenu(null);
                          nova(c.id);
                        }}
                        className="w-full rounded-lg px-3 py-2 text-left hover:bg-snow"
                      >
                        Nova subcategoria
                      </button>
                    </li>
                  </ul>
                )}
              </div>
              {aberta && ramo(c.id, nivel + 1)}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
      <Card
        titulo="Árvore"
        ferramentas={
          <Botao tom="ink" onClick={() => nova(null)}>
            <Icon name="plus" className="size-4" /> Categoria
          </Botao>
        }
      >
        {categorias.length ? ramo(null, 0) : <p className="py-8 text-center text-sm text-muted">Nenhuma categoria ainda. Crie a primeira ao lado.</p>}
        <p className="mt-3 text-xs text-muted">Use o menu ⋯ para mudar a ordem; para mudar de lugar, troque a categoria pai. A ordem vale para o menu da loja.</p>
      </Card>

      {form && (
        <Card titulo={form.id ? (atual?.nome ?? form.nome) : form.paiId ? `Nova subcategoria de ${caminho(form.paiId)}` : "Nova categoria"} className="xl:sticky xl:top-[88px] xl:self-start">
          <div className="space-y-3">
            <CampoPainel
              label="Nome"
              value={form.nome}
              maxLength={80}
              onChange={(e) => muda({ nome: e.target.value, ...(slugManual ? {} : { slug: gerarSlug(e.target.value) }) })}
            />
            <CampoPainel
              label="Endereço (slug)"
              value={form.slug}
              onChange={(e) => {
                setSlugManual(true);
                muda({ slug: e.target.value.toLowerCase() });
              }}
              dica={`shopbike.com.br/c/${form.slug || "…"}${form.id ? " · mudar cria redirecionamento 301" : ""}`}
            />
            <SelectPainel
              label="Categoria pai"
              opcoes={[
                { valor: "", rotulo: "Nenhuma (categoria principal)" },
                ...categorias.filter((c) => !proibidas.includes(c.id)).map((c) => ({ valor: c.id, rotulo: caminho(c.id) })).sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt-BR")),
              ]}
              value={form.paiId ?? ""}
              onChange={(e) => muda({ paiId: e.target.value || null })}
            />
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-ink-2">Texto da categoria (aparece no topo da página)</span>
              <textarea value={form.descricao} onChange={(e) => muda({ descricao: e.target.value })} maxLength={2000} className="campo h-20 w-full resize-none rounded-xl bg-white p-3 text-sm" />
            </label>
            <CampoPainel label="Título SEO" value={form.seoTitulo} onChange={(e) => muda({ seoTitulo: e.target.value })} maxLength={70} placeholder={`${form.nome || "Categoria"} | ShopBike`} />
            <CampoPainel label="Descrição para o Google" value={form.seoDescricao} onChange={(e) => muda({ seoDescricao: e.target.value })} maxLength={170} dica={`${form.seoDescricao.length} de 160`} />
            <div className="flex items-center justify-between text-sm">
              Ativa (página no ar) <Interruptor ligado={form.ativo} onChange={(ativo) => muda({ ativo })} rotulo="Categoria ativa" />
            </div>
            <div className="flex items-center justify-between text-sm">
              Mostrar no menu da loja <Interruptor ligado={form.noMenu} onChange={(noMenu) => muda({ noMenu })} rotulo="Mostrar no menu" />
            </div>
            {form.id && atual && <ImagemCategoria categoria={atual} avisar={avisar} aoMudar={() => router.refresh()} />}
            {erro && (
              <p role="alert" className="rounded-xl bg-danger-50 px-3 py-2 text-sm font-medium text-danger">
                {erro}
              </p>
            )}
          </div>
          {/* destrutivo à esquerda, 24px, salvar à direita */}
          <div className="mt-5 flex items-center">
            {form.id && (
              <Botao tom="ghost" className="mr-6 text-danger ring-danger/40 hover:bg-danger-50" onClick={() => setExcluir(true)} disabled={pendente}>
                Excluir
              </Botao>
            )}
            <Botao tom="ink" className="ml-auto" onClick={salvar} disabled={pendente}>
              {pendente ? "Salvando…" : form.id ? "Salvar" : "Criar categoria"}
            </Botao>
          </div>
        </Card>
      )}

      {excluir && atual && (
        <div className="fixed inset-0 z-[60] grid place-items-center p-4" role="alertdialog" aria-modal aria-labelledby="titulo-excluir-cat">
          <button className="absolute inset-0 bg-ink/30 backdrop-blur-[2px]" aria-label="Fechar" onClick={() => setExcluir(false)} />
          <div className="rise relative w-full max-w-md rounded-[var(--radius-card)] bg-paper p-5 shadow-[var(--shadow-pop)]">
            <h2 id="titulo-excluir-cat" className="text-lg font-bold">
              Excluir a categoria {atual.nome}?
            </h2>
            <p className="mt-1 text-sm text-muted">
              {atual.produtos > 0 || filhas(atual.id).length > 0
                ? `Ela tem ${plural(atual.produtos)}${filhas(atual.id).length ? ` e ${filhas(atual.id).length} subcategoria(s)` : ""}. Mova os produtos e as subcategorias antes de excluir; ou só desative a categoria.`
                : "A categoria está vazia. O endereço dela deixa de existir."}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Botao tom="ghost" onClick={() => setExcluir(false)}>
                Voltar
              </Botao>
              <Botao tom="perigo" disabled={pendente || atual.produtos > 0 || filhas(atual.id).length > 0} onClick={confirmarExclusao}>
                Excluir
              </Botao>
            </div>
          </div>
        </div>
      )}
      {aviso}
    </div>
  );
}

const plural = (n: number) => `${numero(n)} ${n === 1 ? "produto" : "produtos"}`;

/* ---------------------------------------------------------------- marcas */

function Marcas({ marcas }: { marcas: Marca[] }) {
  const router = useRouter();
  const { avisar, aviso } = useAviso();
  const [pendente, iniciar] = useTransition();
  const [nova, setNova] = useState("");
  const [editando, setEditando] = useState<{ id: string; nome: string } | null>(null);

  const salvar = (m: { id?: string; nome: string; ativo: boolean }, depois?: () => void) =>
    iniciar(async () => {
      const r = await acoes.salvarMarca(m);
      if (!r.ok) return avisar(r.erro);
      depois?.();
      avisar(m.id ? "Marca salva" : `Marca ${m.nome.trim()} criada`);
      router.refresh();
    });

  const excluir = (m: Marca) =>
    iniciar(async () => {
      const r = await acoes.excluirMarca(m.id);
      avisar(r.ok ? `${m.nome} excluída` : r.erro);
      if (r.ok) router.refresh();
    });

  return (
    <Card titulo="Marcas" className="overflow-hidden">
      <form
        className="mb-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (nova.trim()) salvar({ nome: nova, ativo: true }, () => setNova(""));
        }}
      >
        <input value={nova} onChange={(e) => setNova(e.target.value)} placeholder="Nome da nova marca" aria-label="Nome da nova marca" maxLength={60} className="campo h-10 min-w-0 flex-1 rounded-xl bg-white px-3 text-sm" />
        <Botao tom="ink" type="submit" disabled={pendente || !nova.trim()}>
          <Icon name="plus" className="size-4" /> Marca
        </Botao>
      </form>
      <div className="-mx-4 overflow-x-auto">
        <table className="tabela min-w-[640px]">
          <thead>
            <tr>
              <th>Marca</th>
              <th className="text-right">Produtos</th>
              <th>Página da marca</th>
              <th>Ativa</th>
              <th className="w-32" />
            </tr>
          </thead>
          <tbody>
            {marcas.map((m) => (
              <tr key={m.id}>
                <td>
                  {editando?.id === m.id ? (
                    <form
                      className="flex gap-1.5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        salvar({ id: m.id, nome: editando.nome, ativo: m.ativo }, () => setEditando(null));
                      }}
                    >
                      <input autoFocus value={editando.nome} onChange={(e) => setEditando({ id: m.id, nome: e.target.value })} aria-label="Nome da marca" maxLength={60} className="campo h-9 min-w-0 flex-1 rounded-lg px-2 text-sm" />
                      <Botao tom="ink" tamanho="card" type="submit" disabled={pendente}>
                        Salvar
                      </Botao>
                    </form>
                  ) : (
                    <span className="flex items-center gap-3">
                      <span className="grid size-9 place-items-center rounded-xl bg-white text-xs font-bold ring-1 ring-black/5">{m.nome.slice(0, 2).toUpperCase()}</span>
                      <span className={cn("font-semibold", !m.ativo && "text-muted")}>{m.nome}</span>
                    </span>
                  )}
                </td>
                <td className="text-right tabular">{numero(m.produtos)}</td>
                <td className="text-sm text-muted">/marca/{m.slug}</td>
                <td>
                  <Interruptor ligado={m.ativo} onChange={(ativo) => salvar({ id: m.id, nome: m.nome, ativo })} rotulo={`Marca ${m.nome} ativa`} />
                </td>
                <td className="text-right whitespace-nowrap">
                  <button type="button" onClick={() => setEditando({ id: m.id, nome: m.nome })} className="rounded-full px-2.5 py-1 text-xs font-semibold text-muted hover:bg-snow hover:text-ink">
                    Renomear
                  </button>
                  <button
                    type="button"
                    onClick={() => excluir(m)}
                    disabled={pendente || m.produtos > 0}
                    title={m.produtos > 0 ? "Troque a marca dos produtos antes" : undefined}
                    className="rounded-full px-2.5 py-1 text-xs font-semibold text-danger hover:bg-danger-50 disabled:text-faint disabled:hover:bg-transparent"
                  >
                    Excluir
                  </button>
                </td>
              </tr>
            ))}
            {marcas.length === 0 && (
              <tr>
                <td colSpan={5} className="py-8 text-center text-muted">
                  Nenhuma marca cadastrada. As marcas da Bruning entram sozinhas pela integração.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {aviso}
    </Card>
  );
}

/* ---------------------------------------------------------------- tabelas (fixas por enquanto) */

function Tabelas() {
  const tabelas = [
    { nome: "Quadro MTB (15 a 21)", linhas: [["15 / S", "1,55 a 1,65 m", "68 a 74 cm"], ["17 / M", "1,65 a 1,75 m", "74 a 80 cm"], ["19 / L", "1,75 a 1,85 m", "80 a 86 cm"], ["21 / XL", "1,85 a 1,95 m", "86 a 92 cm"]] },
    { nome: "Quadro speed (50 a 58)", linhas: [["50", "1,58 a 1,68 m", "72 a 77 cm"], ["54", "1,70 a 1,78 m", "78 a 83 cm"], ["58", "1,82 a 1,92 m", "85 a 90 cm"]] },
    { nome: "Vestuário P a GG", linhas: [["P", "Tórax 88–94", "Cintura 74–80"], ["M", "Tórax 94–100", "Cintura 80–86"], ["G", "Tórax 100–106", "Cintura 86–92"], ["GG", "Tórax 106–112", "Cintura 92–98"]] },
  ];
  return (
    <>
      <p className="mb-4 text-sm text-muted">As tabelas são fixas nesta versão e escolhidas no cadastro do produto. A edição pelo painel entra junto com a vitrine nova.</p>
      <div className="grid gap-4 xl:grid-cols-3">
        {tabelas.map((t) => (
          <Card key={t.nome} titulo={t.nome}>
            <table className="w-full overflow-hidden rounded-xl text-sm ring-1 ring-black/5">
              <tbody className="divide-y divide-black/5 bg-white">
                {t.linhas.map((l) => (
                  <tr key={l[0]}>
                    {l.map((c, i) => (
                      <td key={c} className={cn("px-3 py-2 tabular", i === 0 && "font-bold")}>
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ))}
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- selos e tags (contagem real) */

function Etiquetas({ selos, tags }: { selos: Contagem; tags: Contagem }) {
  const usoDoSelo = (s: string) => selos.find((x) => x.nome === s)?.produtos ?? 0;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card titulo="Selos (aparecem na foto)">
        <ul className="space-y-2">
          {SELOS.map((s) => (
            <li key={s} className="tile flex items-center gap-3 p-3">
              <Chip tom={s === "Promoção" ? "ink" : "neutro"}>{s}</Chip>
              <span className="flex-1 text-sm text-muted">Marcado no cadastro do produto</span>
              <span className="text-sm font-semibold tabular">{plural(usoDoSelo(s))}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Card titulo="Tags (filtros e campanhas)">
        {tags.length ? (
          <div className="flex flex-wrap gap-2">
            {tags.map((t) => (
              <span key={t.nome} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-sm ring-1 ring-black/10">
                #{t.nome} <span className="text-xs text-muted tabular">{t.produtos}</span>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted">Nenhuma tag em uso ainda.</p>
        )}
        <p className="mt-4 text-sm text-muted">Tags não aparecem para o cliente. Servem para promoção em massa, vitrines automáticas e busca. Adicione no cadastro do produto.</p>
      </Card>
    </div>
  );
}
