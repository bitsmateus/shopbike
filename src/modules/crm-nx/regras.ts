/*
 * CRM NX (API Z-PRO da NX Systems), Passo 26: regras puras do envio de leads e vendas.
 *
 * Cada envio é uma oportunidade (`createOpportunity`, que também cria ou acha o contato pelo número)
 * mais a tag do site no contato (`addTagContact`). O CRM identifica o contato pelo WhatsApp:
 * lead ou pedido sem número não vai (fica "ignorado").
 */

export type ConfigCrm = {
  /** URL, ID da API e token presentes e NX_CRM_LIGADO=1 */
  ligado: boolean;
  /** faltando algo para ligar (mostrado no painel; nunca o valor) */
  falta: string[];
  base: string;
  pipelineId: number | null;
  etapaLeadId: number | null;
  etapaVendaId: number | null;
  responsavelId: number | null;
  tagSiteId: number | null;
};

const inteiro = (v: string | undefined) => {
  const n = Number(v);
  return v && Number.isInteger(n) && n > 0 ? n : null;
};

/** Lida a cada uso (os testes trocam pelo ambiente). */
export function configCrm(env: Record<string, string | undefined> = process.env): ConfigCrm {
  const url = (env.NX_API_URL || "https://appapi.nxsystems.com.br").replace(/\/+$/, "");
  const id = env.NX_API_ID?.trim() ?? "";
  const cfg = {
    pipelineId: inteiro(env.NX_CRM_FUNIL_ID),
    etapaLeadId: inteiro(env.NX_CRM_ETAPA_LEAD_ID),
    etapaVendaId: inteiro(env.NX_CRM_ETAPA_VENDA_ID),
    responsavelId: inteiro(env.NX_CRM_RESPONSAVEL_ID),
    tagSiteId: inteiro(env.NX_CRM_TAG_SITE_ID),
  };
  const falta: string[] = [];
  if (!id) falta.push("NX_API_ID");
  if (!env.NX_API_TOKEN) falta.push("NX_API_TOKEN");
  if (!cfg.pipelineId) falta.push("NX_CRM_FUNIL_ID");
  if (!cfg.etapaLeadId) falta.push("NX_CRM_ETAPA_LEAD_ID");
  if (!cfg.etapaVendaId) falta.push("NX_CRM_ETAPA_VENDA_ID");
  return { ligado: env.NX_CRM_LIGADO === "1" && falta.length === 0, falta, base: `${url}/v2/api/external/${encodeURIComponent(id)}`, ...cfg };
}

/**
 * Número no formato do CRM (55 + DDD + número). Aceita o que a loja guarda (só dígitos, com DDD)
 * e o que já vem com 55. Celular brasileiro: 10 ou 11 dígitos sem o 55.
 */
export function numeroNx(valor: string | null | undefined): string | null {
  const d = (valor ?? "").replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return d;
  return null;
}

/** O CRM recebe o valor em reais com casas decimais (ex.: 1234.5). A loja guarda centavos. */
export const reaisDeCentavos = (c: number) => Math.round(c) / 100;

