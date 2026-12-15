/*
 * Páginas institucionais da loja (Passo 28): as 22 páginas que a shopbike.com.br tem hoje na Climba,
 * com o mesmo endereço, para o 301 da virada cair na página certa (políticas, regulamentos, contato,
 * vitrines e landing pages). O editor inclui as que faltam no rascunho e liga os links do rodapé;
 * a loja só muda quando alguém publicar. Funções puras.
 *
 * TODO(confirmar): textos jurídicos (privacidade, termos, trocas) e regulamentos (frete grátis, seguro
 * das MTB) revisados pela ShopBike antes da virada; ver docs/DECISOES.md, Passo 28 (parte 2).
 */
import { lerLinkRodape, paginaNoAr } from "./operacoes";
import { novoBloco } from "./padrao";
import { TEXTOS_INSTITUCIONAIS } from "./institucionais-textos";
import type { Pagina, PropsPorTipo, QualquerBloco, Site } from "./tipos";

/** Limite de cada campo de texto do site (validacao.ts); folga para não estourar. */
const MAX_CORPO = 4_800;

export const WHATSAPP_LOJA = "https://wa.me/554836322030";
const MAPA_LOJA = "https://www.google.com/maps/search/?api=1&query=Avenida+Presidente+Get%C3%BAlio+Vargas+1965+Tubar%C3%A3o+SC";

type ChaveTexto = keyof typeof TEXTOS_INSTITUCIONAIS;

/** Quebra um texto grande em pedaços de até `max` caracteres, sem cortar parágrafo (só se um parágrafo sozinho passar). */
export function partirTexto(texto: string, max = MAX_CORPO): string[] {
  const partes: string[] = [];
  let atual = "";
  for (const p of texto.split(/\n{2,}/)) {
    const par = p.length > max ? p.match(new RegExp(`[\\s\\S]{1,${max}}`, "g"))! : [p];
    for (const x of par) {
      if (atual && atual.length + 2 + x.length > max) {
        partes.push(atual);
        atual = x;
      } else atual = atual ? `${atual}\n\n${x}` : x;
    }
  }
  if (atual) partes.push(atual);
  return partes;
}

/** "## Título" abre uma seção; o texto antes da primeira seção fica embaixo do título da página. */
export function lerSecoes(texto: string): { titulo: string; corpo: string }[] {
  const secoes: { titulo: string; corpo: string }[] = [];
  let atual: { titulo: string; linhas: string[] } = { titulo: "", linhas: [] };
  const fechar = () => {
    const corpo = atual.linhas.join("\n").trim();
    if (atual.titulo || corpo) secoes.push({ titulo: atual.titulo, corpo });
  };
  for (const linha of texto.replace(/\r/g, "").split("\n")) {
    const h = /^##\s+(.+)$/.exec(linha);
    if (h) {
      fechar();
      atual = { titulo: h[1].trim(), linhas: [] };
    } else atual.linhas.push(linha);
  }
  fechar();
  return secoes;
}

/** Título da página + uma seção por bloco "Título e texto" (seção longa continua em blocos sem título). */
export function blocosDeTexto(nome: string, texto: string): QualquerBloco[] {
  const secoes = lerSecoes(texto);
  if (!secoes.length || secoes[0].titulo) secoes.unshift({ titulo: "", corpo: "" });
  secoes[0].titulo = nome;
  const blocos: QualquerBloco[] = [];
  secoes.forEach((s, i) => {
    partirTexto(s.corpo)
      .concat(s.corpo ? [] : [""])
      .forEach((corpo, j) => {
        const primeiro = i === 0 && j === 0;
        blocos.push(
          novoBloco(
            "texto",
            { titulo: j === 0 ? s.titulo : "", corpo },
            {
              espacoAcima: primeiro ? 44 : 0,
              espacoAbaixo: 28,
              centralizar: false,
            },
          ) as QualquerBloco,
        );
      });
  });
  return blocos;
}

type Definicao = {
  nome: string;
  slug: string;
  descricao: string;
  blocos: () => QualquerBloco[];
};

const texto = (chave: ChaveTexto, nome: string, descricao: string): Definicao => ({
  nome,
  slug: `/${chave}`,
  descricao,
  blocos: () => blocosDeTexto(nome, TEXTOS_INSTITUCIONAIS[chave]),
});

