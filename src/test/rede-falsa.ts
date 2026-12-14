/*
 * e.Rede falsa para os testes (Passo 17): servidor HTTP local que responde como a API v2 com OAuth2
 * (token, autorização sem captura, 3DS, consulta, captura e cancelamento). Também serve para o teste
 * prático no Docker (scripts de teste apontam REDE_TOKEN_URL e REDE_API_URL para ela).
 * Pix (Passo 18): cobrança com QR, consulta pendente/paga/vencida e o aviso (webhook) para a loja;
 * no navegador, /pix/{tid}/pagar paga o QR.
 * Guarda só o final do cartão de cada transação, nunca o número.
 */
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { horaDeBrasilia } from "../modules/pagamentos/pix-regras";

export type ModoRede = "aprovar" | "recusar" | "3ds" | "parcelas" | "sem_resposta" | "cvv_errado";

export type TransacaoFalsa = {
  tid: string;
  referencia: string;
  valor: number;
  parcelas: number;
  capture: boolean;
  final: string;
  tresDS: boolean;
  /** pending (esperando o banco) | approved | denied | captured | canceled */
  status: "pending" | "approved" | "denied" | "captured" | "canceled";
  codigo: string;
  mensagem: string;
  tresDSCodigo?: string;
  /** quanto já foi estornado de uma transação capturada */
  estornado?: number;
  /** para onde a página do banco devolve o cliente */
  urls?: { ok: string; falha: string };
  /** cobrança Pix: o vencimento do QR (como veio no pedido) */
  pix?: { vence: string };
};

export type ModoPix = "gerar" | "recusar" | "sem_resposta" | "sem_permissao";

