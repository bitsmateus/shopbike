/*
 * Vínculos e lista de bloqueio: cada dado do pedido vira uma chave normalizada, para que o mesmo
 * CPF, e-mail, telefone, endereço, aparelho ou cartão escrito de jeitos diferentes seja reconhecido.
 * Funções puras (rodam no navegador e no servidor).
 */

export const TIPOS_DADO = ["documento", "email", "telefone", "endereco", "aparelho", "cartao"] as const;
export type TipoDado = (typeof TIPOS_DADO)[number];

export const ROTULO_DADO: Record<TipoDado, string> = {
  documento: "CPF/CNPJ",
  email: "E-mail",
  telefone: "Telefone",
  endereco: "Endereço",
  aparelho: "Aparelho",
  cartao: "Cartão",
};

/** Como digitar cada tipo na lista de bloqueio. */
export const EXEMPLO_DADO: Record<TipoDado, string> = {
  documento: "000.000.000-00",
  email: "nome@exemplo.com",
  telefone: "(48) 99999-0000",
  endereco: "88701-000, 100, apto 3",
  aparelho: "código do aparelho (no detalhe do pedido)",
  cartao: "6 primeiros e 4 últimos: 516292 1234",
};

export type Dado = { tipo: TipoDado; valor: string };

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const digitos = (s: string) => s.replace(/\D/g, "");

/** E-mail: minúsculo, sem "+etiqueta"; no Gmail os pontos não contam (a.b@gmail = ab@gmail). */
export function normalizarEmail(email: string): string | null {
  const e = email.trim().toLowerCase();
  const m = /^([^@\s]+)@([^@\s]+\.[^@\s]+)$/.exec(e);
  if (!m) return null;
  let [, usuario, dominio] = m;
  usuario = usuario.split("+")[0];
  if (dominio === "googlemail.com") dominio = "gmail.com";
  if (dominio === "gmail.com") usuario = usuario.replace(/\./g, "");
  return usuario ? `${usuario}@${dominio}` : null;
}

/** Telefone brasileiro: DDD + número (10 ou 11 dígitos), sem o 55 do país. */
export function normalizarTelefone(tel: string): string | null {
  let d = digitos(tel);
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  return d.length === 10 || d.length === 11 ? d : null;
}

/** Complemento sem acento, minúsculo, só letras e números ("Apto. 3" = "apto 3" = "apto3"). */
const normalizarComplemento = (c: string) => semAcento(c).toLowerCase().replace(/[^a-z0-9]/g, "");

/** Endereço = CEP + número + complemento. Rua e bairro escritos de outro jeito não mudam a chave. */
export function chaveEndereco(e: { cep: string; numero: string; complemento?: string | null }): string | null {
  const cep = digitos(e.cep);
  const numero = normalizarComplemento(e.numero);
  if (cep.length !== 8 || !numero) return null;
  return `${cep}|${numero}|${normalizarComplemento(e.complemento ?? "")}`;
}

/** Cartão = 6 primeiros + 4 últimos (nunca o número inteiro). */
export function chaveCartao(bin: string, final: string): string | null {
  const b = digitos(bin);
  const f = digitos(final);
  return b.length === 6 && f.length === 4 ? `${b}|${f}` : null;
}

/** Valor digitado no painel → chave. null = valor inválido para o tipo. */
export function normalizarDado(tipo: TipoDado, valor: string): string | null {
  const v = valor.trim();
  switch (tipo) {
    case "documento": {
      const d = digitos(v);
      return d.length === 11 || d.length === 14 ? d : null;
    }
    case "email":
      return normalizarEmail(v);
    case "telefone":
      return normalizarTelefone(v);
    case "endereco": {
      const [cep = "", numero = "", ...resto] = v.split(",");
      return chaveEndereco({ cep, numero, complemento: resto.join(" ") });
    }
    case "aparelho":
      return /^[A-Za-z0-9_-]{16,64}$/.test(v) ? v : null;
    case "cartao": {
      const d = digitos(v);
      if (d.length === 10) return chaveCartao(d.slice(0, 6), d.slice(6));
      const m = /^(\d{6})\D+(\d{4})$/.exec(v.replace(/[*•x]/gi, " ").trim());
      return m ? chaveCartao(m[1], m[2]) : null;
    }
  }
}

/** Chave → texto legível no painel. */
export function rotuloDado(tipo: TipoDado, chave: string): string {
  switch (tipo) {
    case "documento":
      return chave.length === 11
        ? chave.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4")
        : chave.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
    case "telefone":
      return chave.replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");
    case "endereco": {
      const [cep, numero, comp] = chave.split("|");
      return `CEP ${cep.replace(/^(\d{5})(\d{3})$/, "$1-$2")}, nº ${numero}${comp ? `, ${comp}` : ""}`;
    }
    case "cartao": {
      const [bin, final] = chave.split("|");
      return `${bin}••••••${final}`;
    }
    case "aparelho":
      return chave.slice(0, 10) + "…";
    default:
      return chave;
  }
}

type EnderecoMin = { cep: string; numero: string; complemento?: string | null };

/** Todos os dados de um pedido que viram vínculo (sem repetir). */
export function dadosDoPedido(p: {
  documento: string;
  email: string;
  whatsapp: string;
  entrega?: EnderecoMin | null;
  cobranca?: EnderecoMin | null;
  aparelho?: string | null;
  /** chave(s) do(s) cartão(ões) usado(s) (6 primeiros | 4 últimos), quando o pedido já tem pagamento */
  cartao?: string | string[] | null;
}): Dado[] {
  const lista: (Dado | null)[] = [
    { tipo: "documento", valor: digitos(p.documento) },
    ((v) => (v ? { tipo: "email" as const, valor: v } : null))(normalizarEmail(p.email)),
    ((v) => (v ? { tipo: "telefone" as const, valor: v } : null))(normalizarTelefone(p.whatsapp)),
    ((v) => (v ? { tipo: "endereco" as const, valor: v } : null))(p.entrega ? chaveEndereco(p.entrega) : null),
    ((v) => (v ? { tipo: "endereco" as const, valor: v } : null))(p.cobranca ? chaveEndereco(p.cobranca) : null),
    p.aparelho && normalizarDado("aparelho", p.aparelho) ? { tipo: "aparelho", valor: p.aparelho } : null,
    ...[p.cartao ?? []].flat().map((c): Dado | null => (/^\d{6}\|\d{4}$/.test(c) ? { tipo: "cartao", valor: c } : null)),
  ];
  const vistos = new Set<string>();
  return lista.filter((d): d is Dado => {
    if (!d || !d.valor) return false;
    const k = `${d.tipo}:${d.valor}`;
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}
