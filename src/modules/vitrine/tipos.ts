/*
 * Editor visual da loja: tipos do site montado por blocos.
 * O site tem cabeçalho e rodapé globais (iguais em todas as páginas),
 * estilos globais e páginas, cada uma com uma lista de blocos.
 */

export type Dispositivo = "d" | "t" | "m";

export type TipoBloco =
  | "avisos"
  | "banner"
  | "beneficios"
  | "categorias"
  | "produtos"
  | "marcasDestaque"
  | "outrasCategorias"
  | "institucional"
  | "marcas"
  | "cadastro"
  | "bannersDuplos"
  | "contador"
  | "texto"
  | "video"
  | "perguntas"
  | "espaco";

export type FonteProdutos = "promocao" | "mais-vendidos" | "lancamentos" | "mtb" | "speed" | "eletrica" | "infantil" | "seminovas" | "pecas" | "acessorios" | "vestuario";
export type IconeBeneficio = "truck" | "card" | "pix" | "chat" | "clock" | "wrench" | "shield" | "star";
export type IlustracaoCategoria = "mtb" | "speed" | "eletrica" | "urbana" | "infantil" | "capacete" | "vestuario" | "pecas" | "acessorio" | "pneu";

export type Slide = { imagem: string; imagemCelular: string; tema: "claro" | "escuro" | "neutro"; linha1: string; destaque: string; linha3: string; numero: string; faixa: string; botao: string; link: string };

export type PropsPorTipo = {
  avisos: { texto: string };
  banner: { slides: Slide[]; setas: boolean };
  beneficios: { itens: { icone: IconeBeneficio; titulo: string; texto: string }[] };
  categorias: { titulo: string; itens: { nome: string; imagem: string; ilustracao: IlustracaoCategoria; link: string }[] };
  produtos: { titulo: string; linkTexto: string; link: string; fonte: FonteProdutos; quantidade: number; colunas: number; mostrarFrete: boolean; selo: string };
  marcasDestaque: { itens: { nome: string; imagem: string; selo: string; cor: string; texto: string; linkTexto: string; link: string }[] };
  outrasCategorias: { titulo: string; texto: string; linkTexto: string; link: string; itens: { titulo: string; texto: string; imagem: string; ilustracao: IlustracaoCategoria; link: string }[] };
  institucional: { sobretitulo: string; titulo: string; tituloDestaque: string; texto: string; botao: string; link: string };
  marcas: { titulo: string; lista: string };
  cadastro: { titulo: string; texto: string; campo1: string; campo2: string; botao: string };
  bannersDuplos: { itens: { titulo: string; imagem: string; botao: string; fundo: string; link: string }[] };
  contador: { titulo: string; texto: string; termina: string };
  texto: { titulo: string; corpo: string };
  video: { url: string; legenda: string };
  perguntas: { titulo: string; itens: { pergunta: string; resposta: string }[] };
  espaco: { altura: number };
};

export type EstiloBloco = { fundo: string; cor?: string; espacoAcima: number; espacoAbaixo: number; centralizar?: boolean };

export type Bloco<T extends TipoBloco = TipoBloco> = {
  id: string;
  tipo: T;
  props: PropsPorTipo[T];
  estilo: EstiloBloco;
  visivel: Record<Dispositivo, boolean>;
  agenda: { ativa: boolean; de: string; ate: string };
  ancora?: string;
};

export type QualquerBloco = { [K in TipoBloco]: Bloco<K> }[TipoBloco];

export type Cabecalho = {
  busca: string;
  atalhos: { linha1: string; linha2: string; icone: "atendimento" | "conta" | "favoritos"; link: string }[];
  menu: { texto: string; link: string; submenu: boolean }[];
};

export type Rodape = {
  colunas: { titulo: string; links: string }[];
  whatsapp: string;
  telefone: string;
  email: string;
  horarios: string;
  selos: string;
  dadosEmpresa: string;
};

export type EstilosGlobais = {
  corMenu: string;
  corDestaque: string;
  corParcela: string;
  fundo: string;
  fonteTexto: "Montserrat" | "Inter" | "Urbanist";
  fonteTitulo: "Oswald" | "Montserrat";
  largura: 1115 | 1200 | 1320;
  /** Máximo de parcelas exibido nos cards. Acima de 12x só depois de a Rede liberar. */
  parcelasMax: number;
  whatsappFlutuante: boolean;
};

export type StatusPagina = "rascunho" | "publicada" | "agendada";

export type Pagina = {
  nome: string;
  slug: string; // "/" para a página inicial
  status: StatusPagina;
  publicarEm: string; // datetime-local, para status "agendada"
  tirarEm: string;
  substituiInicial: boolean; // hotsite que vira a página inicial no período
  seoTitulo: string;
  seoDescricao: string;
  blocos: QualquerBloco[];
};

export type Site = {
  versao: 1;
  cabecalho: Cabecalho;
  rodape: Rodape;
  estilos: EstilosGlobais;
  paginas: Record<string, Pagina>; // chave "inicial" é a home
};
