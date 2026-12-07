/*
 * Registro de erros do servidor (chamado pelo onRequestError do src/instrumentation.ts).
 * Sem "server-only" e sem o @/db: roda no instrumentation, fora das telas; usa o driver direto.
 * Nunca lança erro: se não conseguir gravar, fica só o log.
 */
import { createHash } from "node:crypto";
import postgres, { type Sql } from "postgres";

/** Apaga o que pode ser dado pessoal ou segredo: e-mails, tokens, números longos (CPF, cartão, telefone). */
export function limparTexto(texto: string) {
  return texto
    .replace(/[^\s@'"<>]+@[^\s@'"<>]+\.[a-z]{2,}/gi, "[e-mail]")
    // só com "=" ou ":" (token=…, "senha": "…"); "Unexpected token '<'" continua legível
    .replace(/(token|senha|password|secret|chave|authorization)(["']?\s*[:=]\s*["']?|\s+(?=[A-Za-z0-9_-]{12,}))[^\s"'&,;)]+/gi, "$1$2[oculto]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[token]")
    // 8 dígitos ou mais, mesmo com pontos, traços, barras, espaços e parênteses (CPF, CNPJ, cartão, telefone);
    // números curtos (pedido 48213) ficam, porque ajudam a entender o erro
    .replace(/\(?\d[\d.\-/ ()]{6,}\d/g, (m) => ((m.match(/\d/g) ?? []).length >= 8 ? "[número]" : m));
}

/** Caminho sem a parte depois do "?" (pode ter token de link de senha). */
export const caminhoSemBusca = (caminho: string) => caminho.split("?")[0].slice(0, 300);

/**
 * Assinatura do erro: o mesmo erro no mesmo lugar vira uma linha só (com o contador).
 * Números e ids na mensagem não contam, para "pedido 123" e "pedido 456" agruparem juntos.
 */
export function assinaturaDoErro(rota: string, mensagem: string) {
  const normal = mensagem.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "#").replace(/\d+/g, "#").slice(0, 300);
  return createHash("sha256").update(`${rota}\n${normal}`).digest("hex").slice(0, 32);
}

const global = globalThis as unknown as { __sbErrosSql?: Sql };

export type ErroCapturado = { erro: unknown; rota: string; caminho: string; tipo: string; metodo?: string };

export async function registrarErro({ erro, rota, caminho, tipo, metodo }: ErroCapturado) {
  const bruta = erro instanceof Error ? erro.message : String(erro);
  const mensagem = limparTexto(bruta).slice(0, 500) || "(sem mensagem)";
  const pilha = erro instanceof Error && erro.stack ? limparTexto(erro.stack).slice(0, 3000) : null;
  const digest = typeof erro === "object" && erro !== null && "digest" in erro ? String((erro as { digest: unknown }).digest).slice(0, 100) : null;
  const onde = rota || caminhoSemBusca(caminho);

  console.log(JSON.stringify({ nivel: "erro", evento: "servidor.erro", rota: onde, tipo, mensagem, digest }));
  if (!process.env.DATABASE_URL) return;
  try {
    global.__sbErrosSql ??= postgres(process.env.DATABASE_URL, { max: 2, idle_timeout: 30, connect_timeout: 5, onnotice: () => {} });
    const sql = global.__sbErrosSql;
    await sql`
      insert into erro_sistema (assinatura, rota, tipo, metodo, mensagem, pilha, digest)
      values (${assinaturaDoErro(onde, mensagem)}, ${onde}, ${tipo}, ${metodo ?? null}, ${mensagem}, ${pilha}, ${digest})
      on conflict (assinatura) do update set
        ocorrencias = erro_sistema.ocorrencias + 1,
        ultima_vez = now(),
        resolvido = false,
        pilha = excluded.pilha,
        digest = excluded.digest`;
  } catch (e) {
    console.log(JSON.stringify({ nivel: "erro", evento: "servidor.erro_nao_gravado", motivo: e instanceof Error ? e.message : String(e) }));
  }
}
