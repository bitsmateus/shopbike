import { z } from "zod";

/*
 * Validação do site que chega do editor (borda: server functions).
 * Confere a estrutura e limita tamanhos; o conteúdo de cada bloco é texto livre
 * do lojista e é sempre renderizado como texto (React escapa).
 */

const texto = z.string().max(5_000);
const url = z.string().max(500).refine((v) => v === "" || v.startsWith("/") || v.startsWith("#") || /^https:\/\//.test(v), "link inválido");
const cor = z.string().regex(/^(#[0-9a-fA-F]{6}|transparent)$/, "cor inválida");

const bloco = z.object({
  id: z.string().min(1).max(40),
  tipo: z.enum(["avisos", "banner", "beneficios", "categorias", "produtos", "marcasDestaque", "outrasCategorias", "institucional", "marcas", "cadastro", "bannersDuplos", "contador", "texto", "video", "perguntas", "espaco"]),
  props: z.record(z.string(), z.unknown()),
  estilo: z.object({ fundo: cor, cor: cor.optional(), espacoAcima: z.number().min(0).max(200), espacoAbaixo: z.number().min(0).max(200), centralizar: z.boolean().optional() }),
  visivel: z.object({ d: z.boolean(), t: z.boolean(), m: z.boolean() }),
  agenda: z.object({ ativa: z.boolean(), de: z.string().max(20), ate: z.string().max(20) }),
  ancora: z.string().max(60).optional(),
});

const pagina = z.object({
  nome: z.string().min(1).max(120),
  slug: z.string().regex(/^\/[a-z0-9-]*$/, "endereço inválido"),
  status: z.enum(["rascunho", "publicada", "agendada"]),
  publicarEm: z.string().max(20),
  tirarEm: z.string().max(20),
  substituiInicial: z.boolean(),
  seoTitulo: z.string().max(160),
  seoDescricao: z.string().max(320),
  blocos: z.array(bloco).max(80),
});

export const siteSchema = z.object({
  versao: z.literal(1),
  cabecalho: z.object({
    busca: texto,
    atalhos: z.array(z.object({ linha1: texto, linha2: texto, icone: z.enum(["atendimento", "conta", "favoritos"]), link: url })).max(6),
    menu: z.array(z.object({ texto, link: url, submenu: z.boolean() })).max(20),
  }),
  rodape: z.object({ colunas: z.array(z.object({ titulo: texto, links: texto })).max(6), whatsapp: texto, telefone: texto, email: texto, horarios: texto, selos: texto, dadosEmpresa: texto }),
  estilos: z.object({
    corMenu: cor,
    corDestaque: cor,
    corParcela: cor,
    fundo: cor,
    fonteTexto: z.enum(["Montserrat", "Inter", "Urbanist"]),
    fonteTitulo: z.enum(["Oswald", "Montserrat"]),
    largura: z.union([z.literal(1115), z.literal(1200), z.literal(1320)]),
    parcelasMax: z.number().int().min(1).max(21),
    whatsappFlutuante: z.boolean(),
  }),
  paginas: z.record(z.string().regex(/^[a-z0-9-]{1,60}$/), pagina).refine((p) => !!p.inicial, "falta a página inicial"),
});
