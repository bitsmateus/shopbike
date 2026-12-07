/*
 * Renderização do site montado no editor visual. O mesmo componente serve a loja
 * (modo normal) e o canvas do editor (editor != undefined): assim o que se vê no
 * editor é exatamente o que vai para a loja.
 */
import "@fontsource-variable/montserrat/wght.css";
import "@fontsource-variable/montserrat/wght-italic.css";
import "@fontsource-variable/oswald/wght.css";
import "@fontsource-variable/inter/wght.css";
import "./blocos.css";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { reais } from "@/lib/format";
import type { VitrinesLoja } from "@/modules/loja";
import { precoDoCard, type Cabecalho, type Dispositivo, type EstilosGlobais, type QualquerBloco, type Rodape } from "@/modules/vitrine";
import { Icon } from "@/ui/icons";
import { ProductArt } from "@/ui/product-art";
import { FotoProduto } from "../foto";
import { SlideBanner } from "./banner-arte";
import { BannerRotativo } from "./banner-rotativo";
import { CarrinhoBotao } from "./carrinho-botao";
import { Contador } from "./contador";
import { IconeSB } from "./icones";
import { linkSeguro, tx } from "./texto";

export type ModoEditor = { dispositivo: Dispositivo; selecionado: string | null; slide: Record<string, number>; previa: boolean };

const FONTE: Record<string, string> = {
  Montserrat: '"Montserrat Variable", Montserrat, sans-serif',
  Inter: '"Inter Variable", Inter, sans-serif',
  Urbanist: '"Urbanist Variable", Urbanist, sans-serif',
  Oswald: '"Oswald Variable", Oswald, "Arial Narrow", sans-serif',
};

/** Variáveis CSS dos estilos globais, para o elemento .sb-site. */
export function varsDoSite(e: EstilosGlobais): CSSProperties {
  return {
    "--sb-menu": e.corMenu,
    "--sb-destaque": e.corDestaque,
    "--sb-parcela": e.corParcela,
    "--sb-fundo": e.fundo,
    "--sb-f1": FONTE[e.fonteTexto],
    "--sb-f2": FONTE[e.fonteTitulo],
    "--sb-largura": `${e.largura}px`,
  } as CSSProperties;
}

const TONS = ["#3B4A2F", "#3F5A7A", "#2F4E5C", "#6B5636", "#7A6A4F", "#5A5F66", "#4A3B33"];
const NOMES_DISP: Record<Dispositivo, string> = { d: "computador", t: "tablet", m: "celular" };

/* ---------------- cabeçalho e rodapé (globais) ---------------- */

export function CabecalhoSite({ c, editor }: { c: Cabecalho; editor?: ModoEditor }) {
  const ed = !!editor;
  return (
    <header>
      <div className="s-hd" style={{ position: "relative" }}>
        <div className="s-w">
          <details className="s-burger-wrap" style={{ display: "contents" }}>
            <summary className="s-burger" aria-label="Abrir menu">
              <Icon name="menu" />
            </summary>
            <nav className="s-gaveta" aria-label="Menu">
              {c.menu.map((m, i) => (
                <Link key={i} href={linkSeguro(m.link)}>
                  {m.texto}
                </Link>
              ))}
            </nav>
          </details>
          <Link href="/" className="s-lg" aria-label="ShopBike, página inicial">
            {/* eslint-disable-next-line @next/next/no-img-element -- logo atual da loja */}
            <img src="/brand/shopbike.png" alt="ShopBike" width={94} height={40} />
          </Link>
          {ed ? (
            <div className="s-sr">
              {tx(ed, "busca", c.busca)}
              <i>
                <Icon name="search" />
              </i>
            </div>
          ) : (
            <form className="s-sr" role="search" action="/busca">
              <input name="q" placeholder={c.busca} aria-label="Buscar produtos" />
              <button aria-label="Buscar">
                <Icon name="search" />
              </button>
            </form>
          )}
          <div className="s-hl">
            {c.atalhos.map((a, i) => (
              <Link key={i} href={linkSeguro(a.link)}>
                <IconeSB nome={a.icone} />
                <span>
                  {tx(ed, `atalhos.${i}.linha1`, a.linha1)}
                  <b>{tx(ed, `atalhos.${i}.linha2`, a.linha2)}</b>
                </span>
              </Link>
            ))}
          </div>
          {ed ? (
            <span className="s-cart">
              <IconeSB nome="carrinho" />
            </span>
          ) : (
            <CarrinhoBotao />
          )}
        </div>
        {ed ? (
          <div className="s-msr s-sr">
            {c.busca}
            <i>
              <Icon name="search" />
            </i>
          </div>
        ) : (
          <form className="s-msr s-sr" role="search" action="/busca">
            <input name="q" placeholder={c.busca} aria-label="Buscar produtos" />
            <button aria-label="Buscar">
              <Icon name="search" />
            </button>
          </form>
        )}
      </div>
      <nav className="s-mn" aria-label="Categorias">
        <div className="s-w">
          <Link href="/busca" className="s-todas" aria-label="Todas as categorias">
            <IconeSB nome="todas" />
          </Link>
          {c.menu.map((m, i) => (
            <Link key={i} href={linkSeguro(m.link)}>
              {tx(ed, `menu.${i}.texto`, m.texto)}
              {m.submenu && <Icon name="chevronDown" />}
            </Link>
          ))}
        </div>
      </nav>
    </header>
  );
}

