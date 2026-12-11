import { connection } from "next/server";
import { clienteLogado } from "@/modules/clientes/sessao";
import { obterPopup } from "@/modules/leads/repositorio";
import { sitePublicado } from "@/modules/vitrine/armazenamento";
import { CabecalhoSite, RodapeSite, varsDoSite, WhatsSite } from "@/ui/loja/blocos/site";
import { CarrinhoProvider } from "@/ui/loja/carrinho";
import { PopupCaptacao } from "@/ui/loja/captacao";
import { AvisoCookies } from "@/ui/loja/extras";
import { MiniCarrinho } from "@/ui/loja/mini-carrinho";
import { Rastreio } from "@/ui/loja/rastreio";
import { configRastreio } from "@/modules/rastreio";
import { comprasLigadas } from "@/modules/loja/compras";
import { PrototipoBadge } from "@/ui/prototipo-badge";

/* Cabeçalho, rodapé e cores vêm do editor visual (Painel › Vitrine da loja › Editor visual). */
export default async function LojaLayout({ children }: { children: React.ReactNode }) {
  await connection(); // o site publicado pode mudar a qualquer momento
  const [site, cliente, popup] = await Promise.all([sitePublicado(), clienteLogado(), obterPopup()]);
  const vars = varsDoSite(site.estilos);
  // ids públicos (vão para o navegador); os segredos da compra pelo servidor ficam em src/modules/rastreio
  const { ga4Id, pixelId } = configRastreio();
  const compras = comprasLigadas();
  return (
    <CarrinhoProvider>
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-white">
        Pular para o conteúdo
      </a>
      <div className="sb-site" style={vars}>
        <CabecalhoSite c={site.cabecalho} cliente={cliente?.nome.split(" ")[0]} semCarrinho={!compras} />
      </div>
      <main id="conteudo">{children}</main>
      <div className="sb-site" style={vars}>
        <RodapeSite r={site.rodape} />
      </div>
      {compras && <MiniCarrinho />}
      {site.estilos.whatsappFlutuante && <WhatsSite numero={site.rodape.whatsapp} />}
      <AvisoCookies />
      <Rastreio ga4Id={ga4Id} pixelId={pixelId} />
      {popup.ativo && <PopupCaptacao cfg={popup} />}
      {/* atalho do protótipo: só no computador (no servidor exporia o caminho do painel) */}
      {(process.env.APP_AMBIENTE || "local") === "local" && <PrototipoBadge destino="painel" />}
    </CarrinhoProvider>
  );
}
