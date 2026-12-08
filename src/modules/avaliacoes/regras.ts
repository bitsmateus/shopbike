/*
 * Avaliações e perguntas do produto (Passo 25): regras puras, sem banco.
 * Avaliação: só de quem comprou (pedido enviado ou entregue). Pergunta: qualquer visitante.
 * Tudo passa pela moderação antes de aparecer na loja.
 */
import { z } from "zod";

export const STATUS_MODERACAO = ["pendente", "publicada", "recusada"] as const;
export type StatusModeracao = (typeof STATUS_MODERACAO)[number];
export const ROTULO_STATUS_MODERACAO: Record<StatusModeracao, string> = { pendente: "Aguardando", publicada: "Publicada", recusada: "Não publicada" };

/** Pedido nesses status comprova a compra (mesma regra da troca: o produto já saiu da loja). */
export const STATUS_COMPRA_VERIFICADA = ["enviado", "entregue"] as const;

/** Perguntas por rede em 1 hora. */
export const LIMITE_PERGUNTAS_HORA = 5;

/** Como o nome aparece na loja: primeiro nome e inicial do último ("Ana S."). Sem nome: "Cliente". */
export function nomePublico(nome: string) {
  const partes = (nome ?? "").trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return "Cliente";
  const primeiro = partes[0].slice(0, 30);
  const cap = (s: string) => s.charAt(0).toLocaleUpperCase("pt-BR") + s.slice(1).toLocaleLowerCase("pt-BR");
  return partes.length > 1 ? `${cap(primeiro)} ${partes.at(-1)!.charAt(0).toLocaleUpperCase("pt-BR")}.` : cap(primeiro);
}

const semLinks = (t: string) => !/(https?:\/\/|www\.)/i.test(t);

export const AvaliacaoEntrada = z.object({
  nota: z.number().int().min(1, "Escolha de 1 a 5 estrelas.").max(5, "Escolha de 1 a 5 estrelas."),
  titulo: z.string().trim().max(80, "Título com até 80 letras.").default(""),
  texto: z.string().trim().min(10, "Conte um pouco mais (pelo menos 10 letras).").max(2000, "Texto com até 2.000 letras.").refine(semLinks, "Sem links no texto, por favor."),
});
export type AvaliacaoEntrada = z.infer<typeof AvaliacaoEntrada>;

export const PerguntaEntrada = z.object({
  nome: z.string().trim().min(2, "Informe seu nome.").max(60, "Nome com até 60 letras."),
  texto: z.string().trim().min(10, "Escreva a pergunta (pelo menos 10 letras).").max(600, "Pergunta com até 600 letras.").refine(semLinks, "Sem links na pergunta, por favor."),
});
export type PerguntaEntrada = z.infer<typeof PerguntaEntrada>;

export const RespostaEntrada = z.string().trim().max(2000, "Resposta com até 2.000 letras.");

export type ResumoNotas = { media: number; total: number; distribuicao: [number, number, number, number, number] };

/** Média (1 casa) e quantas de cada nota; distribuicao[0] = 1 estrela. */
export function resumoNotas(notas: number[]): ResumoNotas {
  const d: ResumoNotas["distribuicao"] = [0, 0, 0, 0, 0];
  let soma = 0;
  for (const n of notas) {
    if (!Number.isInteger(n) || n < 1 || n > 5) continue;
    d[n - 1]++;
    soma += n;
  }
  const total = d.reduce((a, b) => a + b, 0);
  return { media: total ? Math.round((soma / total) * 10) / 10 : 0, total, distribuicao: d };
}

/** "4,6" */
export const notaTexto = (n: number) => n.toFixed(1).replace(".", ",");

/** aggregateRating e até 5 reviews para o JSON-LD do produto. Sem avaliação publicada, nada (não inventa). */
export function jsonLdAvaliacoes(r: ResumoNotas, lista: { nome: string; nota: number; texto: string; titulo: string; data: string }[]) {
  if (!r.total) return {};
  return {
    aggregateRating: { "@type": "AggregateRating", ratingValue: r.media, reviewCount: r.total, bestRating: 5, worstRating: 1 },
    review: lista.slice(0, 5).map((a) => ({
      "@type": "Review",
      author: { "@type": "Person", name: a.nome },
      datePublished: a.data.slice(0, 10),
      reviewRating: { "@type": "Rating", ratingValue: a.nota, bestRating: 5, worstRating: 1 },
      ...(a.titulo ? { name: a.titulo } : {}),
      reviewBody: a.texto,
    })),
  };
}
