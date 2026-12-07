/*
 * Nota de qualidade do cadastro (0 a 100). Uma regra só para a lista de produtos,
 * a aba "Revisão do cadastro" e o editor: antes a lista usava um número fixo e o
 * editor calculava outro (96 × 100 na Big Wheel).
 */

export const MINIMO_FOTOS = 5;
export const LIMITE_CADASTRO_FRACO = 80;

export type DadosCadastro = {
  fotos: number;
  video: boolean;
  descricaoCompleta: boolean;
  itensFicha: number;
  tamanhoDescricaoSeo: number;
};

export function checklistCadastro(d: DadosCadastro): [boolean, string][] {
  return [
    [d.fotos >= MINIMO_FOTOS, `${d.fotos} ${d.fotos === 1 ? "foto" : "fotos"} (mín. ${MINIMO_FOTOS})`],
    [d.video, "Vídeo"],
    [d.descricaoCompleta, "Descrição completa"],
    [d.itensFicha >= 4, "Ficha técnica (4+ itens)"],
    [d.tamanhoDescricaoSeo >= 100, "Descrição de SEO"],
  ];
}

export function notaCadastro(d: DadosCadastro): number {
  const itens = checklistCadastro(d);
  return Math.round((itens.filter(([ok]) => ok).length / itens.length) * 100);
}

/** Dados do cadastro a partir do produto salvo (a descrição de SEO começa como os 150 primeiros caracteres). */
export function dadosDoProduto(p: {
  qualidade: { fotos: number; video: boolean; descricao: boolean };
  caracteristicas: [string, string][];
  descricao: string;
}): DadosCadastro {
  return {
    fotos: p.qualidade.fotos,
    video: p.qualidade.video,
    descricaoCompleta: p.qualidade.descricao,
    itensFicha: p.caracteristicas.filter(([, v]) => v).length,
    tamanhoDescricaoSeo: p.descricao.slice(0, 150).length,
  };
}

export function notaDoProduto(p: Parameters<typeof dadosDoProduto>[0]): number {
  return notaCadastro(dadosDoProduto(p));
}

export function cadastroFraco(p: Parameters<typeof dadosDoProduto>[0]): boolean {
  return notaDoProduto(p) < LIMITE_CADASTRO_FRACO;
}

/** Dados do cadastro a partir do produto no banco. Fotos ficam em 0 até o Passo 9 (envio de fotos). */
export function dadosDoCadastro(p: { fotos: number; videoUrl: string | null; descricao: string; ficha: { nome: string; valor: string }[]; seoDescricao: string }): DadosCadastro {
  return {
    fotos: p.fotos,
    video: Boolean(p.videoUrl),
    descricaoCompleta: p.descricao.trim().length >= 150,
    itensFicha: p.ficha.filter((l) => l.valor).length,
    tamanhoDescricaoSeo: p.seoDescricao.trim().length,
  };
}
