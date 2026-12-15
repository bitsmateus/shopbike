import type { Instrumentation } from "next";

/*
 * Roda uma vez quando o servidor sobe, antes de atender.
 * Com DATABASE_URL, aplica as migrações do banco (esperando o banco por até ~1 minuto).
 * Se não conseguir, o processo encerra com erro: o Docker/Easypanel reinicia o container,
 * em vez de deixar um servidor de pé respondendo erro em tudo.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (!process.env.DATABASE_URL) {
    console.log(JSON.stringify({ nivel: "aviso", evento: "banco.nao_configurado", msg: "DATABASE_URL vazia: servidor sem banco" }));
    return;
  }
  const { migrarOuEncerrar } = await import("./db/migrar");
  await migrarOuEncerrar(process.env.DATABASE_URL);
  // índice da busca (Passo 15): em segundo plano, sem atrasar a subida; sem Meilisearch, a loja busca no Postgres
  if (process.env.MEILISEARCH_URL) void import("./modules/busca/repositorio").then((m) => m.garantirIndice());
  // pedidos sem pagamento no prazo devolvem o estoque (Passo 16); vai para o worker (pg-boss) quando ele existir
  const { expirarPedidos, limparCarrinhosVelhos } = await import("./modules/pedidos/repositorio");
  // links de pagamento vencidos sem uso devolvem a reserva (Passo 25)
  const { expirarLinks } = await import("./modules/links/repositorio");
  // "Avise-me quando chegar" e limpeza do hash de IP dos leads (Passo 25)
  const { enviarAvisosDeEstoque, limparLeads } = await import("./modules/leads/repositorio");
  const { limparPerguntas } = await import("./modules/avaliacoes/repositorio");
  // log de chamadas da API para integrações (Passo 26): 30 dias
  const { limparLogApi } = await import("./modules/api/repositorio");
  // fotos de documento do antifraude que passaram do prazo de retenção (Passo 21)
  const { apagarDocumentosVencidos } = await import("./modules/antifraude/repositorio");
  // ERP Bruning (Passo 11): produtos, envio das vendas e situação da nota; sem BRUNING_TOKEN não faz nada
  const { rotinaBruning } = await import("./modules/erp-bruning/repositorio");
  // CRM NX (Passo 26): leads e vendas viram oportunidades; sem NX_CRM_LIGADO=1 não faz nada
  const { rotinaCrm } = await import("./modules/crm-nx/repositorio");
  // compra pela API de Conversões (Meta) e pelo Measurement Protocol (GA4); sem as chaves não faz nada
  const { rotinaRastreio } = await import("./modules/rastreio/repositorio");
  // avisos ao cliente por e-mail (Passo 24): pagamento, Pix, retirada, envio e carrinho; sem SMTP não faz nada
  const { rotinaNotificacoes } = await import("./modules/notificacoes/repositorio");
  // alertas internos (Passo 24): sino do painel sempre; e-mail para a equipe só com SMTP
  const { rotinaAlertas } = await import("./modules/alertas/repositorio");
  let voltas = 0;
  const rotina = async () => {
    try {
      await expirarPedidos();
      await expirarLinks();
      await enviarAvisosDeEstoque();
      if (voltas++ % 60 === 0) {
        await limparCarrinhosVelhos();
        await apagarDocumentosVencidos();
        await limparLeads();
        await limparPerguntas();
        await limparLogApi();
      }
    } catch (e) {
      console.log(JSON.stringify({ nivel: "erro", evento: "pedido.rotina_falhou", motivo: e instanceof Error ? e.message : String(e) }));
    }
  };
  setInterval(rotina, 60_000).unref();
  void rotina();
  // separada: CRM, Meta, GA4 ou SMTP fora do ar (até 15–20 s por chamada) não atrasam a expiração dos pedidos
  let saidaRodando = false;
  const rotinaSaida = async () => {
    if (saidaRodando) return;
    saidaRodando = true;
    // cada uma no seu try: o CRM com erro não segura a compra da Meta/GA4 nem os e-mails, e vice-versa
    for (const [evento, fn] of [["alerta.rotina_falhou", () => rotinaAlertas()], ["notificacao.rotina_falhou", () => rotinaNotificacoes()], ["nx_crm.rotina_falhou", rotinaCrm], ["rastreio.rotina_falhou", rotinaRastreio]] as const) {
      try {
        await fn();
      } catch (e) {
        console.log(JSON.stringify({ nivel: "erro", evento, motivo: e instanceof Error ? e.message : String(e) }));
      }
    }
    saidaRodando = false;
  };
  setInterval(rotinaSaida, 60_000).unref();
  setTimeout(rotinaSaida, 20_000).unref();
  // cartão pela Rede (Passo 17): captura/cancelamento pendentes e autenticações paradas; sem REDE_PV não faz nada.
  // Separada: a Rede lenta (até 30 s por chamada) não atrasa a expiração dos pedidos.
  // Pix pela Rede (Passo 18): QR em aberto pago sem aviso; sem REDE_PIX=sim não faz nada.
  const { rotinaCartoes } = await import("./modules/pagamentos/repositorio");
  const { rotinaPix } = await import("./modules/pagamentos/pix");
  let cartoesRodando = false;
  const rotinaPagamentos = async () => {
    if (cartoesRodando) return;
    cartoesRodando = true;
    try {
      await rotinaCartoes();
    } catch (e) {
      console.log(JSON.stringify({ nivel: "erro", evento: "rede.rotina_falhou", motivo: e instanceof Error ? e.message : String(e) }));
    }
    try {
      await rotinaPix();
    } catch (e) {
      console.log(JSON.stringify({ nivel: "erro", evento: "rede.rotina_pix_falhou", motivo: e instanceof Error ? e.message : String(e) }));
    }
    cartoesRodando = false;
  };
  setInterval(rotinaPagamentos, 60_000).unref();
  setTimeout(rotinaPagamentos, 30_000).unref();
  // separada: uma leitura longa de produtos da Bruning não atrasa a expiração dos pedidos
  let bruningRodando = false;
  const rotinaErp = async () => {
    if (bruningRodando) return;
    bruningRodando = true;
    try {
      await rotinaBruning();
    } catch (e) {
      console.log(JSON.stringify({ nivel: "erro", evento: "bruning.rotina_falhou", motivo: e instanceof Error ? e.message : String(e) }));
    } finally {
      bruningRodando = false;
    }
  };
  setInterval(rotinaErp, 60_000).unref();
  setTimeout(rotinaErp, 15_000).unref();
}

/*
 * Todo erro do servidor (tela, rota, ação ou proxy) vai para o log e para a tabela erro_sistema,
 * que aparece em Configurações › Sistema. Sem dados pessoais (ver src/modules/sistema/erros.ts).
 */
export const onRequestError: Instrumentation.onRequestError = async (erro, requisicao, contexto) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { registrarErro } = await import("./modules/sistema/erros");
  await registrarErro({ erro, rota: contexto.routePath, caminho: requisicao.path, tipo: contexto.routeType, metodo: requisicao.method });
};
