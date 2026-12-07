/*
 * Carga de exemplo: os 18 produtos do protótipo (src/mock/catalogo.ts) no banco, para testar
 * o painel enquanto a importação da Climba (Passo 12) não chega.
 * Só com o catálogo vazio e fora da produção.
 */
import "server-only";
import { count } from "drizzle-orm";
import { banco, schema } from "@/db";
import { categorias as catsMock, marcas as marcasMock, produtos as prodsMock } from "@/mock/catalogo";
import { registrar } from "@/modules/auditoria";
import type { Contexto, UsuarioSessao } from "@/modules/auth/sessao";
import { dadosDoCadastro, notaCadastro } from "./qualidade";
import { gerarSlug } from "./regras";

export const exemploPermitido = () => process.env.APP_AMBIENTE !== "producao";

const tabelaDe = (cat: string, tipo: string) =>
  cat === "mtb" || cat === "seminovas" ? "Quadro MTB (15 a 21)" : cat === "speed" ? "Quadro speed (50 a 58)" : cat === "vestuario" ? "Vestuário P a GG" : tipo === "Capacete" ? "Capacete P/M/G" : null;

export async function carregarCatalogoExemplo(u: Pick<UsuarioSessao, "id" | "nome">, ctx: Contexto) {
  if (!exemploPermitido()) return { ok: false as const, erro: "A carga de exemplo não roda em produção." };
  const b = banco();
  if (!b) return { ok: false as const, erro: "Banco não configurado." };
  const [{ total }] = await b.db.select({ total: count() }).from(schema.produto);
  if (total > 0) return { ok: false as const, erro: "O catálogo já tem produtos." };

  await b.db.transaction(async (tx) => {
    // árvore: grupos → categorias
    const grupos = [...new Set(catsMock.map((c) => c.grupo))];
    const idCategoria = new Map<string, string>();
    for (const [i, g] of grupos.entries()) {
      const [pai] = await tx.insert(schema.categoria).values({ nome: g, slug: gerarSlug(g), ordem: i + 1 }).onConflictDoNothing().returning({ id: schema.categoria.id });
      if (!pai) continue;
      for (const [j, c] of catsMock.filter((x) => x.grupo === g).entries()) {
        const [cat] = await tx.insert(schema.categoria).values({ nome: c.nome, slug: c.slug, paiId: pai.id, ordem: j + 1 }).onConflictDoNothing().returning({ id: schema.categoria.id });
        if (cat) idCategoria.set(c.slug, cat.id);
      }
    }
    const idMarca = new Map<string, string>();
    for (const m of marcasMock) {
      const [r] = await tx.insert(schema.marca).values({ nome: m, slug: gerarSlug(m) }).onConflictDoNothing().returning({ id: schema.marca.id });
      if (r) idMarca.set(m, r.id);
    }
    const codigos = new Set<string>();
    for (const p of prodsMock) {
      // código = prefixo do SKU; as seminovas do exemplo repetem o prefixo (SN), então ganham sufixo
      let codigo = p.variacoes[0].sku.split("-")[0].toUpperCase();
      for (let k = 2; codigos.has(codigo); k++) codigo = `${p.variacoes[0].sku.split("-")[0].toUpperCase()}-${k}`;
      codigos.add(codigo);
      const [novo] = await tx
        .insert(schema.produto)
        .values({
          codigo,
          nome: p.nome,
          slug: p.slug,
          marcaId: idMarca.get(p.marca) ?? null,
          status: "ativo",
          // primeira frase (o ponto de "7.0" não encerra a frase)
          descricaoCurta: (/^.+?[.!?](?=\s|$)/.exec(p.descricao)?.[0] ?? p.descricao).slice(0, 300),
          descricao: p.descricao,
          ficha: p.caracteristicas.map(([nome, valor]) => ({ nome, valor })),
          garantia: p.garantia,
          disponibilidade: p.selos.includes("Sob encomenda") ? "Sob encomenda (15 dias)" : "Pronta entrega",
          tabelaTamanhos: tabelaDe(p.categoria, p.tipo),
          precoCentavos: p.preco,
          precoDeCentavos: p.precoDe ?? null,
          sobConsulta: false,
          limiteParcelas: p.limiteParcelas ?? null,
          seoTitulo: `${p.nome} | ShopBike`.slice(0, 70),
          seoDescricao: p.descricao.slice(0, 160),
          videoUrl: p.qualidade.video ? "https://www.youtube.com/watch?v=exemplo" : null,
          selos: p.selos.filter((s) => ["Lançamento", "Promoção", "Seminova", "Exclusivo", "Sob encomenda"].includes(s)),
          tags: [gerarSlug(p.tipo)],
          notaCadastro: notaCadastro(dadosDoCadastro({ fotos: 0, videoUrl: p.qualidade.video ? "https://www.youtube.com/watch?v=exemplo" : null, descricao: p.descricao, ficha: p.caracteristicas.map(([nome, valor]) => ({ nome, valor })), seoDescricao: p.descricao.slice(0, 160) })),
          seminova: p.seminova ? { estado: p.seminova.estado, laudo: p.seminova.laudo, ano: "", revisadoPor: "Oficina ShopBike", garantia: p.garantia } : null,
        })
        .returning({ id: schema.produto.id });
      const cat = idCategoria.get(p.categoria);
      if (cat) await tx.insert(schema.produtoCategoria).values({ produtoId: novo.id, categoriaId: cat, principal: true });
      await tx.insert(schema.variacao).values(
        p.variacoes.map((v, i) => ({
          produtoId: novo.id,
          sku: v.sku.toUpperCase(),
          tamanho: v.tamanho,
          cor: v.cor,
          corHex: p.cores.find((c) => c.nome === v.cor)?.hex ?? null,
          aro: p.aro ?? null,
          estoque: v.estoque,
          ordem: i,
        })),
      );
    }
  });
  await registrar({ categoria: "acao", acao: "catalogo.exemplo", descricao: `Carregou o catálogo de exemplo (${prodsMock.length} produtos)`, usuario: u, alvo: "Catálogo", ip: ctx.ip });
  return { ok: true as const, produtos: prodsMock.length };
}