const PAGAMENTOS: [string, string, string][] = [
  ["PIX", "#32BCAD", "#fff"],
  ["VISA", "#1A1F71", "#fff"],
  ["MC", "#F2F2F2", "#EB001B"],
  ["DISC", "#F58220", "#fff"],
  ["elo", "#111", "#FFCB05"],
  ["JCB", "#0B4EA2", "#fff"],
  ["AMEX", "#2E77BB", "#fff"],
  ["Hiper", "#B3131B", "#fff"],
  ["Diners", "#D5E8F5", "#0079BE"],
  ["BOLETO", "#fff", "#111"],
];

export function RodapeSite({ r, editor }: { r: Rodape; editor?: ModoEditor }) {
  const ed = !!editor;
  return (
    <footer className="s-ft">
      <div className="s-w">
        <div className="s-fc">
          {r.colunas.map((c, i) => (
            <div key={i}>
              <h4>{tx(ed, `colunas.${i}.titulo`, c.titulo)}</h4>
              {c.links
                .split("\n")
                .filter(Boolean)
                .map((l) => (
                  <a key={l} href="#">
                    {l}
                  </a>
                ))}
            </div>
          ))}
          <div>
            <h4>Atendimento</h4>
            <div className="s-ct2">
              <IconeSB nome="whatsapp" />
              {tx(ed, "whatsapp", r.whatsapp)}
            </div>
            <div className="s-ct2">
              <IconeSB nome="telefone" />
              {tx(ed, "telefone", r.telefone)}
            </div>
            <div className="s-ct2">
              <Icon name="mail" />
              {tx(ed, "email", r.email)}
            </div>
            <div className="s-hr">
              <b>Loja Física e Virtual</b>
              {tx(ed, "horarios", r.horarios, true)}
            </div>
          </div>
          <div>
            <h4>Redes Sociais</h4>
            <div className="s-so">
              {(["facebook", "instagram", "youtube"] as const).map((n) => (
                <i key={n} aria-label={n}>
                  <IconeSB nome={n} />
                </i>
              ))}
            </div>
          </div>
        </div>
        <hr className="s-dv" />
        <div className="s-pay">
          <div>
            <h4>Pagamento</h4>
            <div className="s-chips">
              {PAGAMENTOS.map(([t, b, c]) => (
                <i key={t} style={{ background: b, color: c }}>
                  {t}
                </i>
              ))}
            </div>
          </div>
          <div>
            <h4>Selos e Certificados</h4>
            <div className="s-selos">
              {r.selos
                .split(",")
                .map((x) => x.trim())
                .filter(Boolean)
                .map((x) => (
                  <i key={x}>{x}</i>
                ))}
            </div>
          </div>
        </div>
        <hr className="s-dv" />
        <div className="s-lgl">{tx(ed, "dadosEmpresa", r.dadosEmpresa, true)}</div>
      </div>
    </footer>
  );
}

/* ---------------- blocos das páginas ---------------- */

