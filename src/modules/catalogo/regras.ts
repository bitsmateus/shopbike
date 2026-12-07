/*
 * Regras puras do catálogo (sem banco): endereço amigável, validação do formulário
 * e o que falta para publicar. Usadas no servidor e na tela.
 */
import { z } from "zod";

/** "Oggi Big Wheel 7.0 – 2027!" → "oggi-big-wheel-7-0-2027" */
export function gerarSlug(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90)
    .replace(/-+$/, "");
}

export const STATUS = ["rascunho", "ativo", "inativo"] as const;
export type Status = (typeof STATUS)[number];
export const ROTULO_STATUS: Record<Status, string> = { rascunho: "Rascunho", ativo: "Ativo", inativo: "Inativo" };

export const SELOS = ["Lançamento", "Promoção", "Seminova", "Exclusivo", "Sob encomenda"] as const;
export const DISPONIBILIDADES = ["Pronta entrega", "Sob encomenda (15 dias)", "Pré-venda", "Produção própria (5 dias)"] as const;
export const TABELAS_TAMANHO = ["Quadro MTB (15 a 21)", "Quadro speed (50 a 58)", "Vestuário P a GG", "Capacete P/M/G"] as const;

/** Medidas de cada tabela (fixas nesta versão; a do capacete ainda sem medidas). Mostradas no painel e na página do produto. */
export const MEDIDAS_TABELA: Record<string, { colunas: string[]; linhas: string[][]; dica: string }> = {
  "Quadro MTB (15 a 21)": {
    colunas: ["Quadro", "Altura", "Entreperna"],
    linhas: [["15 / S", "1,55 a 1,65 m", "68 a 74 cm"], ["17 / M", "1,65 a 1,75 m", "74 a 80 cm"], ["19 / L", "1,75 a 1,85 m", "80 a 86 cm"], ["21 / XL", "1,85 a 1,95 m", "86 a 92 cm"]],
    dica: "Medida da entreperna: em pé, descalço, do chão até a virilha.",
  },
  "Quadro speed (50 a 58)": {
    colunas: ["Quadro", "Altura", "Entreperna"],
    linhas: [["50", "1,58 a 1,68 m", "72 a 77 cm"], ["54", "1,70 a 1,78 m", "78 a 83 cm"], ["58", "1,82 a 1,92 m", "85 a 90 cm"]],
    dica: "Medida da entreperna: em pé, descalço, do chão até a virilha.",
  },
  "Vestuário P a GG": {
    colunas: ["Tamanho", "Tórax (cm)", "Cintura (cm)"],
    linhas: [["P", "88–94", "74–80"], ["M", "94–100", "80–86"], ["G", "100–106", "86–92"], ["GG", "106–112", "92–98"]],
    dica: "Meça com a fita rente ao corpo, sem apertar.",
  },
};
export const ESTADOS_SEMINOVA = ["Excelente", "Muito bom", "Bom", "Regular"] as const;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const textoLivre = (max: number) => z.string().trim().max(max, `Até ${max} caracteres.`);
const inteiroOuNulo = (min: number, max: number, msg: string) => z.number().int(msg).min(min, msg).max(max, msg).nullable();