/** Data no fuso da loja (AAAA-MM-DD), para a previsão de fechamento. */
export function dataLoja(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

const ROTULO_ORIGEM: Record<string, string> = { popup: "pop-up", rodape: "rodapé", avise_me: "avise-me", outro: "site" };

export type LeadParaCrm = { nome: string; email: string | null; whatsapp: string | null; origem: string; interesse: string; pagina: string; criadoEm: Date };

export type Oportunidade = {
  number: string;
  contactName: string;
  email?: string;
  name: string;
  value: number;
  status: "open" | "win";
  pipelineId: number;
  stageId: number;
  responsibleId?: number;
  closingForecast?: string;
  description: string;
};

type Montado = { ok: true; oportunidade: Oportunidade } | { ok: false; ignorar: true; motivo: string };

const SEM_NUMERO = "sem WhatsApp: o CRM NX identifica o contato pelo número";

/** Lead do site → oportunidade aberta na etapa de lead. */
export function oportunidadeDoLead(l: LeadParaCrm, cfg: ConfigCrm): Montado {
  const number = numeroNx(l.whatsapp);
  if (!number) return { ok: false, ignorar: true, motivo: SEM_NUMERO };
  const origem = ROTULO_ORIGEM[l.origem] ?? l.origem;
  const linhas = [`Lead do site (${origem}) em ${dataLoja(l.criadoEm).split("-").reverse().join("/")}.`];
  if (l.interesse) linhas.push(`Interesse: ${l.interesse}`);
  if (l.pagina) linhas.push(`Página: ${l.pagina}`);
  return {
    ok: true,
    oportunidade: {
      number,
      contactName: l.nome.trim() || "Lead do site",
      ...(l.email ? { email: l.email } : {}),
      name: l.interesse ? `Site: ${l.interesse}`.slice(0, 120) : `Lead do site (${origem})`,
      value: 0,
      status: "open",
      pipelineId: cfg.pipelineId!,
      stageId: cfg.etapaLeadId!,
      ...(cfg.responsavelId ? { responsibleId: cfg.responsavelId } : {}),
      description: linhas.join("\n").slice(0, 2000),
    },
  };
}

export type VendaParaCrm = {
  numero: number;
  canal: string;
  contato: { nome: string; email: string; whatsapp: string };
  totalCentavos: number;
  pagoEm: Date;
  formaPagamento: string;
  parcelas: number;
  cupomCodigo: string | null;
  vendedor: string | null;
  itens: { nome: string; variacaoTexto: string; qtd: number }[];
};

const CANAL: Record<string, string> = { site: "site", link: "link de pagamento", ia: "IA" };

/** Pedido pago → oportunidade ganha na etapa de venda, com o valor e os itens na descrição. */
export function oportunidadeDaVenda(v: VendaParaCrm, cfg: ConfigCrm): Montado {
  const number = numeroNx(v.contato.whatsapp);
  if (!number) return { ok: false, ignorar: true, motivo: SEM_NUMERO };
  const pagamento = v.formaPagamento === "pix" ? "Pix" : `cartão em ${v.parcelas}x`;
  const linhas = [
    `Pedido #${v.numero} pago em ${dataLoja(v.pagoEm).split("-").reverse().join("/")} (${CANAL[v.canal] ?? v.canal}), ${pagamento}.`,
    ...v.itens.slice(0, 30).map((i) => `- ${i.qtd}x ${i.nome}${i.variacaoTexto ? ` (${i.variacaoTexto})` : ""}`),
  ];
  if (v.itens.length > 30) linhas.push(`- e mais ${v.itens.length - 30} itens`);
  if (v.cupomCodigo) linhas.push(`Cupom: ${v.cupomCodigo}`);
  if (v.vendedor) linhas.push(`Vendedor: ${v.vendedor}`);
  return {
    ok: true,
    oportunidade: {
      number,
      contactName: v.contato.nome.trim() || "Cliente do site",
      ...(v.contato.email ? { email: v.contato.email } : {}),
      name: `Pedido #${v.numero} (site)`,
      value: reaisDeCentavos(v.totalCentavos),
      status: "win",
      pipelineId: cfg.pipelineId!,
      stageId: cfg.etapaVendaId!,
      ...(cfg.responsavelId ? { responsibleId: cfg.responsavelId } : {}),
      closingForecast: dataLoja(v.pagoEm),
      description: linhas.join("\n").slice(0, 2000),
    },
  };
}

/**
 * Tira de um texto o que não pode ir para log nem tela: o token e sequências longas de dígitos
 * (telefone, CPF). Corta em 300 letras.
 */
export function textoSeguro(t: string, token = ""): string {
  let s = token ? t.split(token).join("•••") : t;
  s = s.replace(/Bearer\s+\S+/gi, "Bearer •••").replace(/\d[\d\s().-]{7,}\d/g, "•••");
  return s.slice(0, 300);
}

/**
 * Resposta do Z-PRO. A documentação não traz exemplos de resposta; aceita 2xx como sucesso e
 * procura o id em `id`, `opportunity.id` ou `data.id`. Erro: usa `error`/`message` do corpo.
 */
export function lerRespostaNx(status: number, corpo: string): { ok: true; id: string | null } | { ok: false; erro: string; tentarDeNovo: boolean } {
  let j: unknown = null;
  try {
    j = JSON.parse(corpo);
  } catch {
    /* texto puro */
  }
  const o = (j && typeof j === "object" ? j : {}) as Record<string, unknown>;
  if (status >= 200 && status < 300) {
    const cand = [o.id, (o.opportunity as Record<string, unknown> | undefined)?.id, (o.data as Record<string, unknown> | undefined)?.id].find((x) => typeof x === "number" || (typeof x === "string" && x));
    return { ok: true, id: cand === undefined ? null : String(cand) };
  }
  const msg = [o.error, o.message, o.msg].find((x) => typeof x === "string" && x) as string | undefined;
  // 4xx (dado recusado, pipeline/etapa errados) não resolve sozinho, menos 408/429; 5xx e rede, sim
  const tentarDeNovo = status >= 500 || status === 408 || status === 429;
  return { ok: false, erro: `o CRM NX respondeu ${status}${msg ? `: ${msg}` : corpo && !j ? `: ${corpo}` : ""}`, tentarDeNovo };
}

/** Espera até a próxima tentativa depois de um erro: 2, 4, 8, 16 min... até 1 h. Depois de 5, para. */
export const MAX_TENTATIVAS_CRM = 5;
export function proximaTentativaCrm(tentativas: number, agora: Date): Date | null {
  if (tentativas >= MAX_TENTATIVAS_CRM) return null;
  return new Date(agora.getTime() + Math.min(60, 2 ** tentativas) * 60_000);
}

export const ROTULO_SITUACAO_CRM = { pendente: "Na fila", enviado: "No CRM NX", erro: "Erro no envio", ignorado: "Sem WhatsApp" } as const;
