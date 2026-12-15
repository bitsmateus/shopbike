/*
 * Dados da loja e o retrato da configuração real para a tela Configurações.
 * O que é segredo ou liga pagamento (Rede, Pix, compras, indexação) fica em variável de ambiente:
 * a tela só mostra o estado, sem o valor.
 */
import "server-only";
import { cache } from "react";
import { count, desc, eq, sql } from "drizzle-orm";
import { banco, schema } from "@/db";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { DIAS_RETENCAO_DOCUMENTO, DIAS_RETENCAO_SEM_DECISAO } from "@/modules/antifraude/decisao";
import { smtpConfigurado } from "@/modules/email";
import { comprasLigadas } from "@/modules/loja/compras";
import { lojaIndexavel } from "@/modules/loja/seo";
import { configRede, doisCartoesLigado, pixCartaoLigado, redeConfigurada } from "@/modules/pagamentos/regras";
import { pixLigado } from "@/modules/pagamentos/pix-regras";
import { limiteDaLoja } from "@/modules/precos/parcelamento";
import { obterConfig, redeAcimaDe12x } from "@/modules/precos/repositorio";
import { configRastreio, ga4ServidorLigado, metaServidorLigado } from "@/modules/rastreio/regras";
import { DADOS_LOJA_PADRAO, DadosLojaSchema, lerDadosLoja, type DadosLoja } from "./dados";

const { configuracao, slugAntigoProduto, slugAntigoCategoria, produto, categoria, enderecoClimba, clienteSolicitacao } = schema;
const CHAVE = "loja";

function db() {
  const b = banco();
  if (!b) throw new Error("Banco não configurado (DATABASE_URL)");
  return b.db;
}

/** Uma leitura por requisição (checkout e página inicial chamam). Sem banco, o padrão. */
export const obterDadosLoja = cache(async (): Promise<DadosLoja> => {
  if (!banco()) return DADOS_LOJA_PADRAO;
  const [r] = await db().select({ valor: configuracao.valor }).from(configuracao).where(eq(configuracao.chave, CHAVE)).limit(1);
  return lerDadosLoja(r?.valor);
});

const ROTULOS: Record<keyof DadosLoja, string> = {
  nome: "nome",
  razaoSocial: "razão social",
  cnpj: "CNPJ",
  email: "e-mail de atendimento",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  horario: "horário",
  endereco: "endereço",
  avisoCheckout: "aviso do checkout",
};

export async function salvarDadosLoja(bruto: unknown, u: Pick<UsuarioSessao, "id" | "nome">, ctx: Contexto): Promise<{ ok: true; dados: DadosLoja } | { ok: false; erro: string }> {
  const e = DadosLojaSchema.safeParse(bruto);
  if (!e.success) return { ok: false, erro: e.error.issues[0].message };
  const antes = await obterDadosLoja();
  const mudou = (Object.keys(ROTULOS) as (keyof DadosLoja)[]).filter((k) => antes[k] !== e.data[k]);
  if (!mudou.length) return { ok: true, dados: e.data };
  await db()
    .insert(configuracao)
    .values({ chave: CHAVE, valor: e.data, atualizadoPor: u.nome })
    .onConflictDoUpdate({ target: configuracao.chave, set: { valor: e.data, atualizadoEm: new Date(), atualizadoPor: u.nome } });
  // dados da empresa, não pessoais: o detalhe guarda o que mudou
  await registrar({
    categoria: "acao",
    acao: "loja.dados",
    descricao: `Alterou os dados da loja: ${mudou.map((k) => ROTULOS[k]).join(", ")}`,
    usuario: u,
    alvo: "Dados da loja",
    detalhe: Object.fromEntries(mudou.map((k) => [k, { de: antes[k], para: e.data[k] }])),
    ip: ctx.ip,
  });
  return { ok: true, dados: e.data };
}

/* ================================================================ retrato para a tela */

export async function retratoConfiguracoes() {
  const rede = configRede();
  const precos = await obterConfig();
  const rastreio = configRastreio();
  const acima12 = redeAcimaDe12x();
  const [[prodRedir], [catRedir], [climba], [lgpd]] = await Promise.all([
    db().select({ n: count() }).from(slugAntigoProduto),
    db().select({ n: count() }).from(slugAntigoCategoria),
    db()
      .select({
        total: count(),
        comDestino: sql<number>`(count(*) filter (where ${enderecoClimba.produtoId} is not null or ${enderecoClimba.categoriaId} is not null or ${enderecoClimba.destinoManual} is not null))::int`,
      })
      .from(enderecoClimba),
    db().select({ n: count() }).from(clienteSolicitacao).where(eq(clienteSolicitacao.status, "aberta")),
  ]);
  const recentes = await db()
    .select({ de: slugAntigoProduto.slug, para: produto.slug, criadoEm: slugAntigoProduto.criadoEm })
    .from(slugAntigoProduto)
    .innerJoin(produto, eq(produto.id, slugAntigoProduto.produtoId))
    .orderBy(desc(slugAntigoProduto.criadoEm))
    .limit(10);
  const recentesCat = await db()
    .select({ de: slugAntigoCategoria.slug, para: categoria.slug, criadoEm: slugAntigoCategoria.criadoEm })
    .from(slugAntigoCategoria)
    .innerJoin(categoria, eq(categoria.id, slugAntigoCategoria.categoriaId))
    .orderBy(desc(slugAntigoCategoria.criadoEm))
    .limit(10);
  const redirecionamentos = [
    ...recentes.map((r) => ({ de: `/p/${r.de}`, para: `/p/${r.para}`, criadoEm: r.criadoEm })),
    ...recentesCat.map((r) => ({ de: `/c/${r.de}`, para: `/c/${r.para}`, criadoEm: r.criadoEm })),
  ]
    .sort((a, b) => b.criadoEm.getTime() - a.criadoEm.getTime())
    .slice(0, 10)
    .map((r) => ({ ...r, criadoEm: r.criadoEm.toISOString() }));
  return {
    loja: { compras: comprasLigadas(), indexavel: lojaIndexavel(), smtp: smtpConfigurado(), remetente: process.env.SMTP_REMETENTE || process.env.SMTP_USUARIO || "" },
    pagamentos: {
      cartao: redeConfigurada(rede),
      ambiente: rede.ambiente,
      tresDS: rede.tresDS,
      nomeNaFatura: rede.softDescriptor,
      pix: pixLigado() && redeConfigurada(rede),
      doisCartoes: doisCartoesLigado(),
      pixCartao: pixCartaoLigado(),
      parcelasMax: limiteDaLoja(precos, acima12),
      redeAcimaDe12x: acima12,
      parcelaMinimaCentavos: precos.parcelaMinimaCentavos,
      descontoPix: precos.descontoPix,
    },
    seo: { produtos: prodRedir.n, categorias: catRedir.n, climba: climba.total, climbaComDestino: climba.comDestino, redirecionamentos },
    rastreio: { ga4: rastreio.ga4Id, ga4Servidor: ga4ServidorLigado(rastreio), pixel: rastreio.pixelId, metaServidor: metaServidorLigado(rastreio) },
    lgpd: { documentoDias: DIAS_RETENCAO_DOCUMENTO, documentoSemDecisaoDias: DIAS_RETENCAO_SEM_DECISAO, carrinhoDias: 60, solicitacoesAbertas: lgpd.n },
  };
}
export type RetratoConfiguracoes = Awaited<ReturnType<typeof retratoConfiguracoes>>;
