/*
 * CRM NX (Z-PRO) falso para os testes de integração (Passo 26): servidor HTTP local que responde
 * como a API externa documentada na coleção Z-PRO (createOpportunity e addTagContact).
 */
import { createServer, type Server } from "node:http";

export type ChamadaNx = { rota: string; auth: string; corpo: Record<string, unknown> };

export function nxFalsa(apiId: string) {
  const estado = {
    chamadas: [] as ChamadaNx[],
    /** próximas N oportunidades respondem com este status (ex.: 503, 400) */
    falhar: { vezes: 0, status: 503, corpo: { error: "ERR_INTERNAL" } as unknown },
    proximoId: 900,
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
        let texto = "";
        req.on("data", (c) => (texto += c));
        req.on("end", () => {
          const prefixo = `/v2/api/external/${apiId}/`;
          const rota = (req.url ?? "").startsWith(prefixo) ? (req.url ?? "").slice(prefixo.length) : "";
          const corpo = texto ? (JSON.parse(texto) as Record<string, unknown>) : {};
          estado.chamadas.push({ rota, auth: req.headers.authorization ?? "", corpo });
          if (rota === "createOpportunity") {
            if (estado.falhar.vezes > 0) {
              estado.falhar.vezes--;
              return responder(res, estado.falhar.status, estado.falhar.corpo);
            }
            return responder(res, 200, { id: estado.proximoId++, name: corpo.name });
          }
          if (rota === "addTagContact") return responder(res, 200, { message: "ok" });
          responder(res, 404, { error: "ERR_NOT_FOUND" });
        });
      });
      await new Promise<void>((ok) => servidor!.listen(0, "127.0.0.1", ok));
      porta = (servidor!.address() as import("node:net").AddressInfo).port;
    },
    async parar() {
      await new Promise<void>((ok) => (servidor ? servidor.close(() => ok()) : ok()));
    },
  };
}