function TituloSecao({ ed, titulo, linkTexto, link }: { ed: boolean; titulo: string; linkTexto?: string; link?: string }) {
  if (!titulo) return null;
  return (
    <div className="s-st">
      <h2>{tx(ed, "titulo", titulo)}</h2>
      {linkTexto && <Link href={linkSeguro(link)}>{tx(ed, "linkTexto", linkTexto)}</Link>}
    </div>
  );
}

function Imagem({ src, alt = "" }: { src: string; alt?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- imagem enviada no editor
  return <img src={src} alt={alt} loading="lazy" />;
}

function ConteudoBloco({ b, estilos, editor, vitrines }: { b: QualquerBloco; estilos: EstilosGlobais; editor?: ModoEditor; vitrines?: VitrinesLoja }): ReactNode {
  const ed = !!editor;
  switch (b.tipo) {
    case "avisos":
      return <div className="s-top">{tx(ed, "texto", b.props.texto)}</div>;

    case "banner": {
      const p = b.props;
      if (!ed) return <BannerRotativo slides={p.slides} setas={p.setas} />;
      const n = p.slides.length;
      const i = Math.min(editor!.slide[b.id] ?? 0, Math.max(0, n - 1));
      if (!p.slides[i]) return <div className="s-w" style={{ padding: 40 }}>Adicione um slide no painel à direita.</div>;
      return (
        <div className="s-hero">
          <SlideBanner s={p.slides[i]} i={i} editor celular={editor!.dispositivo === "m"} />
          {p.setas && n > 1 && (
            <>
              <button className="s-ar l" data-nav="-1" aria-label="Slide anterior">
                <Icon name="chevronLeft" />
              </button>
              <button className="s-ar r" data-nav="1" aria-label="Próximo slide">
                <Icon name="chevronRight" />
              </button>
            </>
          )}
        </div>
      );
    }

    case "beneficios":
      return (
        <div className="s-ben">
          <div className="s-w">
            {b.props.itens.map((x, i) => (
              <div className="s-be" key={i}>
                {x.icone === "chat" ? <IconeSB nome="chat" /> : <Icon name={x.icone} />}
                <div>
                  <b>{tx(ed, `itens.${i}.titulo`, x.titulo)}</b>
                  <span>{tx(ed, `itens.${i}.texto`, x.texto)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      );

    case "categorias":
      return (
        <div className="s-w">
          <TituloSecao ed={ed} titulo={b.props.titulo} />
          <div className="s-cg">
            {b.props.itens.map((x, i) => (
              <Link key={i} href={linkSeguro(x.link)} className="s-ct" style={{ "--tom": TONS[i % TONS.length] } as CSSProperties}>
                {x.imagem ? (
                  <Imagem src={x.imagem} alt={x.nome} />
                ) : (
                  <span className="s-ph">
                    <ProductArt kind={x.ilustracao} color="#ffffff" />
                  </span>
                )}
                <span className="lb">{tx(ed, `itens.${i}.nome`, x.nome)}</span>
              </Link>
            ))}
          </div>
        </div>
      );

    case "produtos": {
      const p = b.props;
      const [selo1, selo2] = p.selo.split("|");
      return (
        <div className="s-w">
          <TituloSecao ed={ed} titulo={p.titulo} linkTexto={p.linkTexto} link={p.link} />
          <div className="s-pg" style={{ "--cols": p.colunas } as CSSProperties}>
            {(vitrines?.[p.fonte] ?? []).slice(0, Math.max(1, p.quantidade)).map((x) => {
              const v = precoDoCard(x, estilos.parcelasMax);
              return (
                <Link key={x.id} href={`/p/${x.slug}`} className="s-pc">
                  {v.descontoPct > 0 && (
                    <span className="s-off">
                      <b>{v.descontoPct}%</b>
                      <small>OFF</small>
                    </span>
                  )}
                  <IconeSB nome="coracao" className={v.descontoPct > 0 ? "si s-hrt o" : "si s-hrt"} />
                  {p.mostrarFrete && x.preco >= 299_00 && x.ehBike && <span className="s-fg">Frete Grátis</span>}
                  <span className="s-im">
                    <FotoProduto foto={x.capa} alt={x.nome} arte={x.arte} cor={x.cores[0]?.hex} sizes={`(min-width: 1024px) ${Math.round(100 / p.colunas)}vw, 50vw`} />
                    {p.selo && x.ehBike && (
                      <span className="s-sg">
                        {selo1}
                        {selo2 && <b>{selo2}</b>}
                      </span>
                    )}
                  </span>
                  <span className="s-nm">{x.nome}</span>
                  <span className="s-pr">
                    {v.de && <s>{reais(v.de)}</s>} <b>{reais(v.por)}</b> no cartão
                  </span>
                  {v.parcelas > 1 && (
                    <span className="s-in">
                      {v.parcelas}x {reais(v.parcela)}
                    </span>
                  )}
                  <span className="s-px">{reais(v.pix)} no pix</span>
                </Link>
              );
            })}
          </div>
        </div>
      );
    }

    case "marcasDestaque":
      return (
        <div className="s-w">
          <div className="s-bc">
            {b.props.itens.map((x, i) => (
              <Link key={i} href={linkSeguro(x.link)} className="s-bcc">
                <div className="s-bci">
                  {x.imagem ? (
                    <Imagem src={x.imagem} alt={x.nome} />
                  ) : (
                    <>
                      <span className="s-ph">
                        <ProductArt kind="eletrica" color="#ffffff" />
                      </span>
                      <span className="wm">{x.nome}</span>
                    </>
                  )}
                  {x.selo && (
                    <span className="tg" style={{ background: x.cor }}>
                      {tx(ed, `itens.${i}.selo`, x.selo)}
                    </span>
                  )}
                  <span className="go">
                    <Icon name="chevronRight" />
                  </span>
                </div>
                <div className="s-bcb">
                  <h3>{tx(ed, `itens.${i}.nome`, x.nome)}</h3>
                  <p>{tx(ed, `itens.${i}.texto`, x.texto, true)}</p>
                  <span className="lk" style={{ color: x.cor }}>
                    <IconeSB nome="escudo" />
                    {tx(ed, `itens.${i}.linkTexto`, x.linkTexto)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      );

    case "outrasCategorias": {
      const p = b.props;
      return (
        <div className="s-w">
          <div className="s-oc">
            <div>
              <h2>{tx(ed, "titulo", p.titulo)}</h2>
              <p>{tx(ed, "texto", p.texto, true)}</p>
            </div>
            <div className="s-ocg">
              {p.itens.map((x, i) => (
                <Link key={i} href={linkSeguro(x.link)} className="s-occ">
                  <div className="ti">
                    {x.imagem ? (
                      <Imagem src={x.imagem} alt={x.titulo} />
                    ) : (
                      <span className="s-ph">
                        <ProductArt kind={x.ilustracao} color="#d8d8d8" />
                      </span>
                    )}
                  </div>
                  <div className="tx">
                    <h3>{tx(ed, `itens.${i}.titulo`, x.titulo)}</h3>
                    <span>{tx(ed, `itens.${i}.texto`, x.texto)}</span>
                    <span className="s-ln">
                      <i />
                      <IconeSB nome="seta" />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
            <Link href={linkSeguro(p.link)} className="s-ocv">
              <span className="s-ln">
                {tx(ed, "linkTexto", p.linkTexto)}
                <i />
                <IconeSB nome="seta" />
              </span>
            </Link>
          </div>
        </div>
      );
    }

    case "institucional": {
      const p = b.props;
      return (
        <div className="s-w s-ab">
          <div className="k">{tx(ed, "sobretitulo", p.sobretitulo)}</div>
          <h1>
            {tx(ed, "titulo", p.titulo)} <span>{tx(ed, "tituloDestaque", p.tituloDestaque)}</span>
          </h1>
          <p>{tx(ed, "texto", p.texto)}</p>
          {p.botao && (
            <Link href={linkSeguro(p.link)} className="s-ob">
              {tx(ed, "botao", p.botao)}
              <IconeSB nome="seta" />
            </Link>
          )}
        </div>
      );
    }

    case "marcas":
      return (
        <div className="s-w">
          <div className="s-mh">
            <i />
            <h2>{tx(ed, "titulo", b.props.titulo)}</h2>
            <i />
          </div>
          <div className="s-mg">
            {b.props.lista
              .split(",")
              .map((x) => x.trim())
              .filter(Boolean)
              .map((x, i) => (
                <Link key={x} href={`/busca?q=${encodeURIComponent(x)}`} className={`s-ml v${i % 5}`}>
                  {x}
                </Link>
              ))}
          </div>
        </div>
      );

    case "cadastro": {
      const p = b.props;
      return (
        <div className="s-nw">
          <div className="s-w">
            <h2>{tx(ed, "titulo", p.titulo)}</h2>
            <p>{tx(ed, "texto", p.texto)}</p>
            {/* TODO(etapa1): gravar o cadastro em Leads (consentimento LGPD com data e origem). */}
            <form className="s-nr" action="#">
              {ed ? (
                <>
                  <span className="cp">{tx(ed, "campo1", p.campo1)}</span>
                  <span className="cp">{tx(ed, "campo2", p.campo2)}</span>
                  <button type="button">{tx(ed, "botao", p.botao)}</button>
                </>
              ) : (
                <>
                  <input name="nome" placeholder={p.campo1} aria-label={p.campo1} autoComplete="name" />
                  <input name="email" type="email" placeholder={p.campo2} aria-label={p.campo2} autoComplete="email" />
                  <button type="submit">{p.botao}</button>
                </>
              )}
            </form>
            <label>
              <input type="checkbox" name="aceite" defaultChecked={false} /> Concordo com os <u>Termos de uso</u> e <u>Política de Privacidade</u> e aceito receber e-mails com novidades e promoções.
            </label>
          </div>
        </div>
      );
    }

    case "bannersDuplos":
      return (
        <div className="s-w">
          <div className="s-b2">
            {b.props.itens.map((x, i) => (
              <Link key={i} href={linkSeguro(x.link)} style={{ background: x.fundo }}>
                {x.imagem && <Imagem src={x.imagem} alt={x.titulo} />}
                <h3>{tx(ed, `itens.${i}.titulo`, x.titulo)}</h3>
                {x.botao && <span>{tx(ed, `itens.${i}.botao`, x.botao)}</span>}
              </Link>
            ))}
          </div>
        </div>
      );

    case "contador":
      return (
        <div className="s-w s-cd">
          <h2>{tx(ed, "titulo", b.props.titulo)}</h2>
          <p>{tx(ed, "texto", b.props.texto)}</p>
          <Contador termina={b.props.termina} />
        </div>
      );

    case "texto":
      return (
        <div className="s-w">
          <div className="s-tx">
            <h2>{tx(ed, "titulo", b.props.titulo)}</h2>
            <p>{tx(ed, "corpo", b.props.corpo, true)}</p>
          </div>
        </div>
      );

    case "video": {
      const id = /(?:youtu\.be\/|v=|embed\/)([\w-]{11})/.exec(b.props.url)?.[1];
      return (
        <div className="s-w">
          <div className="s-vd">
            {id && !ed ? (
              <iframe src={`https://www.youtube-nocookie.com/embed/${id}`} title={b.props.legenda || "Vídeo"} allow="encrypted-media; picture-in-picture" allowFullScreen loading="lazy" />
            ) : (
              <>
                <i>
                  <IconeSB nome="play" style={{ width: 30, height: 30, color: "#fff" }} />
                </i>
                <small>{tx(ed, "legenda", b.props.legenda)}</small>
              </>
            )}
          </div>
        </div>
      );
    }

    case "perguntas":
      return (
        <div className="s-w">
          <div className="s-fq">
            <TituloSecao ed={ed} titulo={b.props.titulo} />
            {b.props.itens.map((x, i) => (
              <details key={i} open={i === 0}>
                <summary>{tx(ed, `itens.${i}.pergunta`, x.pergunta)}</summary>
                <p>{tx(ed, `itens.${i}.resposta`, x.resposta, true)}</p>
              </details>
            ))}
          </div>
        </div>
      );

    case "espaco":
      return <div style={{ height: b.props.altura }} />;
  }
}

const ROTULO: Record<QualquerBloco["tipo"], string> = {
  avisos: "Barra de avisos",
  banner: "Banner principal",
  beneficios: "Faixa de benefícios",
  categorias: "Compre por categoria",
  produtos: "Vitrine de produtos",
  marcasDestaque: "Marcas em destaque",
  outrasCategorias: "Outras categorias",
  institucional: "Institucional",
  marcas: "Grade de marcas",
  cadastro: "Cadastro de e-mail",
  bannersDuplos: "Banners duplos",
  contador: "Contador regressivo",
  texto: "Título e texto",
  video: "Vídeo",
  perguntas: "Perguntas frequentes",
  espaco: "Espaçador",
};
export { ROTULO as ROTULO_BLOCO };

const fmt = (s: string) => (s ? new Date(s).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "") : "");

/** Um bloco com o invólucro (espaçamento, fundo, visibilidade) e, no editor, os controles. */
export function BlocoSite({ b, estilos, editor, vitrines }: { b: QualquerBloco; estilos: EstilosGlobais; editor?: ModoEditor; vitrines?: VitrinesLoja }) {
  const style: CSSProperties = { background: b.estilo.fundo, color: b.estilo.cor, paddingTop: b.estilo.espacoAcima, paddingBottom: b.estilo.espacoAbaixo };
  const centro = b.estilo.centralizar ? " s-centro" : "";
  if (!editor) {
    const oculto = (["d", "t", "m"] as const)
      .filter((k) => !b.visivel[k])
      .map((k) => ` s-oculto-${k}`)
      .join("");
    return (
      <section id={b.ancora || undefined} className={`s-bloco${oculto}${centro}`} style={style}>
        <ConteudoBloco b={b} estilos={estilos} vitrines={vitrines} />
      </section>
    );
  }
  const oculto = !b.visivel[editor.dispositivo];
  if (editor.previa && oculto) return null;
  const ocultoEm = (["d", "t", "m"] as const).filter((k) => !b.visivel[k]).map((k) => NOMES_DISP[k]);
  return (
    <section className={`blk${editor.selecionado === b.id ? " is-sel" : ""}${oculto ? " is-hid" : ""}${centro}`} data-bloco={b.id} style={style}>
      <ConteudoBloco b={b} estilos={estilos} editor={editor} vitrines={vitrines} />
      {!editor.previa && (
        <>
          <div className="lab">{ROTULO[b.tipo]}</div>
          <div className="tb">
            <button data-act="up" aria-label="Mover para cima" title="Mover para cima (Alt+↑)">
              <Icon name="arrowUp" />
            </button>
            <button data-act="down" aria-label="Mover para baixo" title="Mover para baixo (Alt+↓)">
              <Icon name="arrowDown" />
            </button>
            <button data-act="dup" aria-label="Duplicar" title="Duplicar (Ctrl+D)">
              <Icon name="copy" />
            </button>
            <button data-act="hide" aria-label={oculto ? "Mostrar neste dispositivo" : "Ocultar neste dispositivo"} title={`${oculto ? "Mostrar" : "Ocultar"} no ${NOMES_DISP[editor.dispositivo]}`}>
              <Icon name={oculto ? "eye" : "ban"} />
            </button>
            <button data-act="del" aria-label="Excluir" title="Excluir (Delete)">
              <Icon name="close" />
            </button>
          </div>
          {oculto ? (
            <div className="badge">Oculto no {NOMES_DISP[editor.dispositivo]}</div>
          ) : b.agenda.ativa ? (
            <div className="badge">
              Agendado {fmt(b.agenda.de)} a {fmt(b.agenda.ate)}
            </div>
          ) : ocultoEm.length ? (
            <div className="badge neutro">Oculto no {ocultoEm.join(" e ")}</div>
          ) : null}
        </>
      )}
    </section>
  );
}

/** Botão flutuante do WhatsApp no padrão da loja. */
export function WhatsSite({ numero }: { numero: string }) {
  const digitos = numero.replace(/\D/g, "");
  return (
    <a className="s-wa" href={`https://wa.me/55${digitos}`} target="_blank" rel="noopener noreferrer" aria-label="Conversar pelo WhatsApp">
      <IconeSB nome="whatsapp" />
      <div>
        <b>WhatsApp</b>
        <span>Vamos Conversar?</span>
      </div>
    </a>
  );
}
