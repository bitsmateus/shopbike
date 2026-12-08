/*
 * Conteúdo inicial do editor: a página inicial da shopbike.com.br de hoje
 * (Climba, 30/11/2026) recriada bloco a bloco, com as mesmas fontes, cores e textos.
 * Fotos e banners entram pelo editor (upload); sem imagem, a loja mostra uma arte de exemplo.
 */
import type { Bloco, EstiloBloco, Pagina, PropsPorTipo, Site, TipoBloco } from "./tipos";

export const PROPS_PADRAO: { [K in TipoBloco]: PropsPorTipo[K] } = {
  avisos: { texto: "Frete grátis para todo o Brasil · Consulte o regulamento" },
  banner: {
    setas: true,
    slides: [
      { imagem: "", imagemCelular: "", tema: "claro", linha1: "FEIRÃO DE", destaque: "SEMINOVAS", linha3: "BIKES COM ATÉ", numero: "50%", faixa: "DE DESCONTO", botao: "CONFIRA OS MODELOS", link: "/c/seminovas" },
      { imagem: "", imagemCelular: "", tema: "escuro", linha1: "BLACK", destaque: "FRIDAY", linha3: "MOUNTAIN BIKES COM ATÉ", numero: "20%", faixa: "OFF NO PIX", botao: "VER OFERTAS", link: "/c/mtb" },
    ],
  },
  beneficios: {
    itens: [
      { icone: "truck", titulo: "Frete Grátis", texto: "Consulte Regulamento" },
      { icone: "card", titulo: "10% Desconto à vista", texto: "Consulte o Regulamento" },
      { icone: "card", titulo: "Em até 12x", texto: "no Cartão de Crédito" },
      { icone: "chat", titulo: "Atendimento", texto: "Segunda à Sexta das 9h às 18:30h" },
    ],
  },
  categorias: {
    titulo: "Compre por Categoria",
    itens: [
      { nome: "Mountain Bike", imagem: "", ilustracao: "mtb", link: "/c/mtb" },
      { nome: "Speed", imagem: "", ilustracao: "speed", link: "/c/speed" },
      { nome: "Elétricas", imagem: "", ilustracao: "eletrica", link: "/c/eletrica" },
      { nome: "Scooter", imagem: "", ilustracao: "urbana", link: "/c/urbana" },
      { nome: "Infantil", imagem: "", ilustracao: "infantil", link: "/c/infantil" },
      { nome: "Vestuário", imagem: "", ilustracao: "vestuario", link: "/c/vestuario" },
      { nome: "Acessórios", imagem: "", ilustracao: "capacete", link: "/c/acessorios" },
    ],
  },
  produtos: { titulo: "PRODUTOS EM DESTAQUE", linkTexto: "VER TODOS", link: "/c/mtb?promo=1", fonte: "promocao", quantidade: 4, colunas: 4, mostrarFrete: true, selo: "" },
  marcasDestaque: {
    itens: [
      { nome: "OGGI", imagem: "", selo: "OGGI", cor: "#008000", texto: "Inovação e tecnologia nacional para quem busca performance em qualquer terreno.", linkTexto: "VER PRODUTOS", link: "/busca?q=Oggi" },
      { nome: "SENSE", imagem: "", selo: "SENSE", cor: "#12A9E0", texto: "Design, qualidade e versatilidade para todos os estilos de pedal.", linkTexto: "VER PRODUTOS", link: "/busca?q=Sense" },
    ],
  },
  outrasCategorias: {
    titulo: "Outras categorias",
    texto: "Tudo para melhorar sua performance e conforto nas pedaladas.",
    linkTexto: "Ver todas",
    link: "/c/acessorios",
    itens: [
      { titulo: "Capacetes", texto: "Proteção e performance", imagem: "", ilustracao: "capacete", link: "/c/acessorios" },
      { titulo: "Sapatilhas", texto: "Mais eficiência no pedal", imagem: "", ilustracao: "vestuario", link: "/c/vestuario" },
      { titulo: "Luvas", texto: "Conforto e aderência", imagem: "", ilustracao: "acessorio", link: "/c/acessorios" },
    ],
  },
  institucional: { sobretitulo: "DESDE 1974", titulo: "52 ANOS", tituloDestaque: "MOVENDO CICLISTAS", texto: "Bikes, acessórios e as melhores marcas do mercado.", botao: "CONHEÇA A GENTE", link: "/quem-somos" },
  marcas: { titulo: "AS MELHORES MARCAS", lista: "ABSOLUTE, OGGI, FURBO, SENSE, HUPI, SPECIALIZED, ROCKSHOX, HIGH ONE, ICTUS, SHIMANO, NOMAD, SRAM, ELLEVEN, DUOS, FREE FORCE" },
  cadastro: { titulo: "Bem vindo a nossa loja virtual!", texto: "Para quaisquer dúvidas, chame nossa equipe de atendimento online.", campo1: "Seu nome", campo2: "Seu e-mail", botao: "CADASTRAR" },
  bannersDuplos: {
    itens: [
      { titulo: "Oficina ShopBike", imagem: "", botao: "AGENDAR REVISÃO", fundo: "#111111", link: "/oficina" },
      { titulo: "Seminovas com laudo", imagem: "", botao: "VER SEMINOVAS", fundo: "#BC1420", link: "/c/seminovas" },
    ],
  },
  contador: { titulo: "A Black Friday acaba em", texto: "Preços válidos até 23h59 de domingo.", termina: "2026-12-06T23:59" },
  texto: { titulo: "Título da seção", corpo: "Escreva aqui. Clique no texto da página para editar direto nela." },
  video: { url: "", legenda: "Conheça a loja · 2 min" },
  perguntas: {
    titulo: "Perguntas frequentes",
    itens: [
      { pergunta: "A bike vem montada?", resposta: "Sim. A oficina monta e regula antes de despachar." },
      { pergunta: "Aceitam bike usada na troca?", resposta: "Sim. Mande fotos pelo WhatsApp para avaliação." },
    ],
  },
  espaco: { altura: 48 },
};

