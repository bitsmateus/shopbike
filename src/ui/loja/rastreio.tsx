"use client";

/*
 * GA4 e Meta Pixel no navegador (Passo 26). Só carregam depois do "Aceitar todos" do aviso de
 * cookies; com "Só essenciais", nenhum script de terceiro entra na página.
 * Eventos: page_view/PageView a cada página, view_item/ViewContent, add_to_cart/AddToCart e
 * begin_checkout/InitiateCheckout. A compra (purchase/Purchase) vai pelo servidor quando o pagamento
 * é aprovado (src/modules/rastreio), com o mesmo id de evento.
 */
import { usePathname } from "next/navigation";
import { useEffect } from "react";

/** Mesmo valor guardado por AvisoCookies (localStorage "shopbike:cookies" e cookie "sb_cookies"). */
export const CHAVE_CONSENTIMENTO = "shopbike:cookies";
export const EVENTO_CONSENTIMENTO = "sb:consentimento";

type Gtag = (...args: unknown[]) => void;
type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue?: unknown[]; loaded?: boolean; version?: string; push?: unknown };
declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Gtag;
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

export function consentiuMarketing(): boolean {
  try {
    return localStorage.getItem(CHAVE_CONSENTIMENTO) === "todos";
  } catch {
    return false;
  }
}

function script(src: string) {
  if (document.querySelector(`script[src="${src}"]`)) return;
  const s = document.createElement("script");
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

function carregarGa4(id: string) {
  if (window.gtag) return;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params -- o gtag.js lê o objeto arguments
    window.dataLayer!.push(arguments);
  };
  window.gtag("js", new Date());
  window.gtag("config", id, { send_page_view: false });
  script(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`);
}

function carregarPixel(id: string) {
  if (window.fbq) return;
  // fila do fbq até o fbevents.js carregar (mesmo comportamento do código oficial da Meta)
  const f = function (...args: unknown[]) {
    if (f.callMethod) f.callMethod(...args);
    else f.queue!.push(args);
  } as Fbq;
  f.push = f;
  f.loaded = true;
  f.version = "2.0";
  f.queue = [];
  window.fbq = f;
  window._fbq = f;
  script("https://connect.facebook.net/en_US/fbevents.js");
  f("init", id);
}

export type ItemRastreio = { id: string; nome: string; marca?: string; precoCentavos: number; qtd: number };
type Evento = "view_item" | "add_to_cart" | "begin_checkout";
const META: Record<Evento, string> = { view_item: "ViewContent", add_to_cart: "AddToCart", begin_checkout: "InitiateCheckout" };

// Eventos disparados antes de o layout carregar os scripts (o efeito do filho roda antes do pai).
let pendentes: [Evento, ItemRastreio[]][] = [];
let carregado = false;

/** Manda um evento de comércio para o GA4 e o Pixel, se o cliente aceitou (senão, não faz nada). */
export function rastrear(evento: Evento, itens: ItemRastreio[]) {
  if (!consentiuMarketing() || !itens.length) return;
  if (!carregado) {
    if (pendentes.length < 20) pendentes.push([evento, itens]);
    return;
  }
  enviar(evento, itens);
}

function enviar(evento: Evento, itens: ItemRastreio[]) {
  const valor = itens.reduce((s, i) => s + i.precoCentavos * i.qtd, 0) / 100;
  window.gtag?.("event", evento, { currency: "BRL", value: valor, items: itens.map((i) => ({ item_id: i.id, item_name: i.nome, item_brand: i.marca, price: i.precoCentavos / 100, quantity: i.qtd })) });
  window.fbq?.("track", META[evento], { currency: "BRL", value: valor, content_type: "product", content_ids: itens.map((i) => i.id), contents: itens.map((i) => ({ id: i.id, quantity: i.qtd })) });
}

/** Fica no layout da loja: carrega os scripts com o consentimento e conta as páginas vistas. */
export function Rastreio({ ga4Id, pixelId }: { ga4Id: string | null; pixelId: string | null }) {
  const caminho = usePathname();

  useEffect(() => {
    if (!ga4Id && !pixelId) return;
    const ligar = () => {
      if (!consentiuMarketing()) return;
      if (ga4Id) carregarGa4(ga4Id);
      if (pixelId) carregarPixel(pixelId);
      carregado = true;
      paginaVista();
      const fila = pendentes;
      pendentes = [];
      for (const [e, i] of fila) enviar(e, i);
    };
    ligar();
    window.addEventListener(EVENTO_CONSENTIMENTO, ligar);
    return () => window.removeEventListener(EVENTO_CONSENTIMENTO, ligar);
  }, [ga4Id, pixelId]);

  useEffect(() => {
    if (consentiuMarketing()) paginaVista();
  }, [caminho]);

  return null;
}

let ultimaPagina = "";
function paginaVista() {
  const url = location.pathname + location.search;
  if (url === ultimaPagina) return;
  ultimaPagina = url;
  window.gtag?.("event", "page_view", { page_location: location.href, page_title: document.title });
  window.fbq?.("track", "PageView");
}
