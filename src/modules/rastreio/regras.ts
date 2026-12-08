/*
 * Rastreamento de marketing (Passo 26, parte 4): GA4 e Meta (Pixel + API de Conversões).
 * Regras puras: configuração, leitura dos cookies do navegador, hash dos dados pessoais e o corpo
 * dos eventos de compra enviados pelo servidor.
 *
 * LGPD: nada é carregado nem enviado sem o "Aceitar todos" do aviso de cookies. Pelo servidor vão
 * só pedidos de quem consentiu, e os dados pessoais vão em SHA-256 (exigência da Meta).
 */
import { createHash } from "node:crypto";

export type ConfigRastreio = {
  ga4Id: string | null;
  /** api_secret do Measurement Protocol (compra pelo servidor) */
  ga4Segredo: string | null;
  pixelId: string | null;
  /** token da API de Conversões */
  metaToken: string | null;
  /** código de teste do Gerenciador de Eventos (os eventos aparecem em "Testar eventos") */
  metaTeste: string | null;
  /** URL das chamadas (os testes trocam por um servidor local) */
  urlMeta: string;
  urlGa4: string;
};

const limpo = (v: string | undefined) => v?.trim() || null;

export function configRastreio(env: Record<string, string | undefined> = process.env): ConfigRastreio {
  const ga4 = limpo(env.GA4_ID);
  const pixel = limpo(env.META_PIXEL_ID);
  return {
    ga4Id: ga4 && /^G-[A-Z0-9]{4,20}$/.test(ga4) ? ga4 : null,
    ga4Segredo: limpo(env.GA4_API_SECRET),
    pixelId: pixel && /^\d{6,20}$/.test(pixel) ? pixel : null,
    metaToken: limpo(env.META_CAPI_TOKEN),
    metaTeste: limpo(env.META_CAPI_TESTE),
    urlMeta: (env.META_CAPI_URL || "https://graph.facebook.com/v21.0").replace(/\/+$/, ""),
    urlGa4: (env.GA4_MP_URL || "https://www.google-analytics.com").replace(/\/+$/, ""),
  };
}

export const metaServidorLigado = (c: ConfigRastreio) => Boolean(c.pixelId && c.metaToken);
export const ga4ServidorLigado = (c: ConfigRastreio) => Boolean(c.ga4Id && c.ga4Segredo);

/** Cookie do consentimento (o mesmo valor que o aviso guarda no navegador). */
export const COOKIE_CONSENTIMENTO = "sb_cookies";

/** O que o pedido guarda para a compra pelo servidor: consentimento e ids de navegador (sem dado pessoal). */
export type RastreioPedido = { consentiu: boolean; fbp?: string; fbc?: string; gaCliente?: string };

/** Lê os cookies da requisição. Formatos validados: valor estranho é ignorado. */
export function rastreioDosCookies(c: Record<string, string | undefined>): RastreioPedido {
  const consentiu = c[COOKIE_CONSENTIMENTO] === "todos";
  if (!consentiu) return { consentiu: false };
  const r: RastreioPedido = { consentiu: true };
  if (c._fbp && /^fb\.\d\.\d{10,13}\.\d{1,20}$/.test(c._fbp)) r.fbp = c._fbp;
  if (c._fbc && /^fb\.\d\.\d{10,13}\.[\w-]{10,500}$/.test(c._fbc)) r.fbc = c._fbc;
  // _ga = GA1.1.<id>.<tempo>: o client_id é "<id>.<tempo>"
  const ga = /^GA\d\.\d\.(\d{1,12}\.\d{9,11})$/.exec(c._ga ?? "");
  if (ga) r.gaCliente = ga[1];
  return r;
}

/* ---------------------------------------------------------------- hash (Meta) */

const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const semAcento = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Normalização da Meta: minúsculas, sem espaços nas pontas; telefone com o 55; cidade sem espaços. */
export const hashEmail = (e: string) => (e.trim() ? sha(e.trim().toLowerCase()) : undefined);
export function hashTelefone(t: string) {
  const d = t.replace(/\D/g, "");
  if (d.length < 10) return undefined;
  return sha(d.length <= 11 ? `55${d}` : d);
}
export const hashNome = (n: string) => (n.trim() ? sha(semAcento(n.trim().toLowerCase())) : undefined);
export const hashCidade = (c: string) => (c.trim() ? sha(semAcento(c.toLowerCase()).replace(/[^a-z]/g, "")) : undefined);
export const hashUf = (uf: string) => (uf.trim() ? sha(uf.trim().toLowerCase()) : undefined);
export const hashCep = (cep: string) => {
  const d = cep.replace(/\D/g, "");
  return d ? sha(d) : undefined;
};

