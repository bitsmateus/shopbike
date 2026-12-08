"use client";

import "./editor.css";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  duplicarBloco,
  inserirBloco,
  moverBloco,
  moverPara,
  novoBloco,
  removerBloco,
  sitePadrao,
  FONTES,
  type Dispositivo,
  type Pagina,
  type QualquerBloco,
  type Site,
  type TipoBloco,
} from "@/modules/vitrine";
import { TIPOS_ACEITOS } from "@/modules/midia";
import { descartarRascunho, enviarImagem, publicarSite, salvarRascunho } from "@/modules/vitrine/acoes";
import { incluirInstitucionais, institucionaisFaltando } from "@/modules/vitrine/institucionais";
import { Icon, type IconName } from "@/ui/icons";
import type { VitrinesLoja } from "@/modules/loja";
import { BlocoSite, CabecalhoSite, RodapeSite, ROTULO_BLOCO, varsDoSite, type ModoEditor } from "@/ui/loja/blocos/site";
import { CAMPOS, CAMPOS_CABECALHO, CAMPOS_RODAPE, GRUPOS, type Campo } from "./campos";

/* ---------- utilitários ---------- */

const LARGURA: Record<Dispositivo, number> = { d: 1440, t: 820, m: 390 };
const NOME_DISP: Record<Dispositivo, string> = { d: "Computador", t: "Tablet", m: "Celular" };
const ICONE_TIPO: Record<TipoBloco, IconName> = {
  avisos: "bell",
  banner: "imagem",
  beneficios: "truck",
  categorias: "box",
  produtos: "tag",
  marcasDestaque: "star",
  outrasCategorias: "filter",
  institucional: "store",
  marcas: "star",
  cadastro: "mail",
  bannersDuplos: "imagem",
  contador: "clock",
  texto: "doc",
  video: "eye",
  perguntas: "info",
  espaco: "minus",
};

type Raiz = "props" | "estilo" | "bloco" | "cabecalho" | "rodape" | "pagina" | "estilos";
type Obj = Record<string, unknown>;

const clonar = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const hora = () => new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const fmt = (s: string) => (s ? new Date(s).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "") : "");

function lerCaminho(o: unknown, caminho: string): unknown {
  return caminho.split(".").reduce<unknown>((a, k) => (a == null ? a : (a as Obj)[k]), o);
}
function gravarCaminho(o: unknown, caminho: string, v: unknown) {
  const k = caminho.split(".");
  let a = o as Obj;
  for (let i = 0; i < k.length - 1; i++) a = a[k[i]] as Obj;
  a[k[k.length - 1]] = v;
}

function raizDe(s: Site, raiz: Raiz, pagina: string, bloco: string | null): unknown {
  if (raiz === "cabecalho") return s.cabecalho;
  if (raiz === "rodape") return s.rodape;
  if (raiz === "estilos") return s.estilos;
  if (raiz === "pagina") return s.paginas[pagina];
  const b = s.paginas[pagina].blocos.find((x) => x.id === bloco);
  if (!b) return undefined;
  return raiz === "props" ? b.props : raiz === "estilo" ? b.estilo : b;
}

function resumo(b: QualquerBloco): string {
  switch (b.tipo) {
    case "banner":
      return b.props.slides.map((s) => `${s.linha1} ${s.destaque}`).join(" · ");
    case "institucional":
      return `${b.props.titulo} ${b.props.tituloDestaque}`;
    case "produtos":
      return `${b.props.titulo || "Sem título"} · ${FONTES[b.props.fonte]}`;
    case "marcasDestaque":
      return b.props.itens.map((x) => x.nome).join(", ");
    case "avisos":
      return b.props.texto;
    case "espaco":
      return `${b.props.altura} px`;
    case "video":
      return b.props.legenda;
    case "beneficios":
      return b.props.itens.map((x) => x.titulo).join(", ");
    default:
      return "titulo" in b.props ? String(b.props.titulo) : "";
  }
}

type Entrada = { json: string; rotulo: string; hora: string; pagina: string };

/* ---------- componente principal ---------- */

