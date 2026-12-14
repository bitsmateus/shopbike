import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { avisoDaRede } from "@/modules/pagamentos/pix";
import { lerAvisoPix } from "@/modules/pagamentos/pix-regras";
import { limitador } from "@/modules/pagamentos/regras";

export const dynamic = "force-dynamic";

/*
 * Aviso da Rede sobre o Pix (webhook, Passo 18): eventos PV.UPDATE_TRANSACTION_PIX e PV.REFUND_PIX.
 * O aviso NÃO vale como pagamento: só diz qual cobrança mudou, e o sistema consulta a Rede pelo TID.
 * Por isso um aviso falso não marca nada como pago. Fica fora da senha da homologação (proxy.ts).
 * REDE_PIX_AVISO_CHAVE (opcional): se a Rede mandar um cabeçalho Authorization fixo, ele é conferido.
 */
const Corpo = z.record(z.string(), z.unknown());
const porIp = limitador(120, 60_000);

function chaveConfere(req: Request) {
  const esperada = process.env.REDE_PIX_AVISO_CHAVE;
  if (!esperada) return true;
  const veio = Buffer.from(req.headers.get("authorization") ?? "");
  const certa = Buffer.from(esperada);
  return veio.length === certa.length && timingSafeEqual(veio, certa);
}

export async function POST(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  if (ip && porIp(ip)) return Response.json({ erro: "Muitas chamadas." }, { status: 429 });
  if (!chaveConfere(req)) return Response.json({ erro: "Não autorizado." }, { status: 401 });
  const corpo = Corpo.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return Response.json({ erro: "Corpo inválido." }, { status: 400 });
  const { tid, eventos } = lerAvisoPix(corpo.data);
  if (tid) {
    try {
      const achou = await avisoDaRede(tid);
      if (!achou) console.log(JSON.stringify({ nivel: "aviso", evento: "rede.pix_aviso_desconhecido", eventos }));
    } catch {
      // a rotina de cada minuto confere de novo; a Rede não precisa repetir
      console.log(JSON.stringify({ nivel: "erro", evento: "rede.pix_aviso_falhou", eventos }));
    }
  }
  return Response.json({ ok: true });
}