export function redeFalsa(o: { pv: string; token: string }) {
  const estado = {
    modo: "aprovar" as ModoRede,
    /** modo só para o cartão com este final (2 cartões: um aprova, o outro recusa) */
    modoPorFinal: new Map<string, ModoRede>(),
    transacoes: [] as TransacaoFalsa[],
    chamadas: [] as { metodo: string; rota: string }[],
    /** próximas N capturas / cancelamentos respondem 503 */
    falharCaptura: 0,
    falharCancelamento: 0,
    /** próximas N consultas respondem 503 */
    falharConsulta: 0,
    tokensEmitidos: new Set<string>(),
    /** tokens que a Rede considera vencidos (responde 401) */
    tokensVencidos: new Set<string>(),
    /** campos do último corpo de autorização, sem os do cartão */
    ultimoCorpo: null as Record<string, unknown> | null,
    modoPix: "gerar" as ModoPix,
    /** endereço do aviso do Pix na loja (o /pix/{tid}/pagar avisa a loja, como a Rede) */
    avisoPix: "",
  };
  let servidor: Server | null = null;
  let porta = 0;

  const responder = (res: ServerResponse, status: number, corpo: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(corpo));
  };
  const corpoConsultaPix = (t: TransacaoFalsa) =>
    t.status === "pending" && t.pix && t.pix.vence < horaDeBrasilia(new Date())
      ? { returnCode: "3036", returnMessage: "QrCode Expired" }
      : t.status === "pending"
        ? { qrCodeResponse: { status: "Pending", returnCode: "00", dateTimeExpiration: t.pix!.vence } }
        : { authorization: { tid: t.tid, reference: t.referencia, amount: t.valor, status: t.status === "canceled" ? "Canceled" : "Approved", returnCode: "00", returnMessage: "Success." } };
  const corpoConsulta = (t: TransacaoFalsa) => ({
    authorization: { tid: t.tid, reference: t.referencia, amount: t.valor, installments: t.parcelas, status: t.status === "captured" || t.status === "approved" ? "Approved" : t.status === "pending" ? "Pending" : t.status === "canceled" ? "Canceled" : "Denied", returnCode: t.codigo, returnMessage: t.mensagem, nsu: t.status === "denied" ? undefined : "123456", authorizationCode: t.codigo === "00" ? "AUT001" : undefined },
    ...(t.tresDS ? { threeDSecure: { returnCode: t.tresDSCodigo ?? "200", returnMessage: t.tresDSCodigo === "203" ? "Authentication failed" : "Success" } } : {}),
  });

  function tratar(req: IncomingMessage, res: ServerResponse, texto: string) {
    const url = new URL(req.url ?? "/", "http://x");
    estado.chamadas.push({ metodo: req.method ?? "", rota: url.pathname });
    if (url.pathname === "/oauth2/token" && req.method === "POST") {
      const esperado = `Basic ${Buffer.from(`${o.pv}:${o.token}`).toString("base64")}`;
      if (req.headers.authorization !== esperado || !texto.includes("grant_type=client_credentials")) return responder(res, 401, { error: "invalid_client", error_description: "Bad credentials" });
      const t = randomBytes(12).toString("hex");
      estado.tokensEmitidos.add(t);
      return responder(res, 200, { access_token: t, token_type: "Bearer", expires_in: 1440 });
    }
    // página do banco (3DS) para o teste no navegador: autentica ou falha e devolve à loja
    const banco = /^\/banco\/([A-Za-z0-9]+)(?:\/(ok|falha))?$/.exec(url.pathname);
    // "app do banco" do Pix, para o teste no navegador: paga o QR e avisa a loja
    const pagarPix = /^\/pix\/([A-Za-z0-9]+)\/pagar$/.exec(url.pathname);
    if (pagarPix) {
      const t = estado.transacoes.find((x) => x.tid === pagarPix[1] && x.pix);
      if (!t) return responder(res, 404, {});
      this_.pagarPix(t.tid);
      return void this_.avisar(t.tid).then(() => responder(res, 200, { pago: true }));
    }
    if (banco) {
      const t = estado.transacoes.find((x) => x.tid === banco[1]);
      if (!t?.urls) return responder(res, 404, {});
      if (banco[2]) {
        this_.autenticar(t.tid, banco[2] === "ok");
        res.writeHead(303, { location: banco[2] === "ok" ? t.urls.ok : t.urls.falha });
        return res.end();
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(`<!doctype html><title>Banco (teste)</title><h1>Banco falso: autenticar a compra?</h1><a id="ok" href="/banco/${t.tid}/ok">Autenticar</a> <a id="falha" href="/banco/${t.tid}/falha">Falhar</a>`);
    }
    const bearer = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    if (!estado.tokensEmitidos.has(bearer) || estado.tokensVencidos.has(bearer)) return responder(res, 401, { message: "Unauthorized" });
    const base = "/v2/transactions";
    if (!url.pathname.startsWith(base)) return responder(res, 404, {});
    const resto = url.pathname.slice(base.length).split("/").filter(Boolean);

    if (req.method === "POST" && resto.length === 0) {
      const c = JSON.parse(texto) as Record<string, unknown>;
      // guarda o corpo sem os campos do cartão
      const semCartao = Object.fromEntries(Object.entries(c).filter(([k]) => !["cardNumber", "securityCode", "expirationMonth", "expirationYear", "cardholderName"].includes(k)));
      const cardNumber = c.cardNumber;
      estado.ultimoCorpo = semCartao;
      if (estado.transacoes.some((t) => t.referencia === c.reference)) return responder(res, 400, { returnCode: "58", returnMessage: "Reference: Already exists" });
      if (c.kind === "pix") {
        if (estado.modoPix === "sem_permissao") return responder(res, 403, { message: "Forbidden" });
        if (estado.modoPix === "recusar") return responder(res, 400, { returnCode: "3025", returnMessage: "Pix: Invalid request" });
        const vence = String((c.qrCode as { dateTimeExpiration?: string } | undefined)?.dateTimeExpiration ?? "");
        const t: TransacaoFalsa = { tid: `${Date.now()}${randomBytes(3).toString("hex")}`.replace(/[^0-9a-f]/g, ""), referencia: String(c.reference), valor: Number(c.amount), parcelas: 1, capture: true, final: "", tresDS: false, status: "pending", codigo: "00", mensagem: "Success.", pix: { vence } };
        estado.transacoes.push(t);
        if (estado.modoPix === "sem_resposta") return responder(res, 500, { message: "Internal error" });
        return responder(res, 201, { reference: t.referencia, tid: t.tid, amount: t.valor, qrCodeResponse: { dateTimeExpiration: `${vence}-03:00`, qrCodeData: `00020101021226850014br.gov.bcb.pix2563qrcode.teste/${t.tid}5204000053039865802BR5908SHOPBIKE6007TUBARAO62070503***6304ABCD`, qrCodeImage: "iVBORw0KGgo=" }, returnCode: "00", returnMessage: "Success." });
      }
      const t: TransacaoFalsa = {
        tid: `TID${randomBytes(6).toString("hex")}`,
        referencia: String(c.reference),
        valor: Number(c.amount),
        parcelas: Number(c.installments),
        capture: Boolean(c.capture),
        final: String(cardNumber).slice(-4),
        tresDS: Boolean(c.threeDSecure),
        status: "approved",
        codigo: "00",
        mensagem: "Success.",
      };
      const modo = estado.modoPorFinal.get(t.final) ?? estado.modo;
      if (modo === "recusar") Object.assign(t, { status: "denied", codigo: "101", mensagem: "Unauthorized. Problems on the card, contact the issuer." });
      if (modo === "cvv_errado") Object.assign(t, { status: "denied", codigo: "119", mensagem: "SecurityCode: Invalid parameter format." });
      if (modo === "parcelas") Object.assign(t, { status: "denied", codigo: "57", mensagem: "Installments: Invalid value." });
      estado.transacoes.push(t);
      // a Rede aprovou, mas a resposta se perdeu no caminho
      if (modo === "sem_resposta") return responder(res, 500, { message: "Internal error" });
      if (modo === "3ds" && t.tresDS) {
        const urls = (c.urls as { kind: string; url: string }[]) ?? [];
        t.urls = { ok: urls.find((u) => u.kind === "threeDSecureSuccess")?.url ?? "", falha: urls.find((u) => u.kind === "threeDSecureFailure")?.url ?? "" };
        Object.assign(t, { status: "pending", codigo: "220", mensagem: "Transaction request with authentication received. Redirect URL sent" });
        return responder(res, 200, { reference: t.referencia, tid: t.tid, returnCode: "220", returnMessage: t.mensagem, threeDSecure: { embedded: true, url: `http://127.0.0.1:${porta}/banco/${t.tid}` } });
      }
      return responder(res, t.codigo === "00" ? 201 : 402, { reference: t.referencia, tid: t.tid, nsu: t.codigo === "00" ? "123456" : undefined, authorizationCode: t.codigo === "00" ? "AUT001" : undefined, returnCode: t.codigo, returnMessage: t.mensagem });
    }
    if (req.method === "GET") {
      if (estado.falharConsulta > 0) {
        estado.falharConsulta--;
        return responder(res, 503, { message: "Service unavailable" });
      }
      const t = resto[0] ? estado.transacoes.find((x) => x.tid === resto[0]) : estado.transacoes.find((x) => x.referencia === url.searchParams.get("reference"));
      if (t?.pix) {
        const corpo = corpoConsultaPix(t);
        return responder(res, "returnCode" in corpo ? 400 : 200, corpo);
      }
      return t ? responder(res, 200, corpoConsulta(t)) : responder(res, 404, { returnCode: "78", returnMessage: "Transaction does not exist." });
    }
    const t = estado.transacoes.find((x) => x.tid === resto[0]);
    if (!t) return responder(res, 404, { returnCode: "78", returnMessage: "Transaction does not exist." });
    if (req.method === "PUT" && resto.length === 1) {
      if (estado.falharCaptura > 0) {
        estado.falharCaptura--;
        return responder(res, 503, { message: "Service unavailable" });
      }
      if (t.status !== "approved") return responder(res, 400, { returnCode: "79", returnMessage: "Transaction not approved or already captured." });
      const valor = Number((JSON.parse(texto || "{}") as { amount?: number }).amount);
      if (valor !== t.valor) return responder(res, 400, { returnCode: "80", returnMessage: "Amount: Invalid value." });
      t.status = "captured";
      return responder(res, 200, { reference: t.referencia, tid: t.tid, nsu: "123456", returnCode: "00", returnMessage: "Success." });
    }
    if (req.method === "POST" && resto[1] === "refunds") {
      if (estado.falharCancelamento > 0) {
        estado.falharCancelamento--;
        return responder(res, 503, { message: "Service unavailable" });
      }
      if (t.status === "canceled") return responder(res, 400, { returnCode: "355", returnMessage: "Transaction already cancelled." });
      // capturada: estorno parcial ou total, até o valor da transação
      if (t.status === "captured") {
        const valor = Number((JSON.parse(texto || "{}") as { amount?: number }).amount);
        if (!(valor > 0) || (t.estornado ?? 0) + valor > t.valor) return responder(res, 400, { returnCode: "351", returnMessage: "Amount: Invalid value." });
        t.estornado = (t.estornado ?? 0) + valor;
        if (t.estornado === t.valor) t.status = "canceled";
        return responder(res, 200, { refundId: randomBytes(4).toString("hex"), tid: t.tid, returnCode: "359", returnMessage: "Refund successful." });
      }
      t.status = "canceled";
      return responder(res, 200, { refundId: randomBytes(4).toString("hex"), tid: t.tid, returnCode: "359", returnMessage: "Refund successful." });
    }
    responder(res, 404, {});
  }

  const this_ = {
    estado,
    get url() {
      return `http://127.0.0.1:${porta}`;
    },
    /** O cliente terminou (ou não) a autenticação na página do banco. */
    autenticar(tid: string, ok: boolean) {
      const t = estado.transacoes.find((x) => x.tid === tid);
      if (!t) throw new Error(`transação ${tid} não existe`);
      Object.assign(t, ok ? { status: "approved", codigo: "00", mensagem: "Success.", tresDSCodigo: "200" } : { status: "denied", codigo: "1", mensagem: "Authentication failed.", tresDSCodigo: "203" });
    },
    transacao: (referencia: string) => estado.transacoes.find((t) => t.referencia === referencia),
    /** quem pagou leu o QR no app do banco */
    pagarPix(tid: string) {
      const t = estado.transacoes.find((x) => x.tid === tid && x.pix);
      if (!t) throw new Error(`Pix ${tid} não existe`);
      t.status = "approved";
    },
    /** a Rede avisa a loja (webhook) que a cobrança mudou */
    async avisar(tid: string, evento = "PV.UPDATE_TRANSACTION_PIX") {
      if (!estado.avisoPix) return 0;
      const r = await fetch(estado.avisoPix, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ merchantId: o.pv, events: [evento], data: { id: tid, txid: tid } }) }).catch(() => null);
      return r?.status ?? 0;
    },
    /** `todas`: escuta em 0.0.0.0 (o container da loja chama por host.docker.internal) */
    async iniciar(op: { todas?: boolean; porta?: number } = {}) {
      servidor = createServer((req, res) => {
        let texto = "";
        req.on("data", (c) => (texto += c));
        req.on("end", () => tratar(req, res, texto));
      });
      await new Promise<void>((ok) => servidor!.listen(op.porta ?? 0, op.todas ? "0.0.0.0" : "127.0.0.1", ok));
      porta = (servidor!.address() as import("node:net").AddressInfo).port;
    },
    async parar() {
      await new Promise<void>((ok) => (servidor ? servidor.close(() => ok()) : ok()));
    },
  };
  return this_;
}