export const ESTILO_PADRAO: { [K in TipoBloco]: EstiloBloco } = {
  avisos: { fundo: "#000000", cor: "#FFFFFF", espacoAcima: 0, espacoAbaixo: 0 },
  banner: { fundo: "transparent", espacoAcima: 0, espacoAbaixo: 0 },
  beneficios: { fundo: "transparent", espacoAcima: 0, espacoAbaixo: 0 },
  categorias: { fundo: "transparent", espacoAcima: 26, espacoAbaixo: 40 },
  produtos: { fundo: "transparent", espacoAcima: 30, espacoAbaixo: 56 },
  marcasDestaque: { fundo: "transparent", espacoAcima: 10, espacoAbaixo: 50 },
  outrasCategorias: { fundo: "transparent", espacoAcima: 50, espacoAbaixo: 60 },
  institucional: { fundo: "transparent", espacoAcima: 60, espacoAbaixo: 56 },
  marcas: { fundo: "transparent", espacoAcima: 0, espacoAbaixo: 70 },
  cadastro: { fundo: "transparent", espacoAcima: 0, espacoAbaixo: 0 },
  bannersDuplos: { fundo: "transparent", espacoAcima: 20, espacoAbaixo: 40 },
  contador: { fundo: "#000000", cor: "#FFFFFF", espacoAcima: 36, espacoAbaixo: 36 },
  texto: { fundo: "transparent", espacoAcima: 40, espacoAbaixo: 40 },
  video: { fundo: "transparent", espacoAcima: 40, espacoAbaixo: 40 },
  perguntas: { fundo: "transparent", espacoAcima: 40, espacoAbaixo: 40 },
  espaco: { fundo: "transparent", espacoAcima: 0, espacoAbaixo: 0 },
};

export function novoId() {
  return "b" + Math.random().toString(36).slice(2, 9);
}

const copia = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export function novoBloco<T extends TipoBloco>(tipo: T, props?: Partial<PropsPorTipo[T]>, estilo?: Partial<EstiloBloco>): Bloco<T> {
  return {
    id: novoId(),
    tipo,
    props: { ...copia(PROPS_PADRAO[tipo]), ...(props ?? {}) },
    estilo: { ...ESTILO_PADRAO[tipo], ...(estilo ?? {}) },
    visivel: { d: true, t: true, m: true },
    agenda: { ativa: false, de: "", ate: "" },
  };
}

const pagina = (p: Omit<Pagina, "publicarEm" | "tirarEm" | "substituiInicial"> & Partial<Pagina>): Pagina => ({ publicarEm: "", tirarEm: "", substituiInicial: false, ...p });

