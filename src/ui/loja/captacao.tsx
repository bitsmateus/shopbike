"use client";

/*
 * Captação na loja (Passo 25): pop-up, bloco "Cadastro de e-mail" e "Avise-me quando chegar".
 * Tudo grava em Leads com o texto do consentimento. O campo "site" fica escondido: é armadilha para robô.
 */
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { devePopup, TEXTO_CONSENTIMENTO, type PopupConfig } from "@/modules/leads";
import { cadastrarLead, pedirAvisoEstoque } from "@/modules/leads/acoes-loja";
import { Icon } from "@/ui/icons";

const CHAVE_POPUP = "sb_popup";
const CHAVE_LEAD = "sb_lead";
/** páginas de compra e de conta: o pop-up não atrapalha quem está pagando */
const SEM_POPUP = /^\/(checkout|carrinho|pagar|pedido|conta|documento)(\/|$)/;

function Armadilha({ valor, mudar }: { valor: string; mudar: (v: string) => void }) {
  return (
    <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
      <label>
        Site <input tabIndex={-1} autoComplete="off" value={valor} onChange={(e) => mudar(e.target.value)} />
      </label>
    </div>
  );
}

function Aceite({ marcado, mudar, id }: { marcado: boolean; mudar: (v: boolean) => void; id: string }) {
  return (
    <label htmlFor={id} className="flex items-start gap-2 text-xs leading-snug text-muted">
      <input id={id} type="checkbox" checked={marcado} onChange={(e) => mudar(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-ink)]" required />
      <span>{TEXTO_CONSENTIMENTO}</span>
    </label>
  );
}

const campoCls = "h-11 w-full rounded-xl border border-borda-campo bg-white px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-ink";

/* ---------------------------------------------------------------- pop-up */

/** grava quando o pop-up foi visto pela última vez (conta o intervalo a partir daí) */
function lembrar() {
  try {
    localStorage.setItem(CHAVE_POPUP, String(Date.now()));
  } catch {}
}

export function PopupCaptacao({ cfg }: { cfg: PopupConfig }) {
  const caminho = usePathname();
  const [aberto, setAberto] = useState(false);
  const [email, setEmail] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [aceite, setAceite] = useState(false);
  const [robo, setRobo] = useState("");
  const [erro, setErro] = useState("");
  const [pronto, setPronto] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [ocupado, iniciar] = useTransition();
  const primeiro = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!cfg.ativo || SEM_POPUP.test(caminho)) return;
    let ultima: number | null = null;
    let cadastrou = false;
    try {
      const v = localStorage.getItem(CHAVE_POPUP);
      ultima = v ? Number(v) : null;
      cadastrou = localStorage.getItem(CHAVE_LEAD) === "1";
    } catch {}
    if (!devePopup(cfg, ultima, Date.now(), cadastrou)) return;
    const t = setTimeout(() => setAberto(true), cfg.atrasoSegundos * 1000);
    return () => clearTimeout(t);
  }, [cfg, caminho]);

  useEffect(() => {
    if (!aberto) return;
    primeiro.current?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      lembrar();
      setAberto(false);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [aberto]);

  function fechar() {
    lembrar();
    setAberto(false);
  }

  if (!aberto) return null;

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    setErro("");
    if (!aceite) return setErro("Marque a caixa para aceitar receber as ofertas.");
    iniciar(async () => {
      const r = await cadastrarLead({ email, whatsapp, origem: "popup", aceite, pagina: caminho, site: robo });
      if (!r.ok) return setErro(r.erro);
      try {
        localStorage.setItem(CHAVE_LEAD, "1");
        localStorage.setItem(CHAVE_POPUP, String(Date.now()));
      } catch {}
      setPronto(true);
    });
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={(e) => e.target === e.currentTarget && fechar()}>
      <div role="dialog" aria-modal="true" aria-labelledby="popup-titulo" className="rise relative w-full max-w-sm rounded-3xl bg-white p-6 shadow-[var(--shadow-pop)]">
        <button onClick={fechar} className="absolute top-3 right-3 grid size-9 place-items-center rounded-full text-muted hover:bg-snow hover:text-ink" aria-label="Fechar">
          <Icon name="close" className="size-5" />
        </button>
        {pronto ? (
          <div className="text-center">
            <p id="popup-titulo" className="text-xl font-bold">
              Cadastro feito!
            </p>
            {cfg.cupom ? (
              <>
                <p className="mt-2 text-sm text-muted">Use o cupom no carrinho:</p>
                <button
                  onClick={() => {
                    void navigator.clipboard?.writeText(cfg.cupom).then(() => setCopiado(true));
                  }}
                  className="mt-3 inline-flex items-center gap-2 rounded-xl border-2 border-dashed border-ink px-5 py-2.5 text-lg font-bold tracking-wider"
                  aria-label={`Copiar o cupom ${cfg.cupom}`}
                >
                  {cfg.cupom} <Icon name="copy" className="size-4" />
                </button>
                <p className="mt-2 h-4 text-xs text-muted" role="status">
                  {copiado ? "Cupom copiado." : ""}
                </p>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted">Você vai receber nossas ofertas em primeira mão.</p>
            )}
            <button onClick={fechar} className="mt-4 h-11 w-full rounded-full bg-ink font-semibold text-white">
              Continuar comprando
            </button>
          </div>
        ) : (
          <form onSubmit={enviar} className="grid gap-2.5" noValidate>
            <p id="popup-titulo" className="pr-8 text-xl leading-tight font-bold">
              {cfg.titulo}
            </p>
            {cfg.texto && <p className="text-sm text-muted">{cfg.texto}</p>}
            {cfg.campo !== "whatsapp" && <input ref={primeiro} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Seu e-mail" aria-label="Seu e-mail" autoComplete="email" className={campoCls} maxLength={200} />}
            {cfg.campo !== "email" && (
              <input ref={cfg.campo === "whatsapp" ? primeiro : undefined} type="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="Seu WhatsApp com DDD" aria-label="Seu WhatsApp com DDD" autoComplete="tel" inputMode="tel" className={campoCls} maxLength={30} />
            )}
            <Armadilha valor={robo} mudar={setRobo} />
            <Aceite id="popup-aceite" marcado={aceite} mudar={setAceite} />
            {erro && (
              <p role="alert" className="text-sm font-semibold text-red">
                {erro}
              </p>
            )}
            <button type="submit" disabled={ocupado} className="h-11 rounded-full bg-red font-semibold text-white transition hover:bg-red-600 disabled:opacity-60">
              {ocupado ? "Enviando…" : cfg.botao}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- bloco do rodapé */

export function CadastroForm({ campo1, campo2, botao }: { campo1: string; campo2: string; botao: string }) {
  const caminho = usePathname();
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [aceite, setAceite] = useState(false);
  const [robo, setRobo] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, iniciar] = useTransition();

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!aceite) return setMsg({ ok: false, texto: "Marque a caixa para aceitar receber as ofertas." });
    iniciar(async () => {
      const r = await cadastrarLead({ nome, email, origem: "rodape", aceite, pagina: caminho, site: robo });
      if (!r.ok) return setMsg({ ok: false, texto: r.erro });
      try {
        localStorage.setItem(CHAVE_LEAD, "1");
      } catch {}
      setNome("");
      setEmail("");
      setMsg({ ok: true, texto: "Pronto! Você vai receber nossas novidades." });
    });
  };

  return (
    <form onSubmit={enviar} noValidate>
      <div className="s-nr">
        <input name="nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder={campo1} aria-label={campo1} autoComplete="name" maxLength={80} />
        <input name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={campo2} aria-label={campo2} autoComplete="email" maxLength={200} required />
        <button type="submit" disabled={ocupado}>
          {ocupado ? "Enviando…" : botao}
        </button>
      </div>
      <Armadilha valor={robo} mudar={setRobo} />
      <label>
        <input type="checkbox" name="aceite" checked={aceite} onChange={(e) => setAceite(e.target.checked)} required /> {TEXTO_CONSENTIMENTO}
      </label>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} style={{ marginTop: 8, fontWeight: 600 }}>
          {msg.texto}
        </p>
      )}
    </form>
  );
}

