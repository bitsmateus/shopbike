import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema } from "@/db";
import { adicionarItem, confirmarPagamento, criarCarrinho, criarPedido } from "@/modules/pedidos/repositorio";
import { db } from "@/test/apoio";
import { admin, entrada, formaTabela, ipUnico, novoProduto } from "@/test/loja";
import { painelRastreio, rotinaRastreio } from "./repositorio";

const TOKEN = `capi${Date.now()}`;
const SEGREDO = `mp${Date.now()}`;
const chamadas: { url: string; corpo: Record<string, unknown> }[] = [];
let falharMeta = 0;
let servidor: Server;
const antes: Record<string, string | undefined> = {};

beforeAll(async () => {
  servidor = createServer((req, res) => {
    let t = "";
    req.on("data", (c) => (t += c));
    req.on("end", () => {
      chamadas.push({ url: req.url ?? "", corpo: JSON.parse(t || "{}") });
      if ((req.url ?? "").includes("/events") && falharMeta > 0) {
        falharMeta--;
        res.writeHead(400, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: { message: `Invalid parameter (token ${TOKEN})` } }));
      }
      res.writeHead((req.url ?? "").startsWith("/mp/") ? 204 : 200, { "content-type": "application/json" });
      res.end((req.url ?? "").startsWith("/mp/") ? "" : JSON.stringify({ events_received: 1 }));
    });
  });
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(servidor.address() as import("node:net").AddressInfo).port}`;
  const env = { GA4_ID: "G-TESTE12345", GA4_API_SECRET: SEGREDO, META_PIXEL_ID: "1234567890", META_CAPI_TOKEN: TOKEN, META_CAPI_URL: `${url}/v21.0`, GA4_MP_URL: url, META_CAPI_TESTE: "" };
  for (const [k, v] of Object.entries(env)) {
    antes[k] = process.env[k];
    process.env[k] = v;
  }
});
afterAll(async () => {
  for (const [k, v] of Object.entries(antes)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await new Promise<void>((ok) => servidor.close(() => ok()));
});

async function pedidoPago(rastreio: { consentiu: boolean; fbp?: string; gaCliente?: string }) {
  const u = await admin();
  const { variacaoId } = await novoProduto(u, { preco: 45_000, estoque: 5 });
  const car = await criarCarrinho();
  const a = await adicionarItem(car, variacaoId, 1);
  if (!a.ok) throw new Error(a.erro);
  const r = await criarPedido(car, await entrada(car, await formaTabela(u)), { ip: ipUnico(), navegador: "Mozilla/5.0 Teste", rastreio });
  if (!r.ok) throw new Error(r.erro);
  const [p] = await db().select().from(schema.pedido).where(eq(schema.pedido.numero, r.numero));
  expect((await confirmarPagamento(p.id, "Pix recebido", { tipo: "sistema" })).ok).toBe(true);
  return p;
}
const fila = (pedidoId: string) => db().select().from(schema.conversaoEnvio).where(eq(schema.conversaoEnvio.pedidoId, pedidoId));

describe("compra pelo servidor (Meta e GA4)", () => {
  it("pedido de quem aceitou vai para os dois; sem consentimento não vai; erro 400 da Meta não vaza o token", async () => {
    const com = await pedidoPago({ consentiu: true, fbp: "fb.1.1733600000000.123456789", gaCliente: "111.1733600000" });
    const sem = await pedidoPago({ consentiu: false });
    expect(com.rastreio).toEqual({ consentiu: true, fbp: "fb.1.1733600000000.123456789", gaCliente: "111.1733600000" });

    falharMeta = 1;
    chamadas.length = 0;
    await rotinaRastreio();
    expect(await fila(sem.id)).toEqual([]);
    const [metaErro] = (await fila(com.id)).filter((f) => f.destino === "meta");
    expect(metaErro.situacao).toBe("erro");
    expect(metaErro.ultimoErro).toContain("respondeu 400");
    expect(metaErro.ultimoErro).not.toContain(TOKEN);
    // 400 não repete sozinho
    expect(metaErro.proximaTentativa).toBeNull();
    const ga4 = chamadas.find((c) => c.url.startsWith("/mp/collect"))!;
    expect(ga4.url).toContain("measurement_id=G-TESTE12345");
    expect(ga4.corpo).toMatchObject({ client_id: "111.1733600000", events: [{ name: "purchase", params: { transaction_id: String(com.numero), currency: "BRL" } }] });

    // volta para a fila (como o botão do painel faria) e envia
    await db()
      .update(schema.conversaoEnvio)
      .set({ proximaTentativa: new Date() })
      .where(and(eq(schema.conversaoEnvio.pedidoId, com.id), eq(schema.conversaoEnvio.destino, "meta")));
    chamadas.length = 0;
    await rotinaRastreio();
    const meta = chamadas.find((c) => c.url.includes("/1234567890/events"))!;
    expect(meta.url).toContain(`access_token=${TOKEN}`);
    const evento = (meta.corpo.data as Record<string, unknown>[])[0];
    expect(evento).toMatchObject({ event_name: "Purchase", event_id: `compra-${com.numero}` });
    expect(JSON.stringify(meta.corpo)).not.toContain("ana@exemplo.com");
    expect((await fila(com.id)).every((f) => f.situacao === "enviado")).toBe(true);

    // o log não leva token, segredo nem dado pessoal
    const logs = JSON.stringify(await db().select().from(schema.integracaoLog).where(eq(schema.integracaoLog.pedidoId, com.id)));
    expect(logs).not.toMatch(new RegExp(`${TOKEN}|${SEGREDO}|ana@exemplo`));

    const painel = await painelRastreio();
    expect(painel.meta.servidor && painel.ga4.servidor).toBe(true);
    expect(painel.meta.fila.enviado).toBeGreaterThanOrEqual(1);
  });
});