export function sitePadrao(): Site {
  return {
    versao: 1,
    cabecalho: {
      busca: "Digite aqui sua busca...",
      atalhos: [
        { linha1: "Central de", linha2: "Atendimento", icone: "atendimento", link: "#" },
        { linha1: "Bem-vindo(a)", linha2: "Entrar ou Cadastrar", icone: "conta", link: "/conta" },
        { linha1: "Lista de", linha2: "Favoritos", icone: "favoritos", link: "/conta/favoritos" },
      ],
      menu: [
        { texto: "PROMOÇÕES", link: "/c/mtb?promo=1", submenu: true },
        { texto: "BICICLETAS", link: "/c/mtb", submenu: true },
        { texto: "Scooter ( Autopropelido )", link: "/c/urbana", submenu: true },
        { texto: "SEMINOVAS", link: "/c/seminovas", submenu: true },
        { texto: "ACESSÓRIOS", link: "/c/acessorios", submenu: true },
        { texto: "VESTUÁRIO", link: "/c/vestuario", submenu: true },
        { texto: "PEÇAS", link: "/c/pecas", submenu: true },
        { texto: "QUEM SOMOS", link: "/quem-somos", submenu: false },
      ],
    },
    rodape: {
      colunas: [
        { titulo: "Institucional", links: "Quem Somos\nPolítica de Privacidade\nPolítica de Entrega\nShopbike é confiável?\nUso e Manutenção de Sua Bicicleta" },
        { titulo: "Compras", links: "Meus Pedidos\nMinha Conta\nRastrear Pedido" },
        { titulo: "Ajuda", links: "Fale Conosco\nTroca, Devolução, Garantia\nComo comprar\nCentral de Ajuda" },
      ],
      whatsapp: "4836322030",
      telefone: "(48) 3632-2030",
      email: "atendimento@shopbike.com.br",
      horarios: "Segunda à sexta\n09:00 - 12:00 e 13:30 - 18:30\nSábado\n08:00 - 12:00",
      selos: "Loja 100% segura, Google Safe Browsing, Empresa associada ABCOMM, Ebit",
      dadosEmpresa:
        "JLF Comercio de Bicicletas Ltda, Avenida Presidente Getúlio Vargas - 1965 - Loja Shopbike - Centro - 88704-577 - Tubarão - SC\nCNPJ: 13.140.533/0001-10 | © Todos os direitos reservados - Shopbike - 2026",
    },
    estilos: {
      corMenu: "#BC1420",
      corDestaque: "#E11B22",
      corParcela: "#FF2154",
      fundo: "#F8F8F8",
      fonteTexto: "Montserrat",
      fonteTitulo: "Oswald",
      largura: 1115,
      parcelasMax: 12,
      whatsappFlutuante: true,
    },
    paginas: {
      inicial: pagina({
        nome: "Página inicial",
        slug: "/",
        status: "publicada",
        seoTitulo: "Shopbike - Specialized, Oggi, Shimano, Sram e muito mais!",
        seoDescricao: "Bikes, peças, acessórios e vestuário das melhores marcas. Loja física em Tubarão/SC desde 1974.",
        blocos: [
          novoBloco("banner"),
          novoBloco("beneficios"),
          novoBloco("categorias"),
          novoBloco("produtos", { quantidade: 3 }),
          novoBloco("marcasDestaque"),
          novoBloco("produtos", { titulo: "MOUNTAIN BIKES", fonte: "mtb", link: "/c/mtb", mostrarFrete: false, selo: "SEGURO GRATIS|14 MESES" }),
          novoBloco("outrasCategorias"),
          novoBloco("produtos", { titulo: "VESTUÁRIO E ACESSÓRIOS", fonte: "acessorios", link: "/c/acessorios" }),
          novoBloco("institucional"),
          novoBloco("marcas"),
          novoBloco("cadastro"),
        ],
      }),
      "black-friday": pagina({
        nome: "Hotsite · Black Friday",
        slug: "/black-friday",
        status: "rascunho",
        publicarEm: "2026-12-01T00:00",
        tirarEm: "2026-12-06T23:59",
        substituiInicial: true,
        seoTitulo: "Black Friday | Shopbike",
        seoDescricao: "Ofertas de Black Friday em bikes, peças e acessórios.",
        blocos: [
          novoBloco("contador"),
          novoBloco("banner", { slides: [copia(PROPS_PADRAO.banner.slides[1])] }),
          novoBloco("beneficios"),
          novoBloco("produtos", { titulo: "OFERTAS QUE ACABAM HOJE" }),
          novoBloco("bannersDuplos"),
          novoBloco("perguntas"),
          novoBloco("cadastro"),
        ],
      }),
      "quem-somos": pagina({
        nome: "Quem somos",
        slug: "/quem-somos",
        status: "publicada",
        seoTitulo: "Quem somos | Shopbike",
        seoDescricao: "Conheça a Shopbike, de Tubarão/SC.",
        blocos: [
          novoBloco("institucional", { botao: "FALE COM A GENTE", link: "#" }),
          novoBloco("texto", { titulo: "Nossa história", corpo: "Escreva aqui a história da loja.\nClique no texto para editar direto na página." }, { centralizar: true }),
          novoBloco("marcas"),
        ],
      }),
    },
  };
}
