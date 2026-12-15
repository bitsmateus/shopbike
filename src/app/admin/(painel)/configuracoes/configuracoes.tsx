"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { reais } from "@/lib/format";
import { salvarDadosDaLoja } from "@/modules/loja/acoes-painel";
import { formatarCnpj, formatarFone, type DadosLoja } from "@/modules/loja/dados";
import type { RetratoConfiguracoes } from "@/modules/loja/dados-repositorio";
import type { FreteLista } from "@/modules/pedidos/frete";
import { Abas, useAviso } from "@/ui/painel/controles";
import { Botao, CampoPainel, Card, Chip, Vazio } from "@/ui/painel/ui";
import { FreteConfig } from "./frete";

/*
 * Configurações. A aba Loja grava os dados da loja e o aviso do checkout (auditado).
 * O resto é o estado real: o que liga pagamento, compras, Google e rastreamento fica em variável de
 * ambiente do servidor (a NX muda no Easypanel), e a tela mostra se está ligado, sem o valor.
 */
const abas = ["Loja", "Pagamentos", "Frete e entrega", "SEO e redirecionamentos", "Rastreamento", "Privacidade (LGPD)"] as const;
const data = (d: string) => new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

function Linha({ nome, detalhe, ligado, textoLigado = "Ligado", textoDesligado = "Desligado" }: { nome: string; detalhe?: string; ligado: boolean; textoLigado?: string; textoDesligado?: string }) {
  return (
    <div className="flex items-center gap-3 border-b border-black/5 py-2.5 text-sm last:border-0">
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{nome}</span>
        {detalhe && <span className="text-xs text-muted">{detalhe}</span>}
      </span>
      <Chip tom={ligado ? "ok" : "apagado"}>{ligado ? textoLigado : textoDesligado}</Chip>
    </div>
  );
}

const NoServidor = () => <p className="mt-3 text-xs text-muted">Isto é configurado no servidor (variáveis de ambiente no Easypanel). Para mudar, fale com a NX.</p>;