/** Chamada no topo + as seções do texto (sem o título da página, que a chamada já faz). */
const comChamada = (nome: string, slug: string, descricao: string, topo: () => QualquerBloco, chave: ChaveTexto): Definicao => ({
  nome,
  slug,
  descricao,
  blocos: () => [topo(), ...blocosDeTexto(nome, TEXTOS_INSTITUCIONAIS[chave]).slice(1)],
});

const chamada = (sobretitulo: string, titulo: string, tituloDestaque: string, textoChamada: string, botao: string, link = WHATSAPP_LOJA) =>
  novoBloco("institucional", { sobretitulo, titulo, tituloDestaque, texto: textoChamada, botao, link }, { espacoAcima: 48, espacoAbaixo: 32 }) as QualquerBloco;

const vitrine = (titulo: string, props: Partial<PropsPorTipo["produtos"]>) =>
  novoBloco("produtos", {
    titulo,
    linkTexto: "",
    link: "",
    quantidade: 8,
    colunas: 4,
    mostrarFrete: true,
    selo: "",
    ...props,
  }) as QualquerBloco;

const atendimento = () => chamada("ATENDIMENTO", "FALE", "CONOSCO", "Precisa de ajuda? Chame a nossa equipe pelo WhatsApp ou mande um e-mail.", "CHAMAR NO WHATSAPP");