export function EditorVisual({ inicial, publicado, revisao, paginaInicial, vitrines }: { inicial: Site; publicado: Site; revisao: number; paginaInicial: string; vitrines: VitrinesLoja }) {
  const [site, setSite] = useState<Site>(inicial);
  // revisão do rascunho no banco: vai em cada gravação; se outra aba gravou antes, o servidor recusa
  const revisaoRef = useRef(revisao);
  const [travado, setTravado] = useState<string | null>(null);
  // gravações uma de cada vez (o salvamento automático e o publicar não disputam a mesma revisão)
  const fila = useRef<Promise<unknown>>(Promise.resolve());
  const emFila = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const p = fila.current.then(fn, fn);
    fila.current = p.catch(() => {});
    return p;
  }, []);
  const siteRef = useRef(site);
  const [pagina, setPagina] = useState(inicial.paginas[paginaInicial] ? paginaInicial : "inicial");
  const [disp, setDisp] = useState<Dispositivo>("d");
  const [sel, setSel] = useState<string | null>(() => inicial.paginas[paginaInicial]?.blocos[0]?.id ?? null);
  const [abaE, setAbaE] = useState<"add" | "estrutura" | "paginas" | "estilos" | "historico">("add");
  const [abaD, setAbaD] = useState<"conteudo" | "estilo" | "avancado">("conteudo");
  const [slide, setSlide] = useState<Record<string, number>>({});
  const [previa, setPrevia] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [gaveta, setGaveta] = useState<"" | "l" | "r">("");
  const [rev, setRev] = useState(0);
  const [hist, setHist] = useState<{ pilha: Entrada[]; i: number }>(() => ({ pilha: [{ json: JSON.stringify(inicial), rotulo: "Rascunho aberto", hora: hora(), pagina: paginaInicial }], i: 0 }));
  const [publicadoJson, setPublicadoJson] = useState(() => JSON.stringify(publicado));
  const [salvo, setSalvo] = useState<{ estado: "ok" | "salvando" | "erro"; msg: string }>({ estado: "ok", msg: "Rascunho salvo" });
  const [modal, setModal] = useState<null | "publicar" | "agendar" | "nova">(null);
  const [aviso, setAviso] = useState<{ msg: string; desfazer?: boolean } | null>(null);
  const [ins, setIns] = useState<number | null>(null);

  const wrapRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const histTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const histRotulo = useRef("");
  const arrasto = useRef<{ add?: TipoBloco; mover?: string } | null>(null);
  const editando = useRef(false);
  const [escala, setEscala] = useState(1);

  const pag = site.paginas[pagina];
  const blocoSel = pag.blocos.find((b) => b.id === sel);

  /* ----- histórico ----- */
  const empilhar = useCallback(
    (s: Site, rotulo: string) => {
      setHist((h) => {
        const pilha = h.pilha.slice(0, h.i + 1);
        pilha.push({ json: JSON.stringify(s), rotulo, hora: hora(), pagina });
        const corte = Math.max(0, pilha.length - 100);
        return { pilha: pilha.slice(corte), i: pilha.length - 1 - corte };
      });
    },
    [pagina],
  );
  const descarregar = useCallback(() => {
    if (histTimer.current) {
      clearTimeout(histTimer.current);
      histTimer.current = null;
      empilhar(siteRef.current, histRotulo.current);
    }
  }, [empilhar]);

  /** Aplica uma mudança no site. `junto` agrupa digitação no mesmo passo do histórico. */
  const mudar = useCallback(
    (fn: (s: Site) => void, rotulo: string, junto = false) => {
      const n = clonar(siteRef.current);
      fn(n);
      siteRef.current = n;
      setSite(n);
      if (junto) {
        if (histTimer.current) clearTimeout(histTimer.current);
        histRotulo.current = rotulo;
        histTimer.current = setTimeout(() => {
          histTimer.current = null;
          empilhar(siteRef.current, rotulo);
        }, 700);
      } else {
        descarregar();
        empilhar(n, rotulo);
      }
    },
    [descarregar, empilhar],
  );

  const irPara = useCallback((i: number, pilha: Entrada[]) => {
    const s = JSON.parse(pilha[i].json) as Site;
    siteRef.current = s;
    setSite(s);
    setHist({ pilha, i });
    setRev((r) => r + 1);
  }, []);
  const desfazer = useCallback(() => {
    descarregar();
    setHist((h) => {
      if (h.i <= 0) return h;
      const s = JSON.parse(h.pilha[h.i - 1].json) as Site;
      siteRef.current = s;
      setSite(s);
      setRev((r) => r + 1);
      return { ...h, i: h.i - 1 };
    });
  }, [descarregar]);
  const refazer = useCallback(() => {
    setHist((h) => {
      if (h.i >= h.pilha.length - 1) return h;
      const s = JSON.parse(h.pilha[h.i + 1].json) as Site;
      siteRef.current = s;
      setSite(s);
      setRev((r) => r + 1);
      return { ...h, i: h.i + 1 };
    });
  }, []);

  /* ----- salvamento automático do rascunho ----- */
  const primeiro = useRef(true);
  useEffect(() => {
    if (primeiro.current) {
      primeiro.current = false;
      return;
    }
    if (travado) return;
    const t = setTimeout(async () => {
      setSalvo({ estado: "salvando", msg: "Salvando…" });
      try {
        const r = await emFila(() => salvarRascunho(site, revisaoRef.current));
        if (r.ok) {
          revisaoRef.current = r.revisao;
          setSalvo({ estado: "ok", msg: `Rascunho salvo às ${hora()}` });
        } else if (r.conflito) {
          setTravado(r.erro);
          setSalvo({ estado: "erro", msg: "Não salvou: a vitrine mudou em outra aba" });
        } else setSalvo({ estado: "erro", msg: `Não salvou: ${r.erro}` });
      } catch {
        setSalvo({ estado: "erro", msg: "Sem conexão: o rascunho não foi salvo" });
      }
    }, 900);
    return () => clearTimeout(t);
  }, [site, travado, emFila]);

  /* ----- escala do canvas ----- */
  const ajustar = useCallback(() => {
    const w = wrapRef.current,
      f = frameRef.current,
      st = stageRef.current;
    if (!w || !f || !st) return;
    const L = LARGURA[disp];
    const e = Math.min(1, (w.clientWidth - 48) / L);
    st.style.width = `${L * e}px`;
    st.style.height = `${f.offsetHeight * e}px`;
    setEscala(e);
  }, [disp]);
  useLayoutEffect(() => {
    ajustar();
    const ro = new ResizeObserver(ajustar);
    if (wrapRef.current) ro.observe(wrapRef.current);
    if (frameRef.current) ro.observe(frameRef.current);
    return () => ro.disconnect();
  }, [ajustar]);

  const avisar = useCallback((msg: string, desfazer = false) => setAviso({ msg, desfazer }), []);
  const faltando = useMemo(() => institucionaisFaltando(site).length, [site]);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 4500);
    return () => clearTimeout(t);
  }, [aviso]);

  /* ----- ações de bloco ----- */
  const selecionar = (id: string | null) => {
    setSel(id);
    setAbaD("conteudo");
  };
  const acaoBloco = useCallback(
    (acao: string, id: string) => {
      const b = siteRef.current.paginas[pagina].blocos.find((x) => x.id === id);
      if (!b) return;
      const nome = ROTULO_BLOCO[b.tipo];
      if (acao === "up" || acao === "down") mudar((s) => (s.paginas[pagina].blocos = moverBloco(s.paginas[pagina].blocos, id, acao === "up" ? -1 : 1)), `Movido: ${nome}`);
      else if (acao === "dup") {
        let novo: string | undefined;
        mudar((s) => {
          const r = duplicarBloco(s.paginas[pagina].blocos, id);
          s.paginas[pagina].blocos = r.blocos;
          novo = r.novo;
        }, `Duplicado: ${nome}`);
        if (novo) setSel(novo);
      } else if (acao === "hide") mudar((s) => {
        const x = s.paginas[pagina].blocos.find((y) => y.id === id)!;
        x.visivel[disp] = !x.visivel[disp];
      }, `Visibilidade no ${NOME_DISP[disp].toLowerCase()}: ${nome}`);
      else if (acao === "del") {
        mudar((s) => (s.paginas[pagina].blocos = removerBloco(s.paginas[pagina].blocos, id)), `Excluído: ${nome}`);
        setSel(null);
        avisar("Bloco excluído", true);
      }
    },
    [mudar, pagina, disp, avisar],
  );

  const inserir = useCallback(
    (tipo: TipoBloco, posicao?: number) => {
      const b = novoBloco(tipo) as QualquerBloco;
      mudar((s) => {
        const lista = s.paginas[pagina].blocos;
        const i = posicao ?? (sel ? lista.findIndex((x) => x.id === sel) + 1 : lista.length);
        s.paginas[pagina].blocos = inserirBloco(lista, b, i <= 0 && posicao === undefined ? lista.length : i);
      }, `Bloco adicionado: ${ROTULO_BLOCO[tipo]}`);
      setSel(b.id);
      setAbaD("conteudo");
      setGaveta("");
      requestAnimationFrame(() => frameRef.current?.querySelector(`[data-bloco="${b.id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    },
    [mudar, pagina, sel],
  );

  const alterar = useCallback(
    (raiz: Raiz, caminho: string, valor: unknown, rotulo: string, junto = true) => {
      mudar((s) => {
        const alvo = raizDe(s, raiz, pagina, sel);
        if (alvo) gravarCaminho(alvo, caminho, valor);
      }, rotulo, junto);
    },
    [mudar, pagina, sel],
  );

  /* ----- edição direto na página ----- */
  const editarTexto = useCallback(
    (el: HTMLElement, alvo: string, x?: number, y?: number) => {
      const campo = el.dataset.f!;
      const raiz: Raiz = alvo === "cabecalho" ? "cabecalho" : alvo === "rodape" ? "rodape" : "props";
      editando.current = true;
      el.setAttribute("contenteditable", "plaintext-only");
      if (el.contentEditable !== "plaintext-only") el.setAttribute("contenteditable", "true");
      el.focus();
      // cursor onde a pessoa clicou (como no Elementor); sem posição, seleciona o texto todo
      const r = x !== undefined && y !== undefined && document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
      const faixa = r && el.contains(r.startContainer) ? r : document.createRange();
      if (faixa !== r) faixa.selectNodeContents(el);
      const s = window.getSelection();
      s?.removeAllRanges();
      s?.addRange(faixa);
      const espelho = () => document.querySelector<HTMLInputElement>(`[data-campo="${raiz}:${campo}"]`);
      const onInput = () => {
        const inp = espelho();
        if (inp) inp.value = el.innerText;
      };
      const onKey = (e: KeyboardEvent) => {
        if ((e.key === "Enter" && !el.dataset.area) || e.key === "Escape") {
          e.preventDefault();
          el.blur();
        }
      };
      const onPaste = (e: ClipboardEvent) => {
        e.preventDefault();
        document.execCommand("insertText", false, e.clipboardData?.getData("text/plain") ?? "");
      };
      const fim = () => {
        el.removeEventListener("input", onInput);
        el.removeEventListener("keydown", onKey);
        el.removeEventListener("paste", onPaste);
        el.removeEventListener("blur", fim);
        el.removeAttribute("contenteditable");
        editando.current = false;
        const valor = el.innerText.replace(/\n$/, "");
        const antes = lerCaminho(raizDe(siteRef.current, raiz, pagina, alvo), campo);
        if (valor !== antes) {
          mudar((n) => {
            const o = raizDe(n, raiz, pagina, alvo);
            if (o) gravarCaminho(o, campo, valor);
          }, "Texto editado na página");
        }
        setRev((x) => x + 1); // remonta o canvas com o texto vindo do estado
      };
      el.addEventListener("input", onInput);
      el.addEventListener("keydown", onKey);
      el.addEventListener("paste", onPaste);
      el.addEventListener("blur", fim);
    },
    [mudar, pagina],
  );

  const cliqueCanvas = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest("[contenteditable]")) return;
    e.preventDefault();
    if (previa) return;
    if (t.closest("[data-add-zona]")) {
      setAbaE("add");
      setGaveta("l");
      avisar("Escolha um bloco na biblioteca à esquerda");
      return;
    }
    const blk = t.closest<HTMLElement>("[data-bloco]");
    if (!blk) return;
    const id = blk.dataset.bloco!;
    const ac = t.closest<HTMLElement>("[data-act]");
    if (ac) return acaoBloco(ac.dataset.act!, id);
    const nav = t.closest<HTMLElement>("[data-nav]");
    if (nav) {
      const b = pag.blocos.find((x) => x.id === id);
      if (b?.tipo === "banner") {
        const n = b.props.slides.length;
        const i = ((slide[id] ?? 0) + Number(nav.dataset.nav) + n) % n;
        setSlide({ ...slide, [id]: i });
        setAberto(`slides.${i}`);
      }
      setSel(id);
      return;
    }
    const f = t.closest<HTMLElement>("[data-f]");
    const m = f && /^(\w+)\.(\d+)\./.exec(f.dataset.f!);
    if (sel !== id) {
      selecionar(id);
      setAberto(m ? `${m[1]}.${m[2]}` : null);
      return;
    }
    if (f) {
      if (m) setAberto(`${m[1]}.${m[2]}`);
      editarTexto(f, id, e.clientX, e.clientY);
    }
  };

  /* ----- arrastar e soltar ----- */
  const indiceSoltar = (y: number) => {
    const els = Array.from(frameRef.current?.querySelectorAll<HTMLElement>("[data-bloco]:not([data-global])") ?? []);
    const topo = stageRef.current!.getBoundingClientRect().top;
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) return { i, y: r.top - topo };
    }
    const ult = els.at(-1);
    return { i: els.length, y: (ult ? ult.getBoundingClientRect().bottom : topo) - topo };
  };
  const onDragOver = (e: React.DragEvent) => {
    if (!arrasto.current) return;
    e.preventDefault();
    setIns(indiceSoltar(e.clientY).y);
  };
  const onDrop = (e: React.DragEvent) => {
    const a = arrasto.current;
    if (!a) return;
    e.preventDefault();
    setIns(null);
    const { i } = indiceSoltar(e.clientY);
    if (a.add) inserir(a.add, i);
    else if (a.mover) mudar((s) => (s.paginas[pagina].blocos = moverPara(s.paginas[pagina].blocos, a.mover!, i)), "Bloco reordenado");
    arrasto.current = null;
  };

  /* ----- atalhos de teclado ----- */
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (modal) {
        if (e.key === "Escape") setModal(null);
        return;
      }
      const digitando = editando.current || /INPUT|TEXTAREA|SELECT/.test((document.activeElement as HTMLElement)?.tagName ?? "");
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z" && !digitando) {
        e.preventDefault();
        if (e.shiftKey) refazer();
        else desfazer();
        return;
      }
      if (mod && e.key.toLowerCase() === "y" && !digitando) {
        e.preventDefault();
        refazer();
        return;
      }
      if (digitando || previa || !sel || sel === "cabecalho" || sel === "rodape") return;
      if (e.key === "Delete") {
        e.preventDefault();
        acaoBloco("del", sel);
      } else if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        acaoBloco("dup", sel);
      } else if (e.key === "Escape") setSel(null);
      else if (e.altKey && e.key === "ArrowUp") {
        e.preventDefault();
        acaoBloco("up", sel);
      } else if (e.altKey && e.key === "ArrowDown") {
        e.preventDefault();
        acaoBloco("down", sel);
      }
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [modal, previa, sel, acaoBloco, desfazer, refazer]);

  /* ----- publicar ----- */
  const pendente = JSON.stringify(site) !== publicadoJson;
  const alteracoes = useMemo(() => {
    const pub = hist.pilha.findLastIndex((h, i) => i <= hist.i && h.json === publicadoJson);
    return hist.pilha.slice(pub + 1, hist.i + 1).map((h) => h.rotulo);
  }, [hist, publicadoJson]);

  const publicar = async (ajuste?: (p: Pagina) => void, msg = "Publicado. A loja já mostra a nova versão.") => {
    descarregar();
    const n = clonar(siteRef.current);
    const p = n.paginas[pagina];
    if (ajuste) ajuste(p);
    else if (p.status === "rascunho") p.status = "publicada";
    const r = await emFila(() => publicarSite(n, revisaoRef.current));
    if (!r.ok) {
      if (r.conflito) {
        setTravado(r.erro);
        return setModal(null);
      }
      return avisar(`Não publicou: ${r.erro}`);
    }
    revisaoRef.current = r.revisao;
    siteRef.current = n;
    setSite(n);
    empilhar(n, ajuste ? `Agendado: ${p.nome}` : `Publicado: ${p.nome}`);
    setPublicadoJson(JSON.stringify(n));
    setModal(null);
    avisar(msg);
  };

  const editorInfo: ModoEditor = { dispositivo: disp, selecionado: sel, slide, previa };
  const vars = varsDoSite(site.estilos);

  return (
    <div className={`ev${previa ? " previa" : ""}${gaveta ? ` show-${gaveta}` : ""}`}>
      {travado && (
        <div className="ev-trava" role="alert">
          <p>
            <strong>Suas mudanças desta aba não foram salvas.</strong> {travado}
          </p>
          <button className="ev-btn pri" onClick={() => window.location.reload()}>
            Recarregar
          </button>
        </div>
      )}
      {/* barra superior */}
      <header className="ev-top">
        <button className="ev-ibtn ev-mtog" onClick={() => setGaveta(gaveta === "l" ? "" : "l")} aria-label="Abrir biblioteca">
          <Icon name="plus" />
        </button>
        {!previa && (
          <>
            <Link className="ev-back" href="/admin/vitrine">
              <Icon name="chevronLeft" className="ev-ic" />
              <span className="ev-hide-n">Vitrine da loja</span>
            </Link>
            <select
              className="ev-pgsel"
              aria-label="Página em edição"
              value={pagina}
              onChange={(e) => {
                descarregar();
                setPagina(e.target.value);
                setSel(null);
                wrapRef.current?.scrollTo({ top: 0 });
              }}
            >
              {Object.entries(site.paginas).map(([k, p]) => (
                <option key={k} value={k}>
                  {p.nome}
                </option>
              ))}
            </select>
          </>
        )}
        <div className="ev-sp" />
        <div className="ev-grp">
          <div className="ev-seg" role="group" aria-label="Tamanho da tela">
            {(["d", "t", "m"] as const).map((d) => (
              <button key={d} aria-pressed={disp === d} onClick={() => setDisp(d)} aria-label={NOME_DISP[d]} title={NOME_DISP[d]}>
                {NOME_DISP[d]}
              </button>
            ))}
          </div>
          <span className="ev-devw">
            {LARGURA[disp]} px{escala < 1 ? ` · ${Math.round(escala * 100)}%` : ""}
          </span>
        </div>
        <div className="ev-sp" />
        {previa ? (
          <button className="ev-btn pri" onClick={() => setPrevia(false)}>
            Voltar a editar
          </button>
        ) : (
          <div className="ev-grp">
            <button className="ev-ibtn" onClick={desfazer} disabled={hist.i <= 0} aria-label="Desfazer (Ctrl+Z)" title="Desfazer (Ctrl+Z)">
              <Icon name="devolver" />
            </button>
            <button className="ev-ibtn" onClick={refazer} disabled={hist.i >= hist.pilha.length - 1} aria-label="Refazer (Ctrl+Shift+Z)" title="Refazer (Ctrl+Shift+Z)">
              <Icon name="devolver" style={{ transform: "scaleX(-1)" }} />
            </button>
            <div className="ev-status" aria-live="polite">
              {pendente ? (
                <>
                  <span className={`ev-dot${salvo.estado === "erro" ? " err" : ""}`} />
                  <b>
                    {alteracoes.length || 1} alteraç{alteracoes.length > 1 ? "ões" : "ão"} não publicada{alteracoes.length > 1 ? "s" : ""}
                  </b>
                  <br />
                  {salvo.msg}
                </>
              ) : (
                <>
                  <span className="ev-dot ok" />
                  <b>Tudo publicado</b>
                  <br />
                  {salvo.msg}
                </>
              )}
            </div>
            <button
              className="ev-btn"
              onClick={() => {
                setPrevia(true);
                setSel(null);
              }}
            >
              <Icon name="eye" className="ev-ic" />
              <span className="ev-hide-n">Pré-visualizar</span>
            </button>
            <a className="ev-btn ev-hide-n" href={pag.slug} target="_blank" rel="noreferrer" title="Abre a versão publicada">
              Ver na loja
            </a>
            <button className="ev-btn ev-hide-n" onClick={() => setModal("agendar")}>
              <Icon name="calendar" className="ev-ic" />
              Agendar
            </button>
            <button className="ev-btn pri" onClick={() => setModal("publicar")}>
              Publicar
            </button>
          </div>
        )}
        <button className="ev-ibtn ev-mtog" onClick={() => setGaveta(gaveta === "r" ? "" : "r")} aria-label="Abrir propriedades">
          <Icon name="gear" />
        </button>
      </header>

      <div className="ev-main">
        {/* ----- painel esquerdo ----- */}
        <aside className="ev-panel ev-left" aria-label="Biblioteca e estrutura">
          <div className="ev-tabs" role="tablist">
            {(
              [
                ["add", "Adicionar", "plus"],
                ["estrutura", "Estrutura", "filter"],
                ["paginas", "Páginas", "doc"],
                ["estilos", "Estilos", "gear"],
                ["historico", "Histórico", "clock"],
              ] as const
            ).map(([k, l, ic]) => (
              <button key={k} role="tab" aria-selected={abaE === k} onClick={() => setAbaE(k)}>
                <Icon name={ic} className="ev-ic" />
                {l}
              </button>
            ))}
          </div>
          <div className="ev-body">
            {abaE === "add" && (
              <>
                <input className="ev-search" placeholder="Buscar bloco" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar bloco" />
                {GRUPOS.map((g) => {
                  const tipos = g.tipos.filter((t) => ROTULO_BLOCO[t].toLowerCase().includes(busca.toLowerCase()));
                  if (!tipos.length) return null;
                  return (
                    <div key={g.titulo}>
                      <div className="ev-sub">{g.titulo}</div>
                      <div className="ev-lib">
                        {tipos.map((t) => (
                          <button
                            key={t}
                            className="ev-tile"
                            draggable
                            onDragStart={(e) => {
                              arrasto.current = { add: t };
                              e.dataTransfer.setData("text/plain", t);
                              e.dataTransfer.effectAllowed = "copy";
                            }}
                            onDragEnd={() => {
                              arrasto.current = null;
                              setIns(null);
                            }}
                            onClick={() => inserir(t)}
                          >
                            <Icon name={ICONE_TIPO[t]} className="ev-ic" />
                            {ROTULO_BLOCO[t]}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
                <p className="ev-hint">Arraste para a página ou clique para inserir abaixo do bloco selecionado.</p>
              </>
            )}

            {abaE === "estrutura" && (
              <>
                <p className="ev-h">{pag.nome}</p>
                <ul className="ev-tree">
                  <li className={`fixo${sel === "cabecalho" ? " on" : ""}`} onClick={() => selecionar("cabecalho")}>
                    <span className="nm">
                      Cabeçalho<small>{site.cabecalho.menu.length} itens no menu</small>
                    </span>
                    <span className="ev-tag g">Global</span>
                  </li>
                  {pag.blocos.map((b) => {
                    const off = (["d", "t", "m"] as const).filter((k) => !b.visivel[k]);
                    return (
                      <li
                        key={b.id}
                        draggable
                        className={sel === b.id ? "on" : ""}
                        onClick={() => {
                          selecionar(b.id);
                          frameRef.current?.querySelector(`[data-bloco="${b.id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
                        }}
                        onDragStart={(e) => {
                          arrasto.current = { mover: b.id };
                          e.dataTransfer.setData("text/plain", b.id);
                        }}
                        onDragOver={(e) => {
                          if (arrasto.current?.mover) {
                            e.preventDefault();
                            e.currentTarget.classList.add("drop");
                          }
                        }}
                        onDragLeave={(e) => e.currentTarget.classList.remove("drop")}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.currentTarget.classList.remove("drop");
                          const id = arrasto.current?.mover;
                          arrasto.current = null;
                          if (!id || id === b.id) return;
                          mudar((s) => {
                            const l = s.paginas[pagina].blocos;
                            s.paginas[pagina].blocos = moverPara(l, id, l.findIndex((x) => x.id === b.id));
                          }, "Bloco reordenado");
                        }}
                      >
                        <Icon name="menu" className="ev-ic" style={{ color: "var(--color-faint)" }} />
                        <span className="nm">
                          {ROTULO_BLOCO[b.tipo]}
                          <small>{resumo(b)}</small>
                        </span>
                        {b.agenda.ativa && <span className="ev-tag w">Agendado</span>}
                        {off.length > 0 && <span className="ev-tag g">Oculto {off.map((k) => NOME_DISP[k][0]).join("")}</span>}
                      </li>
                    );
                  })}
                  <li className={`fixo${sel === "rodape" ? " on" : ""}`} onClick={() => selecionar("rodape")}>
                    <span className="nm">
                      Rodapé<small>{site.rodape.colunas.length} colunas de links</small>
                    </span>
                    <span className="ev-tag g">Global</span>
                  </li>
                </ul>
                <p className="ev-hint">Arraste para reordenar. Cabeçalho e rodapé são iguais em todas as páginas.</p>
              </>
            )}

            {abaE === "paginas" && (
              <>
                {Object.entries(site.paginas).map(([k, p]) => (
                  <button
                    key={k}
                    className={`ev-card${k === pagina ? " on" : ""}`}
                    onClick={() => {
                      descarregar();
                      setPagina(k);
                      setSel(null);
                    }}
                  >
                    <b>{p.nome}</b>
                    <span>{p.slug} · </span>
                    {p.status === "publicada" ? <span className="ev-tag o">Publicada</span> : p.status === "agendada" ? <span className="ev-tag w">Agendada {fmt(p.publicarEm)}</span> : <span className="ev-tag g">Rascunho</span>}
                    {p.substituiInicial && p.publicarEm && (
                      <span style={{ display: "block", marginTop: 4 }}>
                        Vira a página inicial de {fmt(p.publicarEm)} a {fmt(p.tirarEm)}
                      </span>
                    )}
                  </button>
                ))}
                <button className="ev-btn add" onClick={() => setModal("nova")}>
                  <Icon name="plus" className="ev-ic" />
                  Nova página
                </button>
                {faltando > 0 && (
                  <>
                    <button
                      className="ev-btn add"
                      style={{ marginTop: 8 }}
                      onClick={() => {
                        const r = incluirInstitucionais(siteRef.current);
                        mudar((s) => {
                          s.paginas = r.site.paginas;
                          s.rodape = r.site.rodape;
                        }, `${r.incluidas.length} páginas institucionais incluídas`);
                        avisar(`${r.incluidas.length} páginas incluídas${r.linksLigados ? ` e ${r.linksLigados} links do rodapé ligados` : ""}. Revise e publique para irem ao ar.`);
                      }}
                    >
                      <Icon name="plus" className="ev-ic" />
                      Incluir páginas institucionais ({faltando})
                    </button>
                    <p className="ev-hint">Políticas, regulamentos, contato e vitrines com os mesmos endereços da loja de hoje, para os links antigos (301) caírem na página certa.</p>
                  </>
                )}
                <p className="ev-hint">Um hotsite pode substituir a página inicial num período (ex.: virada da Black Friday à meia-noite).</p>
              </>
            )}

            {abaE === "estilos" && <EstilosGlobaisPainel site={site} alterar={alterar} />}

            {abaE === "historico" && (
              <>
                <p className="ev-h">Histórico</p>
                <p className="ev-hint" style={{ margin: "-4px 0 10px" }}>
                  Clique para voltar a qualquer ponto. Voltar também vira um passo, então nada se perde.
                </p>
                <ul className="ev-hist">
                  {hist.pilha
                    .map((h, i) => ({ h, i }))
                    .reverse()
                    .map(({ h, i }) => (
                      <li key={i} className={i === hist.i ? "on" : ""}>
                        <button
                          onClick={() => {
                            if (i === hist.i) return;
                            descarregar();
                            const pilha = [...hist.pilha.slice(0, hist.i + 1), { ...h, rotulo: `Voltou para: ${h.rotulo}`, hora: hora() }];
                            irPara(pilha.length - 1, pilha);
                          }}
                        >
                          <time>{h.hora}</time>
                          <span>{h.rotulo}</span>
                        </button>
                      </li>
                    ))}
                </ul>
                <div className="ev-sub">Rascunho</div>
                <button
                  className="ev-btn add"
                  disabled={!pendente}
                  onClick={async () => {
                    const { site: s, revisao: rev } = await emFila(() => descartarRascunho());
                    revisaoRef.current = rev;
                    setTravado(null);
                    const pilha = [...hist.pilha.slice(0, hist.i + 1), { json: JSON.stringify(s), rotulo: "Rascunho descartado (voltou ao publicado)", hora: hora(), pagina }];
                    irPara(pilha.length - 1, pilha);
                  }}
                >
                  Descartar rascunho e voltar ao publicado
                </button>
                <button
                  className="ev-btn add"
                  style={{ marginTop: 8 }}
                  onClick={() => {
                    const s = sitePadrao();
                    const pilha = [...hist.pilha.slice(0, hist.i + 1), { json: JSON.stringify(s), rotulo: "Modelo da loja atual restaurado", hora: hora(), pagina: "inicial" }];
                    setPagina("inicial");
                    setSel(null);
                    irPara(pilha.length - 1, pilha);
                  }}
                >
                  Restaurar o modelo da loja atual
                </button>
              </>
            )}
          </div>
        </aside>

        {/* ----- canvas ----- */}
        <main
          className="ev-wrap"
          ref={wrapRef}
          onDragOver={onDragOver}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setIns(null);
          }}
          onDrop={onDrop}
        >
          <div className="ev-stage" ref={stageRef}>
            <div
              ref={frameRef}
              className={`ev-frame sb-site${previa ? " previa" : ""}`}
              style={{ ...vars, width: LARGURA[disp], transform: `scale(${escala})` }}
              onClick={cliqueCanvas}
            >
              <div key={rev} style={{ display: "contents" }}>
              <section className={`blk${sel === "cabecalho" ? " is-sel" : ""}`} data-bloco="cabecalho" data-global="1">
                <CabecalhoSite c={site.cabecalho} editor={editorInfo} />
                {!previa && <div className="lab">Cabeçalho · global</div>}
              </section>
              {pag.blocos.map((b) => (
                <BlocoSite key={b.id} b={b} estilos={site.estilos} editor={editorInfo} vitrines={vitrines} />
              ))}
              {!previa && (
                <button className="ev-add" data-add-zona="1">
                  + Arraste um bloco da biblioteca para cá ou clique para adicionar
                </button>
              )}
              <section className={`blk${sel === "rodape" ? " is-sel" : ""}`} data-bloco="rodape" data-global="1">
                <RodapeSite r={site.rodape} editor={editorInfo} />
                {!previa && <div className="lab">Rodapé · global</div>}
              </section>
              </div>
            </div>
            {ins !== null && <div className="ev-ins" style={{ top: ins - 2 }} />}
          </div>
        </main>

        {/* ----- painel direito ----- */}
        <aside className="ev-panel ev-right" aria-label="Propriedades">
          {sel === "cabecalho" || sel === "rodape" ? (
            <>
              <div className="ev-phead">
                <Icon name={sel === "cabecalho" ? "menu" : "doc"} className="ev-ic" />
                <b>{sel === "cabecalho" ? "Cabeçalho" : "Rodapé"}</b>
                <span className="ev-tag g">Global</span>
                <button className="ev-mini" onClick={() => setSel(null)} aria-label="Fechar">
                  <Icon name="close" className="ev-ic" />
                </button>
              </div>
              <div className="ev-body">
                <div className="ev-note w">Bloco global: o que mudar aqui muda em todas as páginas.</div>
                <Campos campos={sel === "cabecalho" ? CAMPOS_CABECALHO : CAMPOS_RODAPE} raiz={sel} obj={sel === "cabecalho" ? site.cabecalho : site.rodape} alterar={alterar} aberto={aberto} setAberto={setAberto} avisar={avisar} />
              </div>
            </>
          ) : blocoSel ? (
            <>
              <div className="ev-phead">
                <Icon name={ICONE_TIPO[blocoSel.tipo]} className="ev-ic" />
                <b>{ROTULO_BLOCO[blocoSel.tipo]}</b>
                <button className="ev-mini" onClick={() => setSel(null)} aria-label="Fechar">
                  <Icon name="close" className="ev-ic" />
                </button>
              </div>
              <div className="ev-tabs r" role="tablist">
                {(
                  [
                    ["conteudo", "Conteúdo"],
                    ["estilo", "Estilo"],
                    ["avancado", "Avançado"],
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} role="tab" aria-selected={abaD === k} onClick={() => setAbaD(k)}>
                    {l}
                  </button>
                ))}
              </div>
              <div className="ev-body">
                {abaD === "conteudo" && (
                  <>
                    {blocoSel.tipo === "produtos" && <div className="ev-note">Fotos, nomes e preços vêm do Catálogo. Parcelas e cores ficam em Estilos.</div>}
                    <Campos
                      campos={CAMPOS[blocoSel.tipo]}
                      raiz="props"
                      obj={blocoSel.props as unknown as Obj}
                      alterar={alterar}
                      aberto={aberto}
                      setAberto={(v) => {
                        setAberto(v);
                        const m = v && /^slides\.(\d+)$/.exec(v);
                        if (m) setSlide({ ...slide, [blocoSel.id]: Number(m[1]) });
                      }}
                      avisar={avisar}
                    />
                  </>
                )}
                {abaD === "estilo" && (
                  <>
                    <CampoUnico campo={{ k: "fundo", l: "Fundo da seção", t: "color" }} raiz="estilo" caminho="fundo" valor={blocoSel.estilo.fundo} alterar={alterar} avisar={avisar} />
                    <CampoUnico campo={{ k: "espacoAcima", l: "Espaço acima", t: "range", min: 0, max: 120, step: 2, u: " px" }} raiz="estilo" caminho="espacoAcima" valor={blocoSel.estilo.espacoAcima} alterar={alterar} avisar={avisar} />
                    <CampoUnico campo={{ k: "espacoAbaixo", l: "Espaço abaixo", t: "range", min: 0, max: 120, step: 2, u: " px" }} raiz="estilo" caminho="espacoAbaixo" valor={blocoSel.estilo.espacoAbaixo} alterar={alterar} avisar={avisar} />
                    <CampoUnico campo={{ k: "centralizar", l: "Centralizar textos", t: "toggle" }} raiz="estilo" caminho="centralizar" valor={!!blocoSel.estilo.centralizar} alterar={alterar} avisar={avisar} />
                    <p className="ev-hint">Use &quot;transparent&quot; no fundo para seguir a cor da página.</p>
                  </>
                )}
                {abaD === "avancado" && (
                  <>
                    <div className="ev-fld">
                      <div className="lbl">Mostrar em</div>
                      <div className="ev-dev3">
                        {(["d", "t", "m"] as const).map((k) => (
                          <button key={k} aria-pressed={blocoSel.visivel[k]} onClick={() => alterar("bloco", `visivel.${k}`, !blocoSel.visivel[k], `Visibilidade: ${ROTULO_BLOCO[blocoSel.tipo]}`, false)}>
                            {NOME_DISP[k]}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="ev-sub">Agendamento</div>
                    <CampoUnico campo={{ k: "ativa", l: "Mostrar só num período", t: "toggle" }} raiz="bloco" caminho="agenda.ativa" valor={blocoSel.agenda.ativa} alterar={alterar} avisar={avisar} />
                    {blocoSel.agenda.ativa && (
                      <div className="ev-row2">
                        <CampoUnico campo={{ k: "de", l: "De", t: "datetime" }} raiz="bloco" caminho="agenda.de" valor={blocoSel.agenda.de} alterar={alterar} avisar={avisar} />
                        <CampoUnico campo={{ k: "ate", l: "Até", t: "datetime" }} raiz="bloco" caminho="agenda.ate" valor={blocoSel.agenda.ate} alterar={alterar} avisar={avisar} />
                      </div>
                    )}
                    <div className="ev-sub">Identificação</div>
                    <CampoUnico campo={{ k: "ancora", l: "Âncora (para links #)", t: "text" }} raiz="bloco" caminho="ancora" valor={blocoSel.ancora ?? ""} alterar={alterar} avisar={avisar} />
                  </>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="ev-phead">
                <Icon name="doc" className="ev-ic" />
                <b>Página</b>
              </div>
              <div className="ev-body">
                <div className="ev-note">Clique em qualquer parte da loja para editar. Clique de novo num texto para escrever direto nele.</div>
                <CampoUnico campo={{ k: "nome", l: "Nome da página", t: "text" }} raiz="pagina" caminho="nome" valor={pag.nome} alterar={alterar} avisar={avisar} />
                {pagina !== "inicial" && <CampoUnico campo={{ k: "slug", l: "Endereço (ex.: /black-friday)", t: "text" }} raiz="pagina" caminho="slug" valor={pag.slug} alterar={alterar} avisar={avisar} />}
                <div className="ev-sub">Google</div>
                <CampoUnico campo={{ k: "seoTitulo", l: "Título da página", t: "text" }} raiz="pagina" caminho="seoTitulo" valor={pag.seoTitulo} alterar={alterar} avisar={avisar} />
                <CampoUnico campo={{ k: "seoDescricao", l: "Descrição", t: "area" }} raiz="pagina" caminho="seoDescricao" valor={pag.seoDescricao} alterar={alterar} avisar={avisar} />
                <div className="ev-google">
                  <i>shopbike.com.br{pag.slug}</i>
                  <b>{pag.seoTitulo}</b>
                  {pag.seoDescricao}
                </div>
                {pagina !== "inicial" && (
                  <>
                    <div className="ev-sub">Página inicial temporária</div>
                    <CampoUnico campo={{ k: "substituiInicial", l: "Substituir a página inicial no período", t: "toggle" }} raiz="pagina" caminho="substituiInicial" valor={pag.substituiInicial} alterar={alterar} avisar={avisar} />
                    <p className="ev-hint">O período é o do botão Agendar.</p>
                  </>
                )}
              </div>
            </>
          )}
        </aside>
      </div>

      {/* ----- janelas ----- */}
      {modal && (
        <div className="ev-ov" onClick={(e) => e.target === e.currentTarget && setModal(null)}>
          <div className="ev-mdl" role="dialog" aria-modal="true">
            {modal === "publicar" && (
              <>
                <h3>Publicar o site</h3>
                <p style={{ margin: "0 0 10px", color: "var(--color-muted)" }}>{pendente ? `Estas alterações vão para a loja (a página "${pag.nome}" fica publicada):` : "Nenhuma alteração desde a última publicação."}</p>
                {pendente && (
                  <ul style={{ margin: 0, paddingLeft: 18, color: "var(--color-muted)", maxHeight: 180, overflow: "auto" }}>
                    {alteracoes
                      .slice(-8)
                      .reverse()
                      .map((l, i) => (
                        <li key={i}>{l}</li>
                      ))}
                    {alteracoes.length > 8 && <li>e mais {alteracoes.length - 8}</li>}
                  </ul>
                )}
                <div className="ev-note" style={{ marginTop: 12 }}>
                  A versão anterior fica guardada (últimas 20 publicações).
                </div>
                <div className="acts">
                  <button className="ev-btn" onClick={() => setModal(null)}>
                    Cancelar
                  </button>
                  <button className="ev-btn pri" disabled={!pendente && pag.status !== "rascunho"} onClick={() => publicar()} autoFocus>
                    Publicar agora
                  </button>
                </div>
              </>
            )}
            {modal === "agendar" && <Agendar pag={pag} ehInicial={pagina === "inicial"} fechar={() => setModal(null)} confirmar={(de, ate, sub) => publicar((p) => Object.assign(p, { status: "agendada", publicarEm: de, tirarEm: ate, substituiInicial: sub }), `Agendado para ${fmt(de)}.`)} />}
            {modal === "nova" && (
              <NovaPagina
                existentes={Object.values(site.paginas).map((p) => p.slug)}
                fechar={() => setModal(null)}
                criar={(chave, p) => {
                  mudar((s) => (s.paginas[chave] = p), `Página criada: ${p.nome}`);
                  setPagina(chave);
                  setSel(null);
                  setModal(null);
                }}
              />
            )}
          </div>
        </div>
      )}
      {aviso && (
        <div className="ev-toast" role="status">
          {aviso.msg}
          {aviso.desfazer && (
            <button
              onClick={() => {
                desfazer();
                setAviso(null);
              }}
            >
              Desfazer
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- formulário gerado pelos campos ---------- */

type Alterar = (raiz: Raiz, caminho: string, valor: unknown, rotulo: string, junto?: boolean) => void;

function Campos({ campos, raiz, obj, alterar, aberto, setAberto, avisar, prefixo = "" }: { campos: Campo[]; raiz: Raiz; obj: Obj; alterar: Alterar; aberto: string | null; setAberto: (v: string | null) => void; avisar: (m: string) => void; prefixo?: string }) {
  return (
    <>
      {campos.map((c) =>
        c.t === "list" ? (
          <Lista key={c.k} campo={c} raiz={raiz} caminho={prefixo + c.k} itens={obj[c.k] as Obj[]} alterar={alterar} aberto={aberto} setAberto={setAberto} avisar={avisar} />
        ) : (
          <CampoUnico key={c.k} campo={c} raiz={raiz} caminho={prefixo + c.k} valor={obj[c.k]} alterar={alterar} avisar={avisar} />
        ),
      )}
    </>
  );
}

function Lista({ campo, raiz, caminho, itens, alterar, aberto, setAberto, avisar }: { campo: Extract<Campo, { t: "list" }>; raiz: Raiz; caminho: string; itens: Obj[]; alterar: Alterar; aberto: string | null; setAberto: (v: string | null) => void; avisar: (m: string) => void }) {
  const primeiro = campo.it.find((x) => x.t === "text");
  const mover = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= itens.length) return;
    const n = [...itens];
    const [x] = n.splice(i, 1);
    n.splice(j, 0, x);
    alterar(raiz, caminho, n, `${campo.l}: item movido`, false);
  };
  return (
    <div className="ev-fld">
      <div className="lbl">{campo.l}</div>
      {itens.map((it, i) => {
        const chave = `${caminho}.${i}`;
        const abertoAqui = aberto === chave;
        return (
          <div className="ev-li" key={i}>
            <div>
              <button onClick={() => setAberto(abertoAqui ? null : chave)} aria-expanded={abertoAqui}>
                {String((primeiro && it[primeiro.k]) || `Item ${i + 1}`)}
              </button>
              <button className="ev-mini" onClick={() => mover(i, -1)} aria-label="Subir item">
                <Icon name="arrowUp" className="ev-ic" />
              </button>
              <button className="ev-mini" onClick={() => mover(i, 1)} aria-label="Descer item">
                <Icon name="arrowDown" className="ev-ic" />
              </button>
              <button className="ev-mini" onClick={() => alterar(raiz, caminho, itens.filter((_, j) => j !== i), `${campo.l}: item removido`, false)} aria-label="Remover item">
                <Icon name="close" className="ev-ic" />
              </button>
            </div>
            {abertoAqui && (
              <div className="in">
                <Campos campos={campo.it} raiz={raiz} obj={it} alterar={alterar} aberto={aberto} setAberto={setAberto} avisar={avisar} prefixo={`${chave}.`} />
              </div>
            )}
          </div>
        );
      })}
      <button
        className="ev-btn add"
        onClick={() => {
          alterar(raiz, caminho, [...itens, clonar(campo.novo)], `${campo.l}: item adicionado`, false);
          setAberto(`${caminho}.${itens.length}`);
        }}
      >
        <Icon name="plus" className="ev-ic" />
        Adicionar
      </button>
    </div>
  );
}

const HEX = /^#[0-9a-fA-F]{6}$/;

function CampoUnico({ campo, raiz, caminho, valor, alterar, avisar }: { campo: Campo; raiz: Raiz; caminho: string; valor: unknown; alterar: Alterar; avisar: (m: string) => void }) {
  const id = `ev-${raiz}-${caminho.replace(/\./g, "-")}`;
  const dc = `${raiz}:${caminho}`;
  const rot = campo.l;
  const [enviando, setEnviando] = useState(false);
  switch (campo.t) {
    case "text":
    case "link":
    case "datetime":
      return (
        <div className="ev-fld">
          <label htmlFor={id}>{campo.l}</label>
          <input id={id} data-campo={dc} className="ev-inp" type={campo.t === "datetime" ? "datetime-local" : "text"} value={String(valor ?? "")} onChange={(e) => alterar(raiz, caminho, e.target.value, rot)} placeholder={campo.t === "link" ? "/c/mtb ou https://…" : undefined} />
        </div>
      );
    case "area":
      return (
        <div className="ev-fld">
          <label htmlFor={id}>{campo.l}</label>
          <textarea id={id} data-campo={dc} className="ev-inp" value={String(valor ?? "")} onChange={(e) => alterar(raiz, caminho, e.target.value, rot)} />
        </div>
      );
    case "color": {
      const v = String(valor ?? "");
      return (
        <div className="ev-fld">
          <label htmlFor={id}>{campo.l}</label>
          <div className="ev-color">
            <input type="color" aria-label={campo.l} value={HEX.test(v) ? v : "#ffffff"} onChange={(e) => alterar(raiz, caminho, e.target.value.toUpperCase(), rot)} />
            <input id={id} className="ev-inp" value={v} onChange={(e) => alterar(raiz, caminho, e.target.value, rot)} />
          </div>
        </div>
      );
    }
    case "select":
      return (
        <div className="ev-fld">
          <label htmlFor={id}>{campo.l}</label>
          <select id={id} className="ev-inp" value={String(valor)} onChange={(e) => alterar(raiz, caminho, e.target.value, rot, false)}>
            {Object.entries(campo.o).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </div>
      );
    case "range":
      return (
        <div className="ev-fld">
          <label htmlFor={id}>{campo.l}</label>
          <div className="ev-range">
            <input id={id} type="range" min={campo.min} max={campo.max} step={campo.step} value={Number(valor)} onChange={(e) => alterar(raiz, caminho, Number(e.target.value), rot)} />
            <output>
              {String(valor)}
              {campo.u}
            </output>
          </div>
        </div>
      );
    case "toggle":
      return (
        <div className="ev-sw">
          <span id={id}>{campo.l}</span>
          <button className="ev-tog" role="switch" aria-labelledby={id} aria-checked={!!valor} onClick={() => alterar(raiz, caminho, !valor, rot, false)} />
        </div>
      );
    case "img": {
      const v = String(valor ?? "");
      return (
        <div className="ev-fld">
          <div className="lbl">{campo.l}</div>
          <div className="ev-imgf">
            {/* eslint-disable-next-line @next/next/no-img-element -- prévia da imagem enviada */}
            {v ? <img src={v} alt="" /> : enviando ? "Enviando…" : "Sem imagem: mostrando a arte de exemplo"}
          </div>
          <div className="ev-row2">
            <label className="ev-btn">
              {enviando ? "Enviando…" : v ? "Trocar imagem" : "Enviar imagem"}
              <input
                type="file"
                accept={TIPOS_ACEITOS}
                hidden
                onChange={async (e) => {
                  const arq = e.target.files?.[0];
                  e.target.value = "";
                  if (!arq) return;
                  setEnviando(true);
                  const fd = new FormData();
                  fd.append("arquivo", arq);
                  try {
                    const r = await enviarImagem(fd);
                    if (r.ok) {
                      alterar(raiz, caminho, r.url, "Imagem enviada", false);
                      if (r.avisos.length) avisar(r.avisos[0]);
                    } else avisar(r.erro);
                  } catch {
                    avisar("Não foi possível enviar a imagem.");
                  }
                  setEnviando(false);
                }}
              />
            </label>
            {v && (
              <button className="ev-btn" onClick={() => alterar(raiz, caminho, "", "Imagem removida", false)}>
                Remover
              </button>
            )}
          </div>
          {campo.dica && <p className="ev-hint">{campo.dica}</p>}
        </div>
      );
    }
    default:
      return null;
  }
}

function EstilosGlobaisPainel({ site, alterar }: { site: Site; alterar: Alterar }) {
  const e = site.estilos;
  const cor = (k: "corMenu" | "corDestaque" | "corParcela" | "fundo", l: string) => <CampoUnico campo={{ k, l, t: "color" }} raiz="estilos" caminho={k} valor={e[k]} alterar={alterar} avisar={() => {}} />;
  const sel = (k: "fonteTexto" | "fonteTitulo" | "largura" | "parcelasMax", l: string, o: [string | number, string][]) => (
    <div className="ev-fld">
      <label htmlFor={`ev-gs-${k}`}>{l}</label>
      <select id={`ev-gs-${k}`} className="ev-inp" value={String(e[k])} onChange={(ev) => alterar("estilos", k, typeof e[k] === "number" ? Number(ev.target.value) : ev.target.value, `Estilos: ${l}`, false)}>
        {o.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <>
      <p className="ev-h">Estilos globais</p>
      <p className="ev-hint" style={{ margin: "-4px 0 12px" }}>
        Valem para todas as páginas. Os valores iniciais são os da loja atual.
      </p>
      <div className="ev-sub">Cores</div>
      {cor("corMenu", "Barra do menu")}
      {cor("corDestaque", "Destaques e títulos")}
      {cor("corParcela", "Preço parcelado")}
      {cor("fundo", "Fundo da página")}
      <div className="ev-sub">Fontes</div>
      {sel("fonteTexto", "Texto", [
        ["Montserrat", "Montserrat (atual)"],
        ["Inter", "Inter"],
        ["Urbanist", "Urbanist"],
      ])}
      {sel("fonteTitulo", "Títulos grandes", [
        ["Oswald", "Oswald (atual)"],
        ["Montserrat", "Montserrat"],
      ])}
      <div className="ev-sub">Layout e loja</div>
      {sel("largura", "Largura do conteúdo", [
        [1115, "1115 px (atual)"],
        [1200, "1200 px"],
        [1320, "1320 px"],
      ])}
      {/* Regra do projeto: acima de 12x só depois de a Rede confirmar no PV da ShopBike. */}
      {sel("parcelasMax", "Parcelas exibidas nos cards", [
        [10, "10x"],
        [12, "12x"],
      ])}
      <p className="ev-hint" style={{ marginTop: -6 }}>
        13x a 21x liberam quando a Rede confirmar no PV da ShopBike.
      </p>
      <CampoUnico campo={{ k: "whatsappFlutuante", l: "Botão flutuante do WhatsApp", t: "toggle" }} raiz="estilos" caminho="whatsappFlutuante" valor={e.whatsappFlutuante} alterar={alterar} avisar={() => {}} />
    </>
  );
}

function Agendar({ pag, ehInicial, fechar, confirmar }: { pag: Pagina; ehInicial: boolean; fechar: () => void; confirmar: (de: string, ate: string, substitui: boolean) => void }) {
  const [de, setDe] = useState(pag.publicarEm || "2026-12-01T00:00");
  const [ate, setAte] = useState(pag.tirarEm);
  const [sub, setSub] = useState(pag.substituiInicial);
  return (
    <>
      <h3>Agendar &quot;{pag.nome}&quot;</h3>
      <p style={{ margin: 0, color: "var(--color-muted)" }}>A página entra no ar sozinha na data marcada{ehInicial ? "" : " e pode virar a página inicial nesse período"}.</p>
      <div className="ev-row2" style={{ marginTop: 14 }}>
        <div className="ev-fld">
          <label htmlFor="ev-ag-de">Entra no ar em</label>
          <input id="ev-ag-de" className="ev-inp" type="datetime-local" value={de} onChange={(e) => setDe(e.target.value)} />
        </div>
        <div className="ev-fld">
          <label htmlFor="ev-ag-ate">Sai do ar em (opcional)</label>
          <input id="ev-ag-ate" className="ev-inp" type="datetime-local" value={ate} onChange={(e) => setAte(e.target.value)} />
        </div>
      </div>
      {!ehInicial && (
        <div className="ev-sw">
          <span id="ev-ag-sub">Usar como página inicial nesse período</span>
          <button className="ev-tog" role="switch" aria-labelledby="ev-ag-sub" aria-checked={sub} onClick={() => setSub(!sub)} />
        </div>
      )}
      <div className="acts">
        <button className="ev-btn" onClick={fechar}>
          Cancelar
        </button>
        <button className="ev-btn pri" disabled={!de || (!!ate && ate <= de)} onClick={() => confirmar(de, ate, sub)}>
          Agendar
        </button>
      </div>
    </>
  );
}

const MODELOS: { k: string; n: string; d: string; blocos: () => QualquerBloco[] }[] = [
  { k: "campanha", n: "Hotsite de campanha", d: "Contador, banner, benefícios e vitrine", blocos: () => [novoBloco("contador"), novoBloco("banner"), novoBloco("beneficios"), novoBloco("produtos", { titulo: "OFERTAS" }), novoBloco("cadastro")] as QualquerBloco[] },
  { k: "marca", n: "Página de marca", d: "Banner, marcas em destaque e vitrine", blocos: () => [novoBloco("banner"), novoBloco("marcasDestaque"), novoBloco("produtos", { titulo: "MAIS VENDIDOS", fonte: "mais-vendidos" })] as QualquerBloco[] },
  { k: "inst", n: "Institucional", d: "Título, texto e marcas", blocos: () => [novoBloco("institucional"), novoBloco("texto"), novoBloco("marcas")] as QualquerBloco[] },
  { k: "branco", n: "Em branco", d: "Só cabeçalho e rodapé", blocos: () => [] },
];

function NovaPagina({ existentes, fechar, criar }: { existentes: string[]; fechar: () => void; criar: (chave: string, p: Pagina) => void }) {
  const [nome, setNome] = useState("Hotsite · Natal");
  const [modelo, setModelo] = useState("campanha");
  const slug =
    "/" +
    nome
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  const repetido = existentes.includes(slug);
  return (
    <>
      <h3>Nova página</h3>
      <p style={{ margin: 0, color: "var(--color-muted)" }}>Comece de um modelo. Tudo pode ser editado depois.</p>
      <div className="ev-fld" style={{ marginTop: 14 }}>
        <label htmlFor="ev-np">Nome</label>
        <input id="ev-np" className="ev-inp" value={nome} onChange={(e) => setNome(e.target.value)} autoFocus />
        <p className="ev-hint">
          Endereço: shopbike.com.br{slug}
          {repetido && " (já existe)"}
        </p>
      </div>
      <div className="ev-tpl">
        {MODELOS.map((m) => (
          <button key={m.k} className={`ev-card${modelo === m.k ? " on" : ""}`} onClick={() => setModelo(m.k)} aria-pressed={modelo === m.k}>
            <b>{m.n}</b>
            <span>{m.d}</span>
          </button>
        ))}
      </div>
      <div className="acts">
        <button className="ev-btn" onClick={fechar}>
          Cancelar
        </button>
        <button
          className="ev-btn pri"
          disabled={slug.length < 2 || repetido}
          onClick={() =>
            criar(slug.slice(1), {
              nome: nome.trim(),
              slug,
              status: "rascunho",
              publicarEm: "",
              tirarEm: "",
              substituiInicial: false,
              seoTitulo: `${nome.trim()} | Shopbike`,
              seoDescricao: "",
              blocos: MODELOS.find((m) => m.k === modelo)!.blocos(),
            })
          }
        >
          Criar página
        </button>
      </div>
    </>
  );
}
