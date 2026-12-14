import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { reais } from "@/lib/format";
import { ROTULO_FORMA, ROTULO_STATUS } from "@/modules/pedidos";
import { pedidoPorToken } from "@/modules/pedidos/repositorio";
import { pixDisponivel } from "@/modules/pagamentos/pix";
import { resolverPagamento, situacaoDoCartao } from "@/modules/pagamentos/repositorio";
import { Icon } from "@/ui/icons";
import { CartaoPedido } from "@/ui/loja/cartao-pedido";
import { PixPedido } from "@/ui/loja/pix-pedido";

export const metadata: Metadata = { title: "Seu pedido", robots: { index: false, follow: false } };

type Props = { params: Promise<{ token: string }> };

/** Tela do pedido pelo link secreto (token): status, itens e valores. Sem CPF, e-mail mascarado. */
export default async function PedidoConcluido({ params }: Props) {
  const { token } = await params;
  let p = await pedidoPorToken(token);
  if (!p) notFound();
  // cartão esperando o banco (3DS) ou sem resposta da Rede: confere antes de mostrar
  let cartao = p.formaPagamento === "cartao" && p.status === "aguardando_pagamento" ? await situacaoDoCartao(token) : null;
  if (cartao?.pendentes.length) {
    for (const id of cartao.pendentes) await resolverPagamento(id);
    p = (await pedidoPorToken(token)) ?? p;
    cartao = p.status === "aguardando_pagamento" ? await situacaoDoCartao(token) : null;
  }

  const aguardando = p.status === "aguardando_pagamento";
  /** pago, mas retido para conferência do antifraude (o cliente não vê nota nem motivo) */
  const conferindo = p.status === "em_analise";
  /** barrado pelo antifraude: a página não conta o motivo */
  const barrado = p.status === "bloqueado";
  const cancelado = p.status === "cancelado" || barrado;
  const pix = p.formaPagamento === "pix";
  const retirada = p.formaPagamento === "retirada";
  const pago = !aguardando && !cancelado;
  const etapas: [string, boolean][] = [
    ["Pedido recebido", true],
    [pix ? "Pix pago" : retirada ? "Pago na loja" : "Pagamento aprovado", pago],
    ["Em separação", ["em_separacao", "faturado", "enviado", "entregue"].includes(p.status)],
    ["Nota fiscal", ["faturado", "enviado", "entregue"].includes(p.status)],
    p.frete.tipo === "retirada" ? ["Pronto para retirar", p.status === "entregue" || Boolean(p.envio?.pronto)] : ["Enviado", ["enviado", "entregue"].includes(p.status)],
  ];
  // hoje só a hora; outro dia (link de pagamento reserva por até 7 dias) também a data
  const dia = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const expira = p.expiraEm
    ? new Date(p.expiraEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", ...(dia(new Date(p.expiraEm)) !== dia(new Date()) ? { day: "2-digit", month: "2-digit" } : {}) })
    : null;

  return (
    <div className="container-loja max-w-3xl pt-10">
      <div className="text-center">
        <div className={`mx-auto grid size-16 place-items-center rounded-full ${cancelado ? "bg-snow" : aguardando ? "bg-warn-50" : "bg-ok-50"}`}>
          <Icon name={cancelado ? "close" : aguardando ? (pix ? "pix" : retirada ? "store" : "card") : "check"} className={`size-8 ${cancelado ? "text-faint" : aguardando ? "text-warn" : "text-ok"}`} />
        </div>
        <h1 className="mt-5 text-3xl font-bold tracking-tight md:text-4xl">
          {barrado ? "Não conseguimos concluir este pedido" : cancelado ? "Pedido cancelado" : aguardando ? `Pedido recebido, ${p.nome}!` : conferindo ? "Pagamento recebido!" : "Pedido confirmado!"}
        </h1>
        <p className="mt-2 text-muted">
          Pedido <strong className="text-ink">#{p.numero}</strong>
          {!barrado && ` · ${conferindo ? "Em conferência" : ROTULO_STATUS[p.status]}`}
        </p>
      </div>

      {aguardando && (
        <div className="mt-8 rounded-[28px] p-6 ring-1 ring-line" role="status">
          <p className="text-sm text-muted">Valor a pagar ({ROTULO_FORMA[p.formaPagamento]}{p.formaPagamento === "cartao" && p.parcelas > 1 ? ` em ${p.parcelas}x` : ""})</p>
          <p className="text-3xl font-bold tabular">{reais(p.totalCentavos)}</p>
          {expira && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-warn-50 px-3 py-1 text-xs font-semibold text-warn">
              <Icon name="clock" className="size-3.5" /> Reservamos seus produtos até {expira}
            </p>
          )}
          {retirada ? (
            <p className="mt-4 text-sm text-muted">Venha retirar na loja e pague na hora (Pix, cartão ou dinheiro). Leve um documento com foto.</p>
          ) : cartao?.faltaPix && pixDisponivel() ? (
            <div className="mt-5">
              <p className="flex items-start gap-2 rounded-2xl bg-ok-50 p-4 text-sm" role="status">
                <Icon name="check" className="mt-0.5 size-4 shrink-0 text-ok" />
                <span>
                  {cartao.faltaPix.finais.length > 1 ? `Cartões finais ${cartao.faltaPix.finais.join(" e ")} autorizados` : `Cartão final ${cartao.faltaPix.finais[0]} autorizado`}: {reais(cartao.faltaPix.cartaoCentavos)}. Falta pagar <strong>{reais(cartao.faltaPix.pixCentavos)}</strong> no Pix. {cartao.faltaPix.finais.length > 1 ? "Os cartões só são cobrados quando o Pix for pago; sem o Pix no prazo, as autorizações são canceladas." : "O cartão só é cobrado quando o Pix for pago; sem o Pix no prazo, a autorização é cancelada."}
                </span>
              </p>
              <PixPedido token={token} />
            </div>
          ) : cartao?.faltaPix ? (
            <p className="mt-4 text-sm text-muted">O Pix está indisponível no momento. Fale com a gente no WhatsApp que finalizamos por lá.</p>
          ) : cartao?.disponivel ? (
            <CartaoPedido
              token={token}
              totalCentavos={p.totalCentavos}
              parcelas={p.parcelas}
              emCurso={cartao.emCurso}
              autenticar={cartao.autenticar}
              doisCartoes={cartao.doisCartoes}
              pixECartao={cartao.pixECartao && pixDisponivel()}
              tentativasRestantes={cartao.tentativasRestantes}
              ultimaRecusa={cartao.ultimaRecusa}
            />
          ) : cartao ? (
            <p className="mt-4 text-sm text-muted">O pagamento com cartão está indisponível no momento. Fale com a gente no WhatsApp que finalizamos por lá.</p>
          ) : pix && pixDisponivel() ? (
            <PixPedido token={token} />
          ) : (
            <p className="mt-4 text-sm text-muted">O Pix está indisponível no momento. Fale com a gente no WhatsApp que finalizamos por lá.</p>
          )}
        </div>
      )}
      {p.documento && !p.documento.enviado && (
        <div className="mt-6 rounded-[28px] bg-warn-50 p-6 text-center" role="status">
          <p className="font-bold">Falta só confirmar que é você</p>
          <p className="mt-1 text-sm text-ink-2">Para liberar o pedido com segurança, envie uma foto do seu documento e uma selfie segurando o documento.</p>
          <Link href={p.documento.caminho} className="mt-4 inline-flex h-11 items-center rounded-full bg-red px-6 text-sm font-semibold text-white hover:bg-red-600">
            Enviar documento
          </Link>
        </div>
      )}
      {conferindo && !(p.documento && !p.documento.enviado) && (
        <p className="mt-6 rounded-[28px] bg-snow p-6 text-center text-sm text-muted" role="status">
          {p.documento?.enviado ? "Recebemos o seu documento. Estamos conferindo e avisamos assim que o pedido seguir." : "Estamos conferindo o pedido antes de separar, como fazemos com parte das compras para a sua segurança. Avisamos assim que ele seguir."}
        </p>
      )}
      {barrado && (
        <p className="mt-6 text-center text-sm text-muted" role="status">
          Fale com a gente no WhatsApp ou no telefone da loja que finalizamos por lá.
        </p>
      )}
      {cancelado && !barrado && (
        <p className="mt-6 text-center text-sm text-muted">
          {p.estorno === "feito" ? "O valor pago já foi devolvido para você." : p.estorno === "pendente" ? "O valor pago será devolvido na mesma forma de pagamento. Qualquer dúvida, fale com a gente no WhatsApp." : "Os produtos voltaram para o estoque. Se ainda quiser, é só fazer um novo pedido."}
        </p>
      )}

      {!cancelado && (
        <div className="mt-8 rounded-[28px] bg-snow p-6">
          <h2 className="font-bold">Acompanhe seu pedido</h2>
          <ol className="mt-5 grid gap-4 sm:grid-cols-5">
            {etapas.map(([t, feito], i) => (
              <li key={t} className="flex items-center gap-3 sm:flex-col sm:text-center">
                <span className={`grid size-9 shrink-0 place-items-center rounded-full text-sm font-bold ${feito ? "bg-ink text-white" : "bg-white text-faint ring-1 ring-line-2"}`}>{feito ? <Icon name="check" className="size-4" /> : i + 1}</span>
                <span className={`text-sm ${feito ? "font-semibold" : "text-muted"}`}>{t}</span>
              </li>
            ))}
          </ol>
          {p.envio?.codigo && (
            <div className="mt-5 rounded-[20px] bg-white p-4 ring-1 ring-line">
              <p className="text-sm text-muted">Enviado por {p.envio.transportadora}</p>
              <p className="mt-1 text-lg font-bold tracking-wide tabular">{p.envio.codigo}</p>
              {p.envio.link && (
                <a href={p.envio.link} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold underline underline-offset-4">
                  Rastrear nos Correios <Icon name="chevronRight" className="size-3.5" />
                </a>
              )}
            </div>
          )}
          {p.frete.tipo === "retirada" && p.envio?.pronto && p.status !== "entregue" && (
            <p className="mt-5 rounded-[20px] bg-white p-4 text-sm ring-1 ring-line">
              <strong>Seu pedido está pronto para retirar</strong> na loja. Traga um documento com foto do titular.
            </p>
          )}
        </div>
      )}

      <div className="mt-8 rounded-[28px] p-6 ring-1 ring-line">
        <h2 className="font-bold">Itens</h2>
        <ul className="mt-4 divide-y divide-line text-sm">
          {p.itens.map((i) => (
            <li key={i.sku} className="flex justify-between gap-3 py-3">
              <span>
                <span className="font-medium">
                  {i.qtd}× {i.nome}
                </span>
                <span className="block text-xs text-muted">{i.variacaoTexto}</span>
              </span>
              <span className="font-semibold tabular">{reais(i.precoUnitarioCentavos * i.qtd)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-4 space-y-2 border-t border-line pt-4 text-sm tabular">
          <div className="flex justify-between">
            <dt className="text-muted">Subtotal</dt>
            <dd>{reais(p.subtotalCentavos)}</dd>
          </div>
          {p.descontoCupomCentavos > 0 && (
            <div className="flex justify-between text-ok">
              <dt>Cupom {p.cupomCodigo}</dt>
              <dd>− {reais(p.descontoCupomCentavos)}</dd>
            </div>
          )}
          {p.descontoVendedorCentavos > 0 && (
            <div className="flex justify-between text-ok">
              <dt>Desconto do vendedor</dt>
              <dd>− {reais(p.descontoVendedorCentavos)}</dd>
            </div>
          )}
          {p.descontoPagamentoCentavos > 0 && (
            <div className="flex justify-between text-ok">
              <dt>Desconto à vista</dt>
              <dd>− {reais(p.descontoPagamentoCentavos)}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt className="text-muted">
              {p.frete.nome} · {p.frete.prazo}
            </dt>
            <dd>{p.frete.valorCentavos ? reais(p.frete.valorCentavos) : "Grátis"}</dd>
          </div>
          <div className="flex justify-between border-t border-line pt-3 text-lg font-bold">
            <dt>Total</dt>
            <dd>{reais(p.totalCentavos)}</dd>
          </div>
        </dl>
        <p className="mt-4 text-sm text-muted">
          {p.entrega ? `Entrega em ${p.entrega.bairro}, ${p.entrega.cidade}/${p.entrega.uf}. ` : "Retirada na loja. "}
          Guarde este link para acompanhar o pedido ({p.email}).
        </p>
      </div>

      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/" className="inline-flex h-12 items-center rounded-full bg-ink px-6 font-semibold text-white">
          Continuar comprando
        </Link>
      </div>
    </div>
  );
}
