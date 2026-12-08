/*
 * Bruning falsa para os testes de integração (Passo 11): um servidor HTTP local que responde como a
 * API documentada em docs/bruning/API-Bruning-Sistemas.md (produtos, envio e consulta de venda).
 */
import { createServer, type Server } from "node:http";

export type VendaRecebida = Record<string, unknown> & { id_venda_site: string };

export function bruningFalsa(token: string) {
  const estado = {
    produtos: [] as Record<string, unknown>[],
    porPagina: 5000,
    vendas: new Map<string, { idVenda: number; situacao: string; corpo: VendaRecebida }>(),
    /** próximas N vendas recebidas são recusadas */
    recusar: 0,
    posts: 0,
    consultas: 0,
    urls: [] as string[],
    proximoId: 500,
  };
  let servidor: Server | null = null;
  let porta = 0;

  const responder = (res: import("node:http").ServerResponse, status: number, corpo: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(corpo));
  };

  return {
    estado,
    get url() {
      return `http://127.0.0.1:${porta}`;
    },
    async iniciar() {
      servidor = createServer((req, res) => {
        const u = new URL(req.url ?? "/", "http://x");
        estado.urls.push(u.pathname + u.search);
        if (u.searchParams.get("token") !== token) return responder(res, 200, { statusCode: 401, body: "Token inválido" });
        if (u.pathname === "/v1/produtos") {
          // como a real: páginas de `porPagina` itens, a partir de 1 (sem "pagina" ou 0 = 1)
          const pagina = Math.max(1, Number(u.searchParams.get("pagina") || 1));
          return responder(res, 200, estado.produtos.slice((pagina - 1) * estado.porPagina, pagina * estado.porPagina));
        }
        if (u.pathname === "/v1/vendas" && req.method === "GET") {
          estado.consultas++;
          const id = u.searchParams.get("id_venda") ?? "";
          const v = u.searchParams.get("utiliza_id_venda_site") ? estado.vendas.get(id) : [...estado.vendas.values()].find((x) => String(x.idVenda) === id);
          return responder(res, 200, v ? [{ [`Venda_${v.idVenda}`]: { id_venda: v.idVenda, situacao: v.situacao, total_liquido: Number(v.corpo.total_liquido), itens: [] } }] : []);
        }
        if (u.pathname === "/v1/vendas" && req.method === "POST") {
          let corpo = "";
          req.on("data", (c) => (corpo += c));
          req.on("end", () => {
            estado.posts++;
            if (estado.recusar > 0) {
              estado.recusar--;
              return responder(res, 200, { statusCode: 500, body: "Erro ao inserir a venda: produto 999 não encontrado" });
            }
            const v = JSON.parse(corpo) as VendaRecebida;
            estado.vendas.set(v.id_venda_site, { idVenda: estado.proximoId++, situacao: "ABERTA", corpo: v });
            responder(res, 200, { statusCode: 200, headers: { "Access-Control-Allow-Origin": "*" }, body: "Venda inserida com sucesso!" });
          });
          return;
        }
        responder(res, 404, { message: "Not Found" });
      });
      await new Promise<void>((ok) => servidor!.listen(0, "127.0.0.1", ok));
      porta = (servidor!.address() as import("node:net").AddressInfo).port;
    },
    async parar() {
      await new Promise<void>((ok) => (servidor ? servidor.close(() => ok()) : ok()));
    },
  };
}
