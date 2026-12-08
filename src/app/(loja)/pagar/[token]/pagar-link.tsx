"use client";

/*
 * Link de pagamento (Passo 25): o pedido já vem montado pelo vendedor. O cliente confere, informa os
 * dados (os mesmos do checkout) e escolhe Pix ou cartão; o servidor recalcula, passa no antifraude e
 * cria o pedido. Dados do cartão não passam por aqui (Passo 17).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn, reais } from "@/lib/format";
import { dadosParaCheckout } from "@/modules/clientes/acoes";
import { pagarLink } from "@/modules/links/acoes-loja";
import type { LinkPublico } from "@/modules/links/repositorio";
import { enderecoDoCep } from "@/modules/pedidos/acoes-loja";
import { Icon } from "@/ui/icons";
import { mascaraCep } from "@/ui/loja/checkout-partes";
import { mascaraDoc, mascaraFone, UFS } from "@/ui/loja/mascaras";
import { Campo } from "@/ui/loja/pagamento";

type End = { destinatario: string; cep: string; logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string };
const vazio: End = { destinatario: "", cep: "", logradouro: "", numero: "", complemento: "", bairro: "", cidade: "", uf: "" };

const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export function PagarLink({ link }: { link: LinkPublico }) {
  const router = useRouter();
  const [contato, setContato] = useState({ nome: link.clienteNome, documento: "", email: "", whatsapp: "" });
  const [aceitaWhatsapp, setAceitaWhatsapp] = useState(true);
  const [end, setEnd] = useState<End>(vazio);
  const [forma, setForma] = useState<"pix" | "cartao">("pix");
  const [parcelas, setParcelas] = useState(link.cartao.opcoes.length);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const ultimoCep = useRef("");

  // cliente logado: completa o que falta, sem trocar o que o vendedor ou o cliente já pôs
  useEffect(() => {
    void dadosParaCheckout().then((d) => {
      if (!d) return;
      setContato((x) => ({ nome: x.nome || d.contato.nome, documento: x.documento || mascaraDoc(d.contato.documento), email: x.email || d.contato.email, whatsapp: x.whatsapp || mascaraFone(d.contato.whatsapp) }));
      if (d.endereco) setEnd((x) => (x.cep ? x : { ...d.endereco!, cep: mascaraCep(d.endereco!.cep) }));
    });
  }, []);

  const cep = end.cep.replace(/\D/g, "");
  useEffect(() => {
    if (cep.length !== 8 || cep === ultimoCep.current) return;
    ultimoCep.current = cep;
    void enderecoDoCep(cep).then((e) => e && setEnd((x) => ({ ...x, logradouro: x.logradouro || e.logradouro, bairro: x.bairro || e.bairro, cidade: e.cidade, uf: e.uf })));
  }, [cep]);

  const aberto = link.status === "ativo";
  const envio = link.entrega === "envio";
  const total = forma === "pix" ? link.pix.totalCentavos : link.cartao.totalCentavos;
  const n = Math.min(parcelas, link.cartao.opcoes.length);

  const pagar = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnviando(true);
    setErro(null);
    try {
      const r = await pagarLink(link.token, { contato, aceitaWhatsapp, endereco: end, forma, parcelas: forma === "pix" ? 1 : n, totalEsperado: total });
      if (r.ok) return router.push(`/pedido/${r.token}`);
      setErro(r.erro);
      if (r.mudou) router.refresh();
    } catch {
      setErro("Não conseguimos falar com a loja. Confira sua internet e tente de novo.");
    }
    setEnviando(false);
  };

  return (
    <div className="container-loja max-w-5xl pt-8">
      <div className="flex flex-wrap items-center gap-3 rounded-[28px] bg-snow p-5">
        <span className="grid size-12 place-items-center rounded-full bg-ink text-lg font-bold text-white" aria-hidden>
          {link.vendedor.charAt(0).toUpperCase()}
        </span>
        <div className="flex-1">
          <p className="text-sm text-muted">Pedido montado por {link.vendedor}, da ShopBike</p>
          <h1 className="text-lg font-bold">Olá, {link.clienteNome.split(" ")[0]}! Confira e pague com segurança.</h1>
        </div>
        {aberto && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold ring-1 ring-line">
            <Icon name="clock" className="size-3.5" /> Válido até {dataHora(link.validoAte)}
          </span>
        )}
      </div>

      {!aberto ? (
        <div className="mt-8 rounded-[28px] p-10 text-center ring-1 ring-line" role="status">
          <p className="text-xl font-bold">{link.status === "pago" ? "Este link já foi pago." : link.status === "em_uso" ? "Você já confirmou este pedido." : link.status === "expirado" ? "Este link expirou." : "Este link foi cancelado."}</p>
          {link.pedidoToken && (link.status === "pago" || link.status === "em_uso") ? (
            <Link href={`/pedido/${link.pedidoToken}`} className="mt-4 inline-flex h-11 items-center rounded-full bg-ink px-6 text-sm font-semibold text-white">
              Ver o pedido
            </Link>
          ) : (
            <p className="mt-2 text-muted">Fale com {link.vendedor} no WhatsApp para gerar um novo.</p>
          )}
        </div>
      ) : (
        <form onSubmit={pagar} className="mt-6 grid gap-8 lg:grid-cols-[1fr_380px]">
          <div className="space-y-6">
            <section className="rounded-[28px] p-5 ring-1 ring-line md:p-6">
              <h2 className="text-lg font-bold">Seus dados</h2>
              <p className="text-sm text-muted">Para a nota fiscal e para acompanhar o pedido.</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <Campo label="Nome completo" autoComplete="name" value={contato.nome} onChange={(e) => setContato({ ...contato, nome: e.target.value })} required />
                <Campo label="CPF ou CNPJ" inputMode="numeric" placeholder="000.000.000-00" value={contato.documento} onChange={(e) => setContato({ ...contato, documento: mascaraDoc(e.target.value) })} required />
                <Campo label="E-mail" type="email" autoComplete="email" placeholder="voce@email.com" value={contato.email} onChange={(e) => setContato({ ...contato, email: e.target.value })} required />
                <Campo label="WhatsApp" type="tel" autoComplete="tel-national" placeholder="(48) 90000-0000" value={contato.whatsapp} onChange={(e) => setContato({ ...contato, whatsapp: mascaraFone(e.target.value) })} required />
              </div>
              <label className="mt-3 flex items-center gap-2 text-sm text-muted">
                <input type="checkbox" checked={aceitaWhatsapp} onChange={(e) => setAceitaWhatsapp(e.target.checked)} className="size-4 accent-[var(--color-red)]" /> Quero receber o status do pedido no WhatsApp
              </label>
            </section>

            <section className="rounded-[28px] p-5 ring-1 ring-line md:p-6">
              <h2 className="text-lg font-bold">{envio ? "Endereço de entrega" : "Seu endereço"}</h2>
              <p className="text-sm text-muted">{envio ? "O envio foi combinado com o vendedor." : "Para a nota fiscal. A retirada é na loja."}</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-6">
                <Campo label="CEP" inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" value={end.cep} onChange={(e) => setEnd((x) => ({ ...x, cep: mascaraCep(e.target.value) }))} className="sm:col-span-2" required />
                <Campo label="Rua" autoComplete="address-line1" value={end.logradouro} onChange={(e) => setEnd((x) => ({ ...x, logradouro: e.target.value }))} className="sm:col-span-4" required />
                <Campo label="Número" value={end.numero} onChange={(e) => setEnd((x) => ({ ...x, numero: e.target.value }))} className="sm:col-span-2" required />
                <Campo label="Complemento" autoComplete="address-line2" placeholder="Apto, bloco (opcional)" value={end.complemento} onChange={(e) => setEnd((x) => ({ ...x, complemento: e.target.value }))} className="sm:col-span-4" />
                <Campo label="Bairro" value={end.bairro} onChange={(e) => setEnd((x) => ({ ...x, bairro: e.target.value }))} className="sm:col-span-3" required />
                <Campo label="Cidade" autoComplete="address-level2" value={end.cidade} onChange={(e) => setEnd((x) => ({ ...x, cidade: e.target.value }))} className="sm:col-span-2" required />
                <label className="block sm:col-span-1">
                  <span className="mb-1.5 block text-sm font-medium text-ink-2">UF</span>
                  <select aria-label="UF" value={end.uf} onChange={(e) => setEnd((x) => ({ ...x, uf: e.target.value }))} required autoComplete="address-level1" className="h-12 w-full rounded-xl bg-white px-3 text-[15px] ring-1 ring-line-2 outline-none focus:ring-2 focus:ring-ink">
                    <option value="">—</option>
                    {UFS.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </label>
              </div>
            </section>

            <section className="rounded-[28px] p-5 ring-1 ring-line md:p-6">
              <h2 className="mb-4 text-lg font-bold">Pagamento</h2>
              <div role="radiogroup" aria-label="Forma de pagamento" className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["pix", "Pix", link.pix.pct > 0 ? `${link.pix.pct}% off · ${reais(link.pix.totalCentavos)}` : reais(link.pix.totalCentavos), "pix"],
                    ["cartao", "Cartão de crédito", link.cartao.opcoes.length > 1 ? `até ${link.cartao.opcoes.length}x sem juros` : "à vista", "card"],
                  ] as const
                ).map(([id, rotulo, sub, icone]) => (
                  <button key={id} type="button" role="radio" aria-checked={forma === id} onClick={() => setForma(id)} className={cn("rounded-2xl p-3 text-left ring-1 transition", forma === id ? "bg-white ring-2 ring-ink" : "bg-snow ring-transparent hover:ring-line-2")}>
                    <Icon name={icone} className={cn("size-5", forma === id ? "text-red" : "text-muted")} />
                    <span className="mt-2 block text-sm font-semibold">{rotulo}</span>
                    <span className="block text-xs text-muted">{sub}</span>
                  </button>
                ))}
              </div>
              {forma === "cartao" ? (
                <div className="mt-4 space-y-2">
                  <label className="block">
                    <span className="mb-1.5 block text-sm font-medium text-ink-2">Parcelas</span>
                    <select value={n} onChange={(e) => setParcelas(Number(e.target.value))} className="h-12 w-full rounded-xl bg-white px-3 text-[15px] ring-1 ring-line-2 outline-none focus:ring-2 focus:ring-ink">
                      {link.cartao.opcoes.map((o) => (
                        <option key={o.parcelas} value={o.parcelas}>
                          {o.parcelas}x de {reais(o.valorCentavos)} sem juros
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="text-xs text-muted">Os dados do cartão você informa na próxima etapa, com verificação 3D Secure do seu banco.</p>
                </div>
              ) : (
                <p className="mt-4 text-sm text-muted">O QR Code e o código copia e cola aparecem depois de confirmar. Pague de uma conta no seu CPF.</p>
              )}
            </section>
          </div>

          <aside className="lg:sticky lg:top-[150px] lg:self-start">
            <div className="space-y-4 rounded-[28px] bg-snow p-5">
              <h2 className="font-bold">Seu pedido</h2>
              {link.modo === "valor" ? (
                <p className="flex gap-3 text-sm">
                  <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-white">
                    <Icon name="box" className="size-6 text-muted" />
                  </span>
                  <span className="font-medium">{link.descricao || "Pedido combinado com o vendedor"}</span>
                </p>
              ) : (
                <ul className="space-y-3">
                  {link.itens.map((i, k) => (
                    <li key={k} className="flex gap-3 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 font-medium">
                          {i.qtd > 1 && `${i.qtd}× `}
                          {i.nome}
                        </span>
                        {i.variacaoTexto && <span className="text-xs text-muted">{i.variacaoTexto}</span>}
                      </span>
                      <span className="font-semibold tabular">{reais(i.precoCentavos * i.qtd)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <dl className="space-y-2 border-t border-line pt-4 text-sm tabular">
                <div className="flex justify-between">
                  <dt className="text-muted">Subtotal</dt>
                  <dd>{reais(link.subtotalCentavos)}</dd>
                </div>
                {link.descontoCentavos > 0 && (
                  <div className="flex justify-between text-ok">
                    <dt>Desconto do vendedor ({(link.descontoBp / 100).toLocaleString("pt-BR")}%)</dt>
                    <dd>− {reais(link.descontoCentavos)}</dd>
                  </div>
                )}
                {forma === "pix" && link.pix.descontoCentavos > 0 && (
                  <div className="flex justify-between text-ok">
                    <dt>Desconto no Pix</dt>
                    <dd>− {reais(link.pix.descontoCentavos)}</dd>
                  </div>
                )}
                <div className="flex justify-between">
                  <dt className="text-muted">{envio ? "Envio" : "Retirada na loja"}</dt>
                  <dd>{link.freteCentavos ? reais(link.freteCentavos) : "Grátis"}</dd>
                </div>
                <div className="flex justify-between border-t border-line pt-3 text-lg font-bold">
                  <dt>Total</dt>
                  <dd>{reais(total)}</dd>
                </div>
                {forma === "cartao" && n > 1 && (
                  <p className="text-right text-muted">
                    {n}x de {reais(link.cartao.opcoes[n - 1].valorCentavos)}
                  </p>
                )}
              </dl>
              {erro && (
                <p role="alert" className="rounded-2xl bg-danger-50 p-3 text-sm font-semibold text-danger">
                  {erro}
                </p>
              )}
              <button disabled={enviando} className="flex w-full items-center justify-center gap-2 rounded-full bg-red py-3.5 font-semibold text-white transition hover:bg-red-600 disabled:opacity-60">
                <Icon name="lock" className="size-4" /> {enviando ? "Enviando…" : forma === "pix" ? "Confirmar e gerar Pix" : "Continuar para o pagamento"}
              </button>
              <p className="text-center text-xs text-muted">Link de uso único. Ao confirmar, você concorda com os termos e a política de privacidade.</p>
            </div>
          </aside>
        </form>
      )}
    </div>
  );
}