export const VariacaoEntrada = z.object({
  id: z.string().uuid().optional(),
  sku: z.string().trim().min(1, "SKU obrigatório.").max(60, "SKU até 60 caracteres.").regex(/^[A-Za-z0-9._\-/]+$/, "SKU só com letras, números e . _ - /"),
  ean: z.string().trim().regex(/^(\d{8}|\d{12,14})?$/, "EAN com 8, 12, 13 ou 14 dígitos."),
  tamanho: textoLivre(30),
  cor: textoLivre(40),
  corHex: z.string().trim().regex(/^(#[0-9a-fA-F]{6})?$/, "Cor no formato #RRGGBB."),
  aro: textoLivre(20),
  estoque: z.number().int("Estoque inteiro.").min(0, "Estoque não pode ser negativo.").max(100_000, "Estoque alto demais."),
  ativo: z.boolean(),
});

export const ProdutoEntrada = z
  .object({
    id: z.string().uuid().optional(),
    nome: z.string().trim().min(2, "Digite o nome do produto.").max(200, "Nome até 200 caracteres."),
    slug: z.string().trim().max(90, "Endereço até 90 caracteres."),
    codigo: z.string().trim().min(1, "Código interno obrigatório.").max(60, "Código até 60 caracteres."),
    ean: z.string().trim().regex(/^(\d{8}|\d{12,14})?$/, "EAN com 8, 12, 13 ou 14 dígitos."),
    marcaId: z.string().uuid().nullable(),
    status: z.enum(STATUS),
    descricaoCurta: textoLivre(300),
    descricao: textoLivre(20_000),
    ficha: z.array(z.object({ nome: textoLivre(60), valor: textoLivre(200) })).max(40, "Até 40 linhas na ficha."),
    garantia: textoLivre(120),
    disponibilidade: z.enum(DISPONIBILIDADES),
    tabelaTamanhos: z.enum(TABELAS_TAMANHO).nullable(),
    precoCentavos: z.number().int().min(0, "Preço não pode ser negativo.").max(100_000_000, "Preço alto demais."),
    precoDeCentavos: z.number().int().min(0).max(100_000_000).nullable(),
    sobConsulta: z.boolean(),
    limiteParcelas: inteiroOuNulo(1, 21, "Parcelas de 1 a 21."),
    pesoGramas: inteiroOuNulo(0, 200_000, "Peso de 0 a 200 kg."),
    alturaCm: inteiroOuNulo(0, 300, "Medida de 0 a 300 cm."),
    larguraCm: inteiroOuNulo(0, 300, "Medida de 0 a 300 cm."),
    comprimentoCm: inteiroOuNulo(0, 300, "Medida de 0 a 300 cm."),
    manuseioDias: z.number().int().min(0, "De 0 a 60 dias.").max(60, "De 0 a 60 dias."),
    seoTitulo: textoLivre(70),
    seoDescricao: textoLivre(170),
    videoUrl: z.string().trim().regex(/^(https:\/\/(www\.)?(youtube\.com|youtu\.be|vimeo\.com)\/\S+)?$/, "Use um link do YouTube ou do Vimeo."),
    selos: z.array(z.enum(SELOS)).max(SELOS.length),
    tags: z.array(z.string().trim().min(1).max(40)).max(30, "Até 30 tags."),
    seminova: z
      .object({ estado: z.enum(ESTADOS_SEMINOVA), laudo: textoLivre(2000), ano: textoLivre(10), revisadoPor: textoLivre(80), garantia: textoLivre(60) })
      .nullable(),
    categorias: z.array(z.object({ id: z.string().uuid(), principal: z.boolean() })).max(10, "Até 10 categorias."),
    variacoes: z.array(VariacaoEntrada).max(200, "Até 200 variações."),
  })
  .superRefine((p, ctx) => {
    if (p.slug && !SLUG.test(p.slug)) ctx.addIssue({ code: "custom", path: ["slug"], message: "Só letras minúsculas, números e hífen (ex.: oggi-big-wheel-7-0)." });
    if (p.precoDeCentavos !== null && p.precoDeCentavos <= p.precoCentavos) ctx.addIssue({ code: "custom", path: ["precoDeCentavos"], message: "O preço “de” precisa ser maior que o preço de venda." });
    const skus = p.variacoes.map((v) => v.sku.toUpperCase());
    skus.forEach((s, i) => {
      if (skus.indexOf(s) !== i) ctx.addIssue({ code: "custom", path: ["variacoes", i, "sku"], message: "SKU repetido neste produto." });
    });
    if (p.categorias.filter((c) => c.principal).length > 1) ctx.addIssue({ code: "custom", path: ["categorias"], message: "Só uma categoria principal." });
  });

export type ProdutoEntrada = z.infer<typeof ProdutoEntrada>;
export type VariacaoEntrada = z.infer<typeof VariacaoEntrada>;

/** O que impede o produto de ficar visível na loja. Vazio = pode publicar. */
export function problemasParaPublicar(p: Pick<ProdutoEntrada, "precoCentavos" | "categorias" | "variacoes" | "descricaoCurta" | "descricao"> & { sobConsulta?: boolean }): string[] {
  const r: string[] = [];
  // "sob consulta" publica sem preço: a loja mostra "Consulte" e chama no WhatsApp
  if (p.precoCentavos <= 0 && !p.sobConsulta) r.push("Defina o preço (ou marque “sob consulta”).");
  if (!p.categorias.length) r.push("Escolha pelo menos uma categoria.");
  if (!p.variacoes.some((v) => v.ativo)) r.push("Tenha pelo menos uma variação ativa.");
  if (!p.descricaoCurta.trim() && !p.descricao.trim()) r.push("Escreva uma descrição.");
  return r;
}

/** Limpa o que veio do formulário: tira linhas vazias da ficha, repete tags, garante uma categoria principal. */
export function normalizarEntrada(p: ProdutoEntrada): ProdutoEntrada {
  const tags = [...new Set(p.tags.map((t) => gerarSlug(t)).filter(Boolean))];
  const categorias = p.categorias.length && !p.categorias.some((c) => c.principal) ? p.categorias.map((c, i) => ({ ...c, principal: i === 0 })) : p.categorias;
  return {
    ...p,
    slug: p.slug || gerarSlug(p.nome),
    ficha: p.ficha.filter((l) => l.nome && l.valor),
    tags,
    categorias,
    variacoes: p.variacoes.map((v) => ({ ...v, sku: v.sku.toUpperCase(), corHex: v.corHex.toLowerCase() })),
  };
}

/**
 * Texto de dinheiro digitado → centavos, sem passar por float.
 * "4.499,90", "R$ 4499,9", "4499.90", "4499" → 449990 / 449990 / 449990 / 449900. Vazio → 0. Inválido → null.
 */
export function centavosDeTexto(texto: string): number | null {
  const t = texto.replace(/R\$|\s/g, "");
  if (!t) return 0;
  let inteiro: string;
  let fracao = "";
  if (t.includes(",")) {
    const i = t.lastIndexOf(",");
    inteiro = t.slice(0, i);
    fracao = t.slice(i + 1);
    if (!/^(\d{1,3}(\.\d{3})*|\d+)$/.test(inteiro || "0")) return null;
    inteiro = inteiro.replace(/\./g, "");
  } else {
    const m = /^(\d+)\.(\d{1,2})$/.exec(t);
    if (m) [, inteiro, fracao] = m;
    else if (/^(\d{1,3}(\.\d{3})+|\d+)$/.test(t)) inteiro = t.replace(/\./g, "");
    else return null;
  }
  if (!/^\d{0,2}$/.test(fracao)) return null;
  const n = Number(inteiro || "0") * 100 + Number(fracao.padEnd(2, "0"));
  return Number.isSafeInteger(n) ? n : null;
}

/** Centavos → "4.499,90" (para preencher o campo; sem "R$"). */
export function textoDeCentavos(c: number | null): string {
  if (c === null) return "";
  const inteiro = Math.trunc(c / 100);
  return `${inteiro.toLocaleString("pt-BR")},${String(c % 100).padStart(2, "0")}`;
}

/** Erros do zod no formato da tela: { "nome": "…", "variacoes.0.sku": "…" }. */
export function errosPorCampo(e: z.ZodError) {
  const r: Record<string, string> = {};
  for (const i of e.issues) {
    const k = i.path.join(".") || "_";
    r[k] ??= i.message;
  }
  return r;
}
