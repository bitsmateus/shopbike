"use client";

/*
 * Checkout transparente numa página (compra sem cadastro). Os valores vêm do servidor a cada escolha
 * (frete, forma de pagamento, parcelas); "Finalizar" manda o total que o cliente viu e o servidor
 * recalcula tudo antes de criar o pedido. Dados do cartão não passam por aqui (Passo 17).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn, reais } from "@/lib/format";
import { dadosParaCheckout } from "@/modules/clientes/acoes";
import * as acoes from "@/modules/pedidos/acoes-loja";
import { EXPIRA_RETIRADA_HORAS } from "@/modules/pedidos/regras";
import type { Escolha } from "@/modules/pedidos/repositorio";
import { Icon } from "@/ui/icons";
import { useCarrinho } from "@/ui/loja/carrinho";
import { CupomCampo, mascaraCep, OpcoesFrete, ResumoValores } from "@/ui/loja/checkout-partes";
import { Miniatura } from "@/ui/loja/miniatura";
import { mascaraDoc, mascaraFone, UFS } from "@/ui/loja/mascaras";
import { Campo } from "@/ui/loja/pagamento";
import { rastrear } from "@/ui/loja/rastreio";

type End = { destinatario: string; cep: string; logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string };
const vazio: End = { destinatario: "", cep: "", logradouro: "", numero: "", complemento: "", bairro: "", cidade: "", uf: "" };

export default function CheckoutPage() {
  const router = useRouter();
  const { visao, receber } = useCarrinho();
  const [contato, setContato] = useState({ nome: "", documento: "", email: "", whatsapp: "" });
  const [aceitaWhatsapp, setAceitaWhatsapp] = useState(true);
  const [end, setEnd] = useState<End>(vazio);
  const [outroEntrega, setOutroEntrega] = useState(false);
  const [entrega, setEntrega] = useState<End>(vazio);
  const [escolha, setEscolha] = useState<Escolha>({ freteFormaId: null, forma: "pix", parcelas: 1 });
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [calculando, setCalculando] = useState(false);
  const ultimoCep = useRef("");

  const cepEntrega = (outroEntrega ? entrega.cep : end.cep).replace(/\D/g, "");

  // GA4 begin_checkout / Meta InitiateCheckout, uma vez, quando o carrinho chega (só com o consentimento)
  const avisouCheckout = useRef(false);
  useEffect(() => {
    if (avisouCheckout.current || !visao?.itens.length) return;
    avisouCheckout.current = true;
    rastrear("begin_checkout", visao.itens.map((i) => ({ id: i.slug, nome: i.nome, precoCentavos: i.precoCentavos, qtd: i.qtd })));
  }, [visao]);

  // cliente logado (Passo 23): preenche contato e endereço principal, sem apagar o que já foi digitado
  useEffect(() => {
    void dadosParaCheckout().then((d) => {
      if (!d) return;
      setContato((x) => ({
        nome: x.nome || d.contato.nome,
        documento: x.documento || mascaraDoc(d.contato.documento),
        email: x.email || d.contato.email,
        whatsapp: x.whatsapp || mascaraFone(d.contato.whatsapp),
      }));
      if (d.endereco) setEnd((x) => (x.cep ? x : { ...d.endereco!, cep: mascaraCep(d.endereco!.cep) }));
    });
  }, []);

  // CEP de entrega completo: endereço pelo CEP e frete
  useEffect(() => {
    if (cepEntrega.length !== 8 || cepEntrega === ultimoCep.current) return;
    ultimoCep.current = cepEntrega;
    const alvo = outroEntrega ? setEntrega : setEnd;
    void acoes.enderecoDoCep(cepEntrega).then((e) => e && alvo((x) => ({ ...x, logradouro: x.logradouro || e.logradouro, bairro: x.bairro || e.bairro, cidade: e.cidade, uf: e.uf })));
    setCalculando(true);
    void acoes
      .calcularFrete(cepEntrega, escolha)
      .then((r) => {
        receber(r.visao);
        const ops = r.visao.frete ?? [];
        if (!ops.some((o) => o.formaId === escolha.freteFormaId) && ops[0]) setEscolha((x) => ({ ...x, freteFormaId: ops[0].formaId }));
      })
      .finally(() => setCalculando(false));
  }, [cepEntrega, outroEntrega, escolha, receber]);

  // mudou frete, forma ou parcelas: valores de novo do servidor
  const mudar = (e: Partial<Escolha>) => {
    const nova = { ...escolha, ...e };
    setEscolha(nova);
    void acoes.lerCarrinho(nova, cepEntrega.length === 8 ? cepEntrega : null).then(receber);
  };
  useEffect(() => {
    if (escolha.freteFormaId && visao && !visao.freteEscolhido && visao.frete?.some((o) => o.formaId === escolha.freteFormaId)) void acoes.lerCarrinho(escolha, cepEntrega.length === 8 ? cepEntrega : null).then(receber);
  }, [escolha, visao, cepEntrega, receber]);

  if (!visao)
    return (
      <div className="container-loja pt-8" aria-busy>
        <h1 className="text-3xl font-bold tracking-tight">Finalizar compra</h1>
        <div className="mt-6 h-60 animate-pulse rounded-[28px] bg-snow" />
      </div>
    );

  if (visao.itens.length === 0)
    return (
      <div className="container-loja grid min-h-[50vh] place-items-center pt-10 text-center">
        <div>
          <p className="text-xl font-bold">Seu carrinho está vazio</p>
          <Link href="/c/bicicletas" className="mt-4 inline-flex rounded-full bg-ink px-5 py-2.5 font-semibold text-white">
            Ver bikes
          </Link>
        </div>
      </div>
    );

  const finalizar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!visao.freteEscolhido) return setErro("Informe o CEP e escolha a forma de entrega.");
    setEnviando(true);
    setErro(null);
    try {
      const r = await acoes.finalizarPedido({
        contato,
        aceitaWhatsapp,
        endereco: end,
        entrega: outroEntrega ? entrega : null,
        freteFormaId: visao.freteEscolhido.formaId,
        forma: visao.forma,
        parcelas: visao.parcelas,
        totalEsperado: visao.totais.total,
      });
      if (r.ok) {
        router.push(`/pedido/${r.token}`);
        void acoes.lerCarrinho().then(receber);
        return;
      }
      setErro(r.erro);
      if (r.visao) receber(r.visao);
    } catch {
      setErro("Não conseguimos falar com a loja. Confira sua internet e tente de novo.");
    }
    setEnviando(false);
  };

  const campoEnd = (valor: End, set: (f: (x: End) => End) => void, prefixo: string, comNome?: boolean) => (
    <div className="grid gap-3 sm:grid-cols-6">
      {comNome && <Campo label="Quem recebe" autoComplete="shipping name" value={valor.destinatario} onChange={(e) => set((x) => ({ ...x, destinatario: e.target.value }))} className="sm:col-span-6" required />}
      <Campo label="CEP" id={`${prefixo}-cep`} inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" value={valor.cep} onChange={(e) => set((x) => ({ ...x, cep: mascaraCep(e.target.value) }))} className="sm:col-span-2" required />
      <Campo label="Rua" autoComplete="address-line1" value={valor.logradouro} onChange={(e) => set((x) => ({ ...x, logradouro: e.target.value }))} className="sm:col-span-4" required />
      <Campo label="Número" value={valor.numero} onChange={(e) => set((x) => ({ ...x, numero: e.target.value }))} className="sm:col-span-2" required />
      <Campo label="Complemento" autoComplete="address-line2" placeholder="Apto, bloco (opcional)" value={valor.complemento} onChange={(e) => set((x) => ({ ...x, complemento: e.target.value }))} className="sm:col-span-4" />
      <Campo label="Bairro" value={valor.bairro} onChange={(e) => set((x) => ({ ...x, bairro: e.target.value }))} className="sm:col-span-3" required />
      <Campo label="Cidade" autoComplete="address-level2" value={valor.cidade} onChange={(e) => set((x) => ({ ...x, cidade: e.target.value }))} className="sm:col-span-2" required />
      <label className="block sm:col-span-1">
        <span className="mb-1.5 block text-sm font-medium text-ink-2">UF</span>
        <select value={valor.uf} onChange={(e) => set((x) => ({ ...x, uf: e.target.value }))} required autoComplete="address-level1" className="h-12 w-full rounded-xl bg-white px-3 text-[15px] ring-1 ring-line-2 outline-none focus:ring-2 focus:ring-ink">
          <option value="">—</option>
          {UFS.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </label>
    </div>
  );

  return (
    <form onSubmit={finalizar} className="container-loja pt-8">
      <div className="flex items-center gap-3">
        <h1 className="text-3xl font-bold tracking-tight">Finalizar compra</h1>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-snow px-3 py-1 text-xs font-semibold text-muted">
          <Icon name="lock" className="size-3.5" /> Ambiente seguro
        </span>
      </div>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_400px]">
        <div className="space-y-6">
          <Secao n={1} titulo="Seus dados" sub="Não precisa criar conta: a gente cria por você para acompanhar o pedido.">
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo label="E-mail" type="email" autoComplete="email" placeholder="voce@email.com" className="sm:col-span-2" value={contato.email} onChange={(e) => setContato({ ...contato, email: e.target.value })} required />
              <Campo label="Nome completo" autoComplete="name" placeholder="Seu nome" value={contato.nome} onChange={(e) => setContato({ ...contato, nome: e.target.value })} required />
              <Campo label="CPF ou CNPJ" inputMode="numeric" placeholder="000.000.000-00" value={contato.documento} onChange={(e) => setContato({ ...contato, documento: mascaraDoc(e.target.value) })} required />
              <Campo label="WhatsApp" type="tel" autoComplete="tel-national" placeholder="(48) 90000-0000" className="sm:col-span-2" value={contato.whatsapp} onChange={(e) => setContato({ ...contato, whatsapp: mascaraFone(e.target.value) })} required />
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={aceitaWhatsapp} onChange={(e) => setAceitaWhatsapp(e.target.checked)} className="size-4 accent-[var(--color-red)]" /> Quero receber o status do pedido no WhatsApp
            </label>
          </Secao>

          <Secao n={2} titulo="Endereço e entrega">
            {campoEnd(end, setEnd, "end")}
            <label className="mt-3 flex items-center gap-2 text-sm text-muted">
              <input
                type="checkbox"
                checked={outroEntrega}
                onChange={(e) => {
                  setOutroEntrega(e.target.checked);
                  ultimoCep.current = "";
                }}
                className="size-4 accent-[var(--color-red)]"
              />{" "}
              Entregar em outro endereço
            </label>
            {outroEntrega && <div className="mt-4 rounded-2xl bg-snow p-4">{campoEnd(entrega, setEntrega, "entrega", true)}</div>}
            <div className="mt-5">
              {cepEntrega.length !== 8 ? (
                <p className="text-sm text-muted">Digite o CEP para ver as formas de entrega.</p>
              ) : calculando && !visao.frete ? (
                <p className="text-sm text-muted" aria-busy>
                  Calculando o frete…
                </p>
              ) : (
                visao.frete && <OpcoesFrete opcoes={visao.frete} escolhida={visao.freteEscolhido?.formaId ?? escolha.freteFormaId} escolher={(id) => mudar({ freteFormaId: id })} />
              )}
            </div>
          </Secao>

          <Secao n={3} titulo="Pagamento">
            <div role="radiogroup" aria-label="Forma de pagamento" className={cn("grid gap-2", visao.aceitaRetirada ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2")}>
              {(
                [
                  ["pix", "Pix", visao.descontoPix > 0 ? `${visao.descontoPix}% off · ${reais(visao.porForma.pix)}` : reais(visao.porForma.pix), "pix"],
                  ["cartao", "Cartão de crédito", visao.opcoesParcelas.length > 1 ? `até ${visao.opcoesParcelas.length}x sem juros` : "à vista", "card"],
                  ...(visao.aceitaRetirada ? ([["retirada", "Pagar na retirada", `na loja · ${reais(visao.porForma.retirada)}`, "store"]] as const) : []),
                ] as const
              ).map(([id, rotulo, sub, icone]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={visao.forma === id}
                  onClick={() => mudar({ forma: id, parcelas: id === "cartao" ? (visao.opcoesParcelas.at(-1)?.parcelas ?? 1) : 1 })}
                  className={cn("rounded-2xl p-3 text-left ring-1 transition", visao.forma === id ? "bg-white ring-2 ring-ink" : "bg-snow ring-transparent hover:ring-line-2")}
                >
                  <Icon name={icone} className={cn("size-5", visao.forma === id ? "text-red" : "text-muted")} />
                  <span className="mt-2 block text-sm font-semibold">{rotulo}</span>
                  <span className="block text-xs text-muted">{sub}</span>
                </button>
              ))}
            </div>
            {visao.forma === "cartao" ? (
              <div className="mt-4 space-y-2">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-ink-2">Parcelas</span>
                  <select value={visao.parcelas} onChange={(e) => mudar({ parcelas: Number(e.target.value) })} className="h-12 w-full rounded-xl bg-white px-3 text-[15px] ring-1 ring-line-2 outline-none focus:ring-2 focus:ring-ink">
                    {visao.opcoesParcelas.map((o) => (
                      <option key={o.parcelas} value={o.parcelas}>
                        {o.parcelas}x de {reais(o.valorCentavos)} sem juros{o.parcelas === 1 && o.totalCentavos < visao.porForma.cartao ? " (com desconto à vista)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-xs text-muted">Os dados do cartão você informa na próxima etapa, com verificação 3D Secure do seu banco.</p>
              </div>
            ) : visao.forma === "retirada" ? (
              <p className="mt-4 text-sm text-muted">Você paga na loja, ao retirar (Pix, cartão ou dinheiro). Reservamos os produtos por {EXPIRA_RETIRADA_HORAS} horas.</p>
            ) : (
              <p className="mt-4 text-sm text-muted">O QR Code e o código copia e cola aparecem depois de finalizar. Pague de uma conta no seu CPF.</p>
            )}
          </Secao>
        </div>

        <aside className="lg:sticky lg:top-[150px] lg:self-start">
          <div className="space-y-4 rounded-[28px] bg-snow p-5">
            <h2 className="font-bold">Resumo</h2>
            <ul className="space-y-3">
              {visao.itens.map((i) => (
                <li key={i.variacaoId} className="flex gap-3">
                  <span className="relative grid size-16 shrink-0 place-items-center rounded-xl bg-white">
                    <Miniatura src={i.imagem} alt={i.nome} className="rounded-xl p-1" />
                    <span className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-ink text-[11px] font-bold text-white">{i.qtd}</span>
                  </span>
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="line-clamp-2 font-medium">{i.nome}</span>
                    <span className="text-xs text-muted">{i.variacaoTexto}</span>
                    {i.aviso && <span className="block text-xs font-semibold text-danger">{i.aviso}</span>}
                  </span>
                  <span className="text-sm font-semibold tabular">{reais(i.totalCentavos)}</span>
                </li>
              ))}
            </ul>
            <CupomCampo visao={visao} escolha={escolha} />
            <ResumoValores visao={visao} freteDefinido={!!visao.freteEscolhido} />
            {visao.forma === "cartao" && visao.parcelas > 1 && (
              <p className="text-right text-sm text-muted tabular">
                {visao.parcelas}x de {reais(visao.opcoesParcelas[visao.parcelas - 1]?.valorCentavos ?? 0)}
              </p>
            )}
            {(erro || visao.bloqueio) && (
              <p role="alert" className="rounded-2xl bg-danger-50 p-3 text-sm font-semibold text-danger">
                {erro ?? visao.bloqueio}
                {visao.bloqueio && !erro && (
                  <Link href="/carrinho" className="mt-1 block underline underline-offset-2">
                    Ir para o carrinho
                  </Link>
                )}
              </p>
            )}
            <button disabled={enviando || !!visao.bloqueio} className="flex h-13 w-full items-center justify-center gap-2 rounded-full bg-red py-3.5 font-semibold text-white transition hover:bg-red-600 disabled:opacity-60">
              <Icon name="lock" className="size-4" />
              {enviando ? "Enviando…" : visao.totais.total === 0 ? "Finalizar pedido" : visao.forma === "pix" ? "Finalizar e gerar Pix" : visao.forma === "retirada" ? "Finalizar e reservar" : "Continuar para o pagamento"}
            </button>
            <p className="text-center text-xs text-muted">Ao finalizar, você concorda com os termos e a política de privacidade.</p>
          </div>
        </aside>
      </div>
    </form>
  );
}

function Secao({ n, titulo, sub, children }: { n: number; titulo: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[28px] p-5 ring-1 ring-line md:p-6">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid size-8 place-items-center rounded-full bg-ink text-sm font-bold text-white">{n}</span>
        <div>
          <h2 className="text-lg font-bold">{titulo}</h2>
          {sub && <p className="text-sm text-muted">{sub}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}
