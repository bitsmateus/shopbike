/*
 * Apoio dos testes de integração de loja, pedido e antifraude: produto, forma de entrega e checkout.
 * Cada chamada cria dados novos (o banco de teste guarda tudo entre uma execução e outra).
 */
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import type { UsuarioSessao } from "@/modules/auth/sessao";
import { salvarProduto } from "@/modules/catalogo/repositorio";
import { salvarForma } from "@/modules/pedidos/frete";
import { visaoDoCarrinho, type EntradaPedido, type Escolha } from "@/modules/pedidos/repositorio";
import { criarUsuario, db } from "./apoio";

/** IP próprio de cada execução: o limite de pedidos por IP por hora não pega a execução anterior. */
export const ctx = { ip: `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` };
export const ipUnico = () => `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
let n = 0;
/** Único entre arquivos que rodam em paralelo (só a hora repetia e um teste via o cliente do outro). */
export const unico = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}p${++n}`;

export async function admin(): Promise<UsuarioSessao> {
  const u = await criarUsuario();
  return { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, permissoes: ["catalogo", "marketing", "usuarios", "pedidos.ver", "pedidos.alterar"], deveTrocarSenha: false, sessaoId: "00000000-0000-0000-0000-000000000000" };
}

/** CPF válido diferente a cada chamada. */
let semente = 100_000_000 + (Date.now() % 800_000_000);
export function cpf() {
  const b = String(++semente).padStart(9, "0").slice(-9).split("").map(Number);
  const dv = (d: number[]) => {
    const r = (d.reduce((s, x, i) => s + x * (d.length + 1 - i), 0) * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = dv(b);
  return [...b, d1, dv([...b, d1])].join("");
}

export async function novoProduto(u: UsuarioSessao, o: { preco?: number; estoque?: number; categoriaId?: string; peso?: number | null } = {}) {
  const k = unico();
  const r = await salvarProduto(
    {
      nome: `Produto Pedido ${k}`, slug: "", codigo: `P${k}`.toUpperCase(), ean: "", marcaId: null, status: "rascunho", descricaoCurta: "Resumo", descricao: "Descrição", ficha: [],
      garantia: "", disponibilidade: "Pronta entrega", tabelaTamanhos: null, precoCentavos: o.preco ?? 100_000, precoDeCentavos: null, sobConsulta: false, limiteParcelas: null,
      pesoGramas: o.peso ?? 2_000, alturaCm: null, larguraCm: null, comprimentoCm: null, manuseioDias: 1, seoTitulo: "", seoDescricao: "", videoUrl: "", selos: [], tags: [], seminova: null,
      categorias: o.categoriaId ? [{ id: o.categoriaId, principal: true }] : [],
      variacoes: [{ sku: `sku-${k}`, ean: "", tamanho: "M", cor: "Preto", corHex: "", aro: "", estoque: o.estoque ?? 3, ativo: true }],
    },
    u,
    ctx,
  );
  if (!r.ok) throw new Error(JSON.stringify(r.erros));
  await db().update(schema.produto).set({ status: "ativo" }).where(eq(schema.produto.id, r.id));
  const [v] = await db().select().from(schema.variacao).where(eq(schema.variacao.produtoId, r.id));
  return { produtoId: r.id, variacaoId: v.id };
}

export const estoqueDe = async (variacaoId: string) => {
  const [v] = await db().select({ estoque: schema.variacao.estoque, reservado: schema.variacao.reservado }).from(schema.variacao).where(eq(schema.variacao.id, variacaoId));
  return v;
};

/** Forma de entrega própria do teste (as formas são da loja toda). */
export async function formaTabela(u: UsuarioSessao, valor = 2_000) {
  const r = await salvarForma({ nome: `Transportadora ${unico()}`, tipo: "tabela", prazoTexto: "", ativo: true, ordem: 5, faixas: [{ nome: "SC", cepInicio: "88000-000", cepFim: "89999-999", valorCentavos: valor, pesoIncluidoGramas: 5_000, adicionalPorKgCentavos: 300, prazoDias: 2 }] }, u, ctx);
  if (!r.ok) throw new Error(r.erro);
  return r.id;
}

export const endereco = { destinatario: "Ana Souza", cep: "88701000", logradouro: "Rua Lauro Müller", numero: "100", complemento: "", bairro: "Centro", cidade: "Tubarão", uf: "SC" };

/** Monta a entrada como o checkout: o total esperado é o que a tela mostrou. */
export async function entrada(carrinhoId: string, formaId: string, o: Partial<EntradaPedido> & { documento?: string } = {}): Promise<EntradaPedido> {
  const escolha: Escolha = { freteFormaId: formaId, forma: o.forma ?? "pix", parcelas: o.parcelas ?? 1 };
  const v = await visaoDoCarrinho(carrinhoId, escolha, endereco.cep);
  return {
    contato: { nome: "Ana Souza", documento: o.documento ?? cpf(), email: "ana@exemplo.com", whatsapp: "48999990000" },
    aceitaWhatsapp: true,
    endereco,
    entrega: null,
    freteFormaId: formaId,
    forma: escolha.forma!,
    parcelas: escolha.parcelas!,
    totalEsperado: v.totais.total,
    ...o,
  };
}