/** As 22 páginas, na ordem da lista da Climba. */
export const PAGINAS_INSTITUCIONAIS: Definicao[] = [
  texto("como-comprar", "Como comprar", "Passo a passo para comprar na loja virtual da Shopbike."),
  comChamada("Contato", "/contato", "Telefone, WhatsApp, e-mail, endereço e horário da Shopbike.", atendimento, "contato"),
  {
    nome: "Produtos em destaque",
    slug: "/destaques",
    descricao: "Bikes, peças e acessórios em destaque na Shopbike.",
    blocos: () => [
      vitrine("PRODUTOS EM DESTAQUE", { fonte: "mais-vendidos" }),
      vitrine("EM PROMOÇÃO", {
        fonte: "promocao",
        linkTexto: "VER PROMOÇÕES",
        link: "/promocoes",
      }),
    ],
  },
  texto("entenda-o-prazo", "Entenda o prazo", "Como é contado o prazo de entrega da Shopbike."),
  comChamada("Fale conosco", "/fale-conosco", "Fale com a equipe da Shopbike pelo WhatsApp, telefone ou e-mail.", atendimento, "contato"),
  texto("forma-pagamento", "Forma de pagamento", "Formas de pagamento da Shopbike: Pix, cartão de crédito e pagamento na retirada."),
  {
    nome: "Lançamentos",
    slug: "/lancamentos",
    descricao: "Novidades em bikes, peças e acessórios na Shopbike.",
    blocos: () => [
      vitrine("NOVIDADES DA LOJA", { fonte: "lancamentos" }),
      vitrine("MOUNTAIN BIKES", {
        fonte: "mtb",
        linkTexto: "VER TODAS",
        link: "/c/mtb",
      }),
    ],
  },
  comChamada(
    "Localização",
    "/localizacao",
    "Endereço e horário da loja física da Shopbike em Tubarão/SC.",
    () => chamada("TUBARÃO/SC", "NOSSA", "LOJA", "Venha conhecer o showroom e a oficina da Shopbike.", "VER NO MAPA", MAPA_LOJA),
    "localizacao",
  ),
  texto("condicoes-para-o-bom-uso-e-manutencao-de-sua-bicicleta", "Uso e manutenção da sua bicicleta", "Cuidados de montagem, uso e conservação para a sua bicicleta durar mais."),
  texto("desconto-a-vista", "Desconto à vista", "Regulamento do desconto à vista no Pix e no cartão em 1x."),
  {
    nome: "Presentes · Dia dos Namorados",
    slug: "/dia-dos-namorados",
    descricao: "Presentes para quem ama pedalar: bikes, vestuário, segurança e peças.",
    blocos: () => [
      chamada("PRESENTES", "UM PRESENTE PARA", "CADA TIPO DE PEDAL", "Para quem ama aventura, velocidade, conforto ou aquele pedal leve no fim de semana.", "MONTAR PRESENTE NO WHATSAPP"),
      novoBloco("outrasCategorias", {
        titulo: "Escolha por estilo",
        texto: "Combine bicicleta, capacete, vestuário e acessórios para montar o presente perfeito.",
        linkTexto: "Ver acessórios",
        link: "/c/acessorios",
        itens: [
          {
            titulo: "Bicicletas",
            texto: "Mountain bikes, speed e urbanas",
            imagem: "",
            ilustracao: "mtb",
            link: "/c/mtb",
          },
          {
            titulo: "Vestuário",
            texto: "Jerseys, luvas e conforto no pedal",
            imagem: "",
            ilustracao: "vestuario",
            link: "/c/vestuario",
          },
          {
            titulo: "Segurança",
            texto: "Capacetes e iluminação",
            imagem: "",
            ilustracao: "capacete",
            link: "/c/acessorios",
          },
          {
            titulo: "Peças",
            texto: "Upgrade para quem já pedala",
            imagem: "",
            ilustracao: "pecas",
            link: "/c/pecas",
          },
        ],
      }) as QualquerBloco,
      vitrine("BIKES EM DESTAQUE", {
        fonte: "mtb",
        linkTexto: "VER TODAS",
        link: "/c/mtb",
      }),
      vitrine("VESTUÁRIO", {
        fonte: "vestuario",
        linkTexto: "VER VESTUÁRIO",
        link: "/c/vestuario",
      }),
    ],
  },
  {
    nome: "Fale com um especialista",
    slug: "/fale-com-especialista",
    descricao: "Fale com um especialista da Shopbike e escolha a bike perfeita.",
    blocos: () => [
      chamada("ESPECIALISTAS", "GARANTA SUA", "BIKE DOS SONHOS", "Tenha todas as suas dúvidas resolvidas. Fale com um de nossos especialistas e garanta a bike perfeita.", "FALAR COM UM ESPECIALISTA"),
      novoBloco("beneficios", {
        itens: [
          {
            icone: "star",
            titulo: "Loja física em Tubarão/SC",
            texto: "Showroom completo para visitar",
          },
          {
            icone: "chat",
            titulo: "Consultoria técnica",
            texto: "Equipe treinada para achar a bike ideal",
          },
          {
            icone: "truck",
            titulo: "Envio seguro",
            texto: "Para todo o Brasil, com rastreio",
          },
        ],
      }) as QualquerBloco,
      novoBloco("marcas", {}, { espacoAcima: 48 }) as QualquerBloco,
    ],
  },
  texto("parcelamento-e-pagamento", "Parcelamento e pagamento", "Regulamento de parcelamento e formas de pagamento da Shopbike."),
  {
    nome: "Seguro grátis",
    slug: "/seguro",
    descricao: "Mountain bikes selecionadas com seguro grátis na Shopbike.",
    // TODO(confirmar): condições do seguro (seguradora, cobertura, quais modelos) com a ShopBike
    blocos: () => [
      chamada(
        "MOUNTAIN BIKES",
        "SEGURO GRÁTIS",
        "14 MESES",
        "Mountain bikes selecionadas saem com seguro grátis de 14 meses. Fale com a equipe para saber os modelos e as condições.",
        "FALAR COM A EQUIPE",
      ),
      vitrine("MOUNTAIN BIKES", {
        fonte: "mtb",
        linkTexto: "VER TODAS",
        link: "/c/mtb",
        selo: "SEGURO GRATIS|14 MESES",
      }),
    ],
  },
  texto("shopbike-e-confiavel", "A Shopbike é confiável?", "Por que comprar na Shopbike é seguro: CNPJ, loja física desde 1974 e as melhores marcas."),
  texto("politica-de-entrega", "Política de entrega", "Como funcionam as entregas da Shopbike."),
  texto("politica-de-privacidade", "Política de privacidade", "Como a Shopbike cuida dos seus dados pessoais."),
  {
    nome: "Promoções",
    slug: "/promocoes",
    descricao: "Bikes, peças, acessórios e vestuário em promoção na Shopbike.",
    blocos: () => [
      vitrine("PROMOÇÕES", { fonte: "promocao" }),
      vitrine("SEMINOVAS", {
        fonte: "seminovas",
        linkTexto: "VER SEMINOVAS",
        link: "/c/seminovas",
      }),
    ],
  },
  texto("regulamento-frete-gratis", "Regulamento frete grátis", "Regras do frete grátis da Shopbike por região."),
  texto("regulamento-lista-de-presentes", "Lista de presentes", "Monte sua lista de presentes com a Shopbike."),
  texto("termos-e-condicoes", "Termos e condições", "Termos de uso da loja virtual Shopbike."),
  texto("troca-devolucao-garantia", "Troca, devolução e garantia", "Como funcionam devolução, cancelamento e garantia na Shopbike."),
];