export function Configuracoes({ frete, dados, retrato }: { frete: FreteLista; dados: DadosLoja; retrato: RetratoConfiguracoes }) {
  const [aba, setAba] = useState<(typeof abas)[number]>("Loja");
  const { avisar, aviso } = useAviso();
  const { loja, pagamentos: pg, seo, rastreio, lgpd } = retrato;

  return (
    <>
      <div className="mb-4">
        <Abas abas={abas} ativa={aba} onChange={setAba} />
      </div>

      {aba === "Loja" && (
        <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
          <DadosDaLoja inicial={dados} avisar={avisar} />
          <Card titulo="Situação da loja">
            <Linha
              nome="Compras pelo site"
              detalhe={loja.compras ? "Carrinho e checkout abertos." : "Fechadas: carrinho e checkout levam para a página inicial."}
              ligado={loja.compras}
              textoLigado="Abertas"
              textoDesligado="Fechadas"
            />
            <Linha
              nome="Aparece no Google"
              detalhe={loja.indexavel ? "robots.txt e sitemap liberados." : "Bloqueado até a virada (robots.txt fecha tudo)."}
              ligado={loja.indexavel}
              textoLigado="Liberado"
              textoDesligado="Bloqueado"
            />
            <Linha
              nome="E-mail do servidor"
              detalhe={loja.smtp ? `Remetente: ${loja.remetente}` : "Sem SMTP: nenhum e-mail sai."}
              ligado={loja.smtp}
              textoLigado="Configurado"
              textoDesligado="Sem SMTP"
            />
            <NoServidor />
          </Card>
        </div>
      )}

      {aba === "Pagamentos" && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card titulo="Cartão · e.Rede" ferramentas={<Chip tom={pg.cartao ? "ok" : "warn"}>{pg.cartao ? (pg.ambiente === "producao" ? "Produção" : "Sandbox") : "Aguardando PV e token"}</Chip>}>
            <Linha nome="Autenticação 3DS" detalhe="Confirmação do banco do cliente no pagamento." ligado={pg.tresDS} />
            <Linha nome="Nome na fatura" detalhe={pg.nomeNaFatura || "Padrão da Rede"} ligado={Boolean(pg.nomeNaFatura)} textoLigado="Definido" textoDesligado="Padrão" />
            <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
              <p className="tile p-3">
                <span className="block text-xs text-muted">Parcelas</span>
                <strong className="tabular">até {pg.parcelasMax}x</strong>
              </p>
              <p className="tile p-3">
                <span className="block text-xs text-muted">Parcela mínima</span>
                <strong className="tabular">{reais(pg.parcelaMinimaCentavos)}</strong>
              </p>
              <p className="tile p-3">
                <span className="block text-xs text-muted">Desconto no Pix</span>
                <strong className="tabular">{pg.descontoPix}%</strong>
              </p>
            </div>
            <p className="mt-3 text-xs text-muted">
              Parcelas, parcela mínima e descontos mudam em{" "}
              <Link href="/admin/precos" className="font-semibold underline underline-offset-2">
                Preços e parcelamento
              </Link>
              .{!pg.redeAcimaDe12x && " Acima de 12x só depois de a Rede confirmar no PV da ShopBike."} PV e token ficam só no servidor, nunca no banco.
            </p>
          </Card>
          <Card titulo="Pix" ferramentas={<Chip tom={pg.pix ? "ok" : "apagado"}>{pg.pix ? "Ligado" : "Desligado"}</Chip>}>
            <p className="text-sm text-muted">QR dinâmico pela Rede, com baixa automática. Vale 30 minutos (o prazo do pedido).</p>
            <div className="mt-4">
              <p className="mb-1 text-sm font-semibold">Pagamento facilitado</p>
              <Linha nome="2 cartões" ligado={pg.doisCartoes} />
              <Linha nome="Pix + cartão" ligado={pg.pixCartao} />
              <Linha nome="Pix + 2 cartões" detalhe="Liga junto com os dois de cima." ligado={pg.pixCartao && pg.doisCartoes} />
            </div>
            <NoServidor />
          </Card>
          <Card titulo="Formas manuais">
            <p className="text-sm">
              <strong>Pagar na retirada</strong>: aparece no checkout só com a entrega “retirada na loja”, sem desconto à vista, e reserva o estoque por 48 horas. A equipe confirma o pagamento no
              detalhe do pedido.
            </p>
            <p className="mt-3 text-xs text-muted">Boleto, a combinar, depósito, financiamento e condicional não entram (decisão de 10/12/2026). Sem gateway reserva por enquanto.</p>
          </Card>
        </div>
      )}

      {aba === "Frete e entrega" && <FreteConfig dados={frete} />}

      {aba === "SEO e redirecionamentos" && (
        <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
          <Card titulo="Redirecionamentos 301" className="overflow-hidden">
            <div className="grid gap-2 text-sm sm:grid-cols-3">
              <p className="tile p-3">
                <span className="block text-xs text-muted">Produtos com endereço antigo</span>
                <strong className="tabular">{seo.produtos.toLocaleString("pt-BR")}</strong>
              </p>
              <p className="tile p-3">
                <span className="block text-xs text-muted">Categorias com endereço antigo</span>
                <strong className="tabular">{seo.categorias.toLocaleString("pt-BR")}</strong>
              </p>
              <p className="tile p-3">
                <span className="block text-xs text-muted">Endereços da Climba com destino</span>
                <strong className="tabular">
                  {seo.climbaComDestino.toLocaleString("pt-BR")} de {seo.climba.toLocaleString("pt-BR")}
                </strong>
              </p>
            </div>
            {seo.redirecionamentos.length === 0 ? (
              <Vazio icone="link" titulo="Nenhum endereço mudou ainda" texto="Quando o endereço (slug) de um produto ou categoria muda, o antigo entra aqui e passa a responder 301." />
            ) : (
              <div className="-mx-4 mt-3 overflow-x-auto">
                <table className="tabela min-w-[560px]">
                  <thead>
                    <tr>
                      <th>Endereço antigo</th>
                      <th>Vai para</th>
                      <th>Desde</th>
                    </tr>
                  </thead>
                  <tbody>
                    {seo.redirecionamentos.map((r) => (
                      <tr key={r.de}>
                        <td className="font-mono text-xs">{r.de}</td>
                        <td className="font-mono text-xs">{r.para}</td>
                        <td className="tabular">{data(r.criadoEm)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 text-xs text-muted">
              Mudar o endereço de um produto ou categoria cria o 301 sozinho. Os endereços da loja antiga ficam em{" "}
              <Link href="/admin/enderecos-climba" className="font-semibold underline underline-offset-2">
                Endereços da Climba
              </Link>
              .
            </p>
          </Card>
          <Card titulo="Arquivos do Google">
            <Linha
              nome="robots.txt"
              detalhe={loja.indexavel ? "Libera a loja; fecha painel, checkout, conta e busca." : "Fecha a loja inteira até a virada."}
              ligado={loja.indexavel}
              textoLigado="Liberado"
              textoDesligado="Bloqueado"
            />
            <Linha nome="sitemap.xml" detalhe="Gerado sozinho com produtos, categorias e páginas ativos." ligado={loja.indexavel} textoLigado="Publicado" textoDesligado="Fora do robots" />
            <p className="mt-3 text-xs text-muted">
              Título e descrição de cada página ficam no{" "}
              <Link href="/admin/editor" className="font-semibold underline underline-offset-2">
                editor da vitrine
              </Link>{" "}
              e no cadastro do produto e da categoria.
            </p>
          </Card>
        </div>
      )}

      {aba === "Rastreamento" && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card titulo="Google e Meta">
            <Linha nome="Google Analytics 4" detalhe={rastreio.ga4 ?? "Sem GA4_ID"} ligado={Boolean(rastreio.ga4)} textoLigado="Configurado" textoDesligado="Não configurado" />
            <Linha nome="GA4 pelo servidor (compra)" detalhe="A compra é contada mesmo com bloqueador de anúncios." ligado={rastreio.ga4Servidor} />
            <Linha nome="Meta Pixel" detalhe={rastreio.pixel ?? "Sem META_PIXEL_ID"} ligado={Boolean(rastreio.pixel)} textoLigado="Configurado" textoDesligado="Não configurado" />
            <Linha nome="Meta API de Conversões (servidor)" detalhe="Compra enviada pelo servidor, com dados criptografados." ligado={rastreio.metaServidor} />
            <NoServidor />
          </Card>
          <Card titulo="Scripts de terceiros" tom="red">
            <p className="text-sm">
              A loja não aceita scripts colados pelo painel: um script de terceiro no checkout pode ler os dados do cartão. Só entram GA4 e Meta, carregados depois do aceite de cookies e nunca na tela
              do cartão.
            </p>
            <p className="mt-3 text-xs text-muted">Mailbiz, MailChimp, SmartHint, Trustvox, Ebit e CartStack não continuam (decisão de 10/12/2026). Leads e clientes vão para o CRM NX.</p>
          </Card>
        </div>
      )}

      {aba === "Privacidade (LGPD)" && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card titulo="Prazos de guarda">
            <Linha
              nome="Documentos do antifraude (selfie e documento)"
              detalhe={`${lgpd.documentoDias} dias depois da decisão; ${lgpd.documentoSemDecisaoDias} dias sem decisão. Depois são apagados.`}
              ligado
              textoLigado="Automático"
            />
            <Linha nome="Carrinhos parados" detalhe={`Apagados depois de ${lgpd.carrinhoDias} dias sem mexer.`} ligado textoLigado="Automático" />
            <Linha nome="IP de leads e perguntas" detalhe="Guardado só como código (hash) e apagado em 2 dias." ligado textoLigado="Automático" />
            <Linha nome="Log de chamadas da API" detalhe="30 dias." ligado textoLigado="Automático" />
            <Linha nome="Aviso de cookies" detalhe="Com a opção “só essenciais”. GA4 e Meta só carregam com aceite." ligado textoLigado="Sempre" />
            <p className="mt-3 text-xs text-muted">Pedidos e notas fiscais ficam guardados pelo prazo fiscal mesmo depois da exclusão; o resto do cliente é anonimizado.</p>
          </Card>
          <Card
            titulo="Pedidos dos titulares"
            ferramentas={<Chip tom={lgpd.solicitacoesAbertas ? "red" : "ok"}>{lgpd.solicitacoesAbertas ? `${lgpd.solicitacoesAbertas} em aberto` : "Nada em aberto"}</Chip>}
          >
            <p className="text-sm">
              O cliente pede a exclusão em Minha conta › Privacidade (ou pelo atendimento). Os pedidos em aberto aparecem em{" "}
              <Link href="/admin/clientes" className="font-semibold underline underline-offset-2">
                Clientes
              </Link>
              , onde o administrador anonimiza.
            </p>
          </Card>
        </div>
      )}
      {aviso}
    </>
  );
}

function DadosDaLoja({ inicial, avisar }: { inicial: DadosLoja; avisar: (t: string) => void }) {
  const [f, setF] = useState({ ...inicial, cnpj: formatarCnpj(inicial.cnpj), whatsapp: formatarFone(inicial.whatsapp), instagram: inicial.instagram ? `@${inicial.instagram}` : "" });
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const campo = (k: keyof DadosLoja) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value }) });

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    iniciar(async () => {
      const r = await salvarDadosDaLoja(f);
      if (!r.ok) {
        setErro(r.erro);
        return;
      }
      setF({ ...r.dados, cnpj: formatarCnpj(r.dados.cnpj), whatsapp: formatarFone(r.dados.whatsapp), instagram: r.dados.instagram ? `@${r.dados.instagram}` : "" });
      avisar("Dados da loja salvos · registrados na auditoria");
    });
  }

  return (
    <Card titulo="Dados da loja">
      <form onSubmit={salvar}>
        <div className="grid gap-3 sm:grid-cols-2">
          <CampoPainel label="Nome" {...campo("nome")} required maxLength={60} />
          <CampoPainel label="Razão social" {...campo("razaoSocial")} maxLength={120} />
          <CampoPainel label="CNPJ" {...campo("cnpj")} inputMode="numeric" placeholder="00.000.000/0000-00" />
          <CampoPainel label="E-mail de atendimento" type="email" {...campo("email")} placeholder="atendimento@shopbike.com.br" />
          <CampoPainel label="WhatsApp" {...campo("whatsapp")} inputMode="tel" placeholder="(48) 99999-9999" />
          <CampoPainel label="Instagram" {...campo("instagram")} placeholder="@shopbike" />
          <CampoPainel label="Horário" {...campo("horario")} placeholder="Ex.: seg a sex 8h–18h, sáb 8h–12h" maxLength={120} />
          <CampoPainel label="Endereço" {...campo("endereco")} placeholder="Rua, número, bairro, Tubarão/SC" maxLength={160} />
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-sm font-medium text-ink-2">Aviso no topo do checkout</span>
            <textarea
              {...campo("avisoCheckout")}
              maxLength={300}
              placeholder="Opcional. Ex.: pedidos feitos no feriado saem na segunda-feira."
              className="campo h-20 w-full resize-none rounded-xl bg-white p-3 text-sm"
            />
            <span className="mt-1 block text-xs text-muted">Aparece para o cliente antes dos dados. Deixe vazio para não mostrar nada.</span>
          </label>
        </div>
        <p className="mt-3 text-xs text-muted">Nome, CNPJ e contato também vão para os dados que o Google lê na página inicial.</p>
        {erro && (
          <p role="alert" className="mt-3 rounded-[var(--radius-tile)] bg-danger-50 px-3 py-2.5 text-sm font-semibold text-danger">
            {erro}
          </p>
        )}
        <div className="mt-4 flex justify-end">
          <Botao tom="ink" disabled={pendente}>
            {pendente ? "Salvando…" : "Salvar"}
          </Botao>
        </div>
      </form>
    </Card>
  );
}