/* ---------------------------------------------------------------- eventos de compra */

export type CompraParaRastreio = {
  pedidoId: string;
  numero: number;
  pagoEm: Date;
  totalCentavos: number;
  freteCentavos: number;
  cupomCodigo: string | null;
  clienteId: string;
  contato: { nome: string; email: string; whatsapp: string };
  endereco: { cidade: string; uf: string; cep: string } | null;
  ip: string | null;
  navegador: string | null;
  rastreio: RastreioPedido;
  itens: { id: string; nome: string; marca: string; precoCentavos: number; qtd: number }[];
};

const reais = (c: number) => Math.round(c) / 100;
/** Mesmo id no navegador e no servidor: a Meta junta os dois e não conta duas vezes. */
export const idEventoCompra = (numero: number) => `compra-${numero}`;

const semVazios = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "")) as Partial<T>;

/** Purchase na API de Conversões. */
export function eventoMetaCompra(c: CompraParaRastreio, site: string, cfg: ConfigRastreio) {
  const [primeiro, ...resto] = c.contato.nome.trim().split(/\s+/);
  const user_data = semVazios({
    em: hashEmail(c.contato.email) ? [hashEmail(c.contato.email)] : undefined,
    ph: hashTelefone(c.contato.whatsapp) ? [hashTelefone(c.contato.whatsapp)] : undefined,
    fn: hashNome(primeiro ?? ""),
    ln: hashNome(resto.join(" ")),
    ct: c.endereco ? hashCidade(c.endereco.cidade) : undefined,
    st: c.endereco ? hashUf(c.endereco.uf) : undefined,
    zp: c.endereco ? hashCep(c.endereco.cep) : undefined,
    country: sha("br"),
    external_id: sha(c.clienteId),
    client_ip_address: c.ip ?? undefined,
    client_user_agent: c.navegador ?? undefined,
    fbp: c.rastreio.fbp,
    fbc: c.rastreio.fbc,
  });
  return {
    data: [
      {
        event_name: "Purchase",
        event_time: Math.floor(c.pagoEm.getTime() / 1000),
        event_id: idEventoCompra(c.numero),
        action_source: "website",
        event_source_url: `${site.replace(/\/+$/, "")}/checkout`,
        user_data,
        custom_data: {
          currency: "BRL",
          value: reais(c.totalCentavos),
          order_id: String(c.numero),
          content_type: "product",
          content_ids: c.itens.map((i) => i.id),
          contents: c.itens.map((i) => ({ id: i.id, quantity: i.qtd, item_price: reais(i.precoCentavos) })),
          num_items: c.itens.reduce((s, i) => s + i.qtd, 0),
        },
      },
    ],
    ...(cfg.metaTeste ? { test_event_code: cfg.metaTeste } : {}),
  };
}

/** purchase no Measurement Protocol do GA4. Sem o client_id do navegador, usa um id fixo do pedido. */
export function eventoGa4Compra(c: CompraParaRastreio) {
  return {
    client_id: c.rastreio.gaCliente ?? `${c.numero}.${Math.floor(c.pagoEm.getTime() / 1000)}`,
    timestamp_micros: c.pagoEm.getTime() * 1000,
    events: [
      {
        name: "purchase",
        params: semVazios({
          transaction_id: String(c.numero),
          currency: "BRL",
          value: reais(c.totalCentavos),
          shipping: reais(c.freteCentavos),
          coupon: c.cupomCodigo ?? undefined,
          items: c.itens.map((i) => ({ item_id: i.id, item_name: i.nome, item_brand: i.marca, price: reais(i.precoCentavos), quantity: i.qtd })),
        }),
      },
    ],
  };
}

/** Espera até a próxima tentativa: 2, 4, 8, 16 min... até 1 h; depois de 5, para (só pelo painel). */
export function proximaTentativaRastreio(tentativas: number, agora: Date): Date | null {
  if (tentativas >= 5) return null;
  return new Date(agora.getTime() + Math.min(60, 2 ** tentativas) * 60_000);
}

/** Tira segredos e dígitos longos de uma mensagem de erro (log e tela). */
export function erroSeguro(t: string, segredos: (string | null)[]): string {
  let s = t;
  for (const x of segredos) if (x) s = s.split(x).join("•••");
  return s
    .replace(/(access_token|api_secret)=[^&\s"]+/gi, "$1=•••")
    .replace(/\d[\d\s().-]{7,}\d/g, "•••")
    .slice(0, 300);
}