/** Links do rodapé de hoje que viram página (ou área do cliente). */
const LINKS_RODAPE: Record<string, string> = {
  "quem somos": "/quem-somos",
  "política de privacidade": "/politica-de-privacidade",
  "política de entrega": "/politica-de-entrega",
  "shopbike é confiável?": "/shopbike-e-confiavel",
  "uso e manutenção de sua bicicleta": "/condicoes-para-o-bom-uso-e-manutencao-de-sua-bicicleta",
  "meus pedidos": "/conta",
  "minha conta": "/conta",
  "rastrear pedido": "/conta",
  "fale conosco": "/fale-conosco",
  "troca, devolução, garantia": "/troca-devolucao-garantia",
  "como comprar": "/como-comprar",
  "central de ajuda": "/fale-conosco",
  "termos e condições": "/termos-e-condicoes",
  "formas de pagamento": "/forma-pagamento",
};

const pagina = (d: Definicao): Pagina => ({
  nome: d.nome,
  slug: d.slug,
  status: "publicada",
  publicarEm: "",
  tirarEm: "",
  substituiInicial: false,
  seoTitulo: `${d.nome} | Shopbike`,
  seoDescricao: d.descricao,
  blocos: d.blocos(),
});

/** Quantas páginas institucionais ainda não existem no site (pelo endereço). */
export function institucionaisFaltando(site: Site): Definicao[] {
  const usados = new Set(Object.values(site.paginas).map((p) => p.slug));
  return PAGINAS_INSTITUCIONAIS.filter((d) => !usados.has(d.slug));
}

/**
 * Inclui no site as páginas institucionais que faltam (endereço livre) e liga os links do rodapé
 * que ainda são só texto. Não mexe em página que já existe. Devolve um site novo.
 */
export function incluirInstitucionais(site: Site): {
  site: Site;
  incluidas: string[];
  linksLigados: number;
} {
  const novo: Site = JSON.parse(JSON.stringify(site));
  const incluidas: string[] = [];
  for (const d of institucionaisFaltando(novo)) {
    let chave = d.slug.slice(1);
    for (let n = 2; novo.paginas[chave]; n++) chave = `${d.slug.slice(1)}-${n}`;
    novo.paginas[chave] = pagina(d);
    incluidas.push(d.slug);
  }
  let linksLigados = 0;
  novo.rodape.colunas = novo.rodape.colunas.map((c) => ({
    ...c,
    links: c.links
      .split("\n")
      .map((linha) => {
        const l = lerLinkRodape(linha);
        const destino = !l.link && LINKS_RODAPE[l.texto.toLowerCase()];
        if (!destino) return linha;
        linksLigados++;
        return `${l.texto} | ${destino}`;
      })
      .join("\n"),
  }));
  return { site: novo, incluidas, linksLigados };
}

export type SituacaoInstitucional = "no_ar" | "fora_do_ar" | "so_rascunho" | "faltando";

/**
 * Situação de cada página institucional (tela Conteúdo):
 * no_ar = a loja mostra agora; fora_do_ar = publicada como rascunho, agendada para depois ou vencida;
 * so_rascunho = existe só no rascunho do editor (falta publicar); faltando = não existe.
 * `chave` é a chave da página no rascunho (para abrir o editor nela).
 */
export function situacaoInstitucionais(rascunho: Site, publicado: Site, agora = new Date()): { nome: string; slug: string; situacao: SituacaoInstitucional; chave: string | null }[] {
  const porSlug = (s: Site, slug: string) => Object.entries(s.paginas).find(([, p]) => p.slug === slug);
  return PAGINAS_INSTITUCIONAIS.map((d) => {
    const noRascunho = porSlug(rascunho, d.slug);
    const pub = porSlug(publicado, d.slug)?.[1];
    const situacao: SituacaoInstitucional = pub ? (paginaNoAr(pub, agora) ? "no_ar" : "fora_do_ar") : noRascunho ? "so_rascunho" : "faltando";
    return { nome: pub?.nome ?? noRascunho?.[1].nome ?? d.nome, slug: d.slug, situacao, chave: noRascunho?.[0] ?? null };
  });
}