/* ---------------------------------------------------------------- avise-me */

export function AviseMe({ sku }: { sku: string }) {
  const caminho = usePathname();
  const [aberto, setAberto] = useState(false);
  const [email, setEmail] = useState("");
  const [ofertas, setOfertas] = useState(false);
  const [robo, setRobo] = useState("");
  const [erro, setErro] = useState("");
  const [pronto, setPronto] = useState<string | null>(null);
  const [ocupado, iniciar] = useTransition();

  if (pronto === sku)
    return (
      <p role="status" className="flex h-13 w-full items-center justify-center gap-2 rounded-full bg-snow px-4 text-center text-sm font-semibold">
        <Icon name="check" className="size-5 text-ok" /> Combinado: avisamos por e-mail quando chegar.
      </p>
    );

  if (!aberto)
    return (
      <button onClick={() => setAberto(true)} className="flex h-13 w-full items-center justify-center gap-2 rounded-full font-semibold ring-1 ring-ink">
        <Icon name="bell" className="size-5" /> Avise-me quando chegar
      </button>
    );

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    setErro("");
    iniciar(async () => {
      const r = await pedirAvisoEstoque({ sku, email, ofertas, pagina: caminho, site: robo });
      if (!r.ok) return setErro(r.erro);
      setPronto(sku);
    });
  };

  return (
    <form onSubmit={enviar} className="grid gap-2 rounded-2xl p-4 ring-1 ring-line" noValidate>
      <label htmlFor="avise-email" className="text-sm font-semibold">
        Avisamos por e-mail quando chegar
      </label>
      <div className="flex gap-2">
        <input id="avise-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Seu e-mail" autoComplete="email" className={campoCls} maxLength={200} required autoFocus />
        <button type="submit" disabled={ocupado} className="h-11 shrink-0 rounded-full bg-ink px-5 text-sm font-semibold text-white disabled:opacity-60">
          {ocupado ? "…" : "Avisar"}
        </button>
      </div>
      <Armadilha valor={robo} mudar={setRobo} />
      <label className="flex items-start gap-2 text-xs leading-snug text-muted">
        <input type="checkbox" checked={ofertas} onChange={(e) => setOfertas(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-ink)]" />
        <span>{TEXTO_CONSENTIMENTO} (opcional)</span>
      </label>
      {erro && (
        <p role="alert" className="text-sm font-semibold text-red">
          {erro}
        </p>
      )}
    </form>
  );
}
