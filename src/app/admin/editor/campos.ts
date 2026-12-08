/* Campos do painel direito do editor, por tipo de bloco (gera o formulário automaticamente). */
import { FONTES, type TipoBloco } from "@/modules/vitrine";

export type Campo =
  | { k: string; l: string; t: "text" | "area" | "datetime" | "color" | "link" }
  | { k: string; l: string; t: "img"; dica?: string }
  | { k: string; l: string; t: "select"; o: Record<string, string> }
  | { k: string; l: string; t: "range"; min: number; max: number; step: number; u: string }
  | { k: string; l: string; t: "toggle" }
  | { k: string; l: string; t: "list"; it: Campo[]; novo: Record<string, unknown> };

const DICA_IMG = "JPG, PNG, WebP ou AVIF até 10 MB; a loja entrega em WebP/AVIF no tamanho de cada tela. Sem imagem, mostra a arte de exemplo.";
const ILUSTRACOES = { mtb: "Mountain bike", speed: "Speed", eletrica: "Elétrica", urbana: "Urbana/scooter", infantil: "Infantil", capacete: "Capacete", vestuario: "Vestuário", pecas: "Peças", acessorio: "Acessório", pneu: "Pneu" };

export const CAMPOS: Record<TipoBloco, Campo[]> = {
  avisos: [{ k: "texto", l: "Texto", t: "text" }],
  banner: [
    {
      k: "slides",
      l: "Slides",
      t: "list",
      it: [
        { k: "imagem", l: "Imagem do banner (1440 × 232 px)", t: "img", dica: DICA_IMG },
        { k: "imagemCelular", l: "Imagem no celular (780 × 500 px)", t: "img", dica: "Opcional. Sem ela, o celular usa a mesma do computador." },
        { k: "link", l: "Link ao clicar", t: "link" },
        { k: "tema", l: "Arte de exemplo", t: "select", o: { claro: "Clara (feirão)", escuro: "Escura (Black Friday)", neutro: "Neutra" } },
        { k: "linha1", l: "Linha 1", t: "text" },
        { k: "destaque", l: "Destaque", t: "text" },
        { k: "linha3", l: "Linha 3", t: "text" },
        { k: "numero", l: "Número", t: "text" },
        { k: "faixa", l: "Faixa", t: "text" },
        { k: "botao", l: "Botão", t: "text" },
      ],
      novo: { imagem: "", imagemCelular: "", tema: "neutro", linha1: "NOVA", destaque: "CAMPANHA", linha3: "TEXTO DE APOIO", numero: "10%", faixa: "OFF", botao: "COMPRAR", link: "/" },
    },
    { k: "setas", l: "Mostrar setas", t: "toggle" },
  ],
  beneficios: [
    {
      k: "itens",
      l: "Itens",
      t: "list",
      it: [
        { k: "titulo", l: "Título", t: "text" },
        { k: "texto", l: "Texto", t: "text" },
        { k: "icone", l: "Ícone", t: "select", o: { truck: "Caminhão", card: "Cartão", pix: "Pix", chat: "Conversa", clock: "Relógio", wrench: "Chave", shield: "Escudo", star: "Estrela" } },
      ],
      novo: { icone: "star", titulo: "Novo benefício", texto: "detalhe" },
    },
  ],
  categorias: [
    { k: "titulo", l: "Título", t: "text" },
    {
      k: "itens",
      l: "Categorias",
      t: "list",
      it: [
        { k: "nome", l: "Nome", t: "text" },
        { k: "imagem", l: "Foto (270 × 384 px)", t: "img", dica: DICA_IMG },
        { k: "link", l: "Link", t: "link" },
        { k: "ilustracao", l: "Ilustração de exemplo", t: "select", o: ILUSTRACOES },
      ],
      novo: { nome: "Nova", imagem: "", ilustracao: "mtb", link: "/" },
    },
  ],
  produtos: [
    { k: "titulo", l: "Título", t: "text" },
    { k: "linkTexto", l: "Texto do link", t: "text" },
    { k: "link", l: "Link", t: "link" },
    { k: "fonte", l: "Produtos", t: "select", o: FONTES },
    { k: "quantidade", l: "Quantidade", t: "range", min: 2, max: 8, step: 1, u: "" },
    { k: "colunas", l: "Colunas no computador", t: "range", min: 2, max: 5, step: 1, u: "" },
    { k: "mostrarFrete", l: "Mostrar \"Frete Grátis\" nas bikes", t: "toggle" },
    { k: "selo", l: "Selo nas bikes (linha 1|linha 2)", t: "text" },
  ],
  marcasDestaque: [
    {
      k: "itens",
      l: "Marcas",
      t: "list",
      it: [
        { k: "nome", l: "Nome", t: "text" },
        { k: "imagem", l: "Foto (1062 × 660 px)", t: "img", dica: DICA_IMG },
        { k: "selo", l: "Selo", t: "text" },
        { k: "cor", l: "Cor da marca", t: "color" },
        { k: "texto", l: "Texto", t: "area" },
        { k: "linkTexto", l: "Texto do link", t: "text" },
        { k: "link", l: "Link", t: "link" },
      ],
      novo: { nome: "MARCA", imagem: "", selo: "MARCA", cor: "#E11B22", texto: "Descrição da marca.", linkTexto: "VER PRODUTOS", link: "/" },
    },
  ],
  outrasCategorias: [
    { k: "titulo", l: "Título", t: "text" },
    { k: "texto", l: "Texto", t: "area" },
    { k: "linkTexto", l: "Texto do link", t: "text" },
    { k: "link", l: "Link", t: "link" },
    {
      k: "itens",
      l: "Cards",
      t: "list",
      it: [
        { k: "titulo", l: "Título", t: "text" },
        { k: "texto", l: "Texto", t: "text" },
        { k: "imagem", l: "Foto (446 × 340 px)", t: "img", dica: DICA_IMG },
        { k: "link", l: "Link", t: "link" },
        { k: "ilustracao", l: "Ilustração de exemplo", t: "select", o: ILUSTRACOES },
      ],
      novo: { titulo: "Nova", texto: "Texto", imagem: "", ilustracao: "capacete", link: "/" },
    },
  ],
  institucional: [
    { k: "sobretitulo", l: "Sobretítulo", t: "text" },
    { k: "titulo", l: "Título (preto)", t: "text" },
    { k: "tituloDestaque", l: "Título (vermelho)", t: "text" },
    { k: "texto", l: "Texto", t: "text" },
    { k: "botao", l: "Botão", t: "text" },
    { k: "link", l: "Link do botão", t: "link" },
  ],
  marcas: [
    { k: "titulo", l: "Título", t: "text" },
    { k: "lista", l: "Marcas (separadas por vírgula)", t: "area" },
  ],
  cadastro: [
    { k: "titulo", l: "Título", t: "text" },
    { k: "texto", l: "Texto", t: "text" },
    { k: "campo1", l: "Campo 1", t: "text" },
    { k: "campo2", l: "Campo 2", t: "text" },
    { k: "botao", l: "Botão", t: "text" },
  ],
  bannersDuplos: [
    {
      k: "itens",
      l: "Banners",
      t: "list",
      it: [
        { k: "titulo", l: "Título", t: "text" },
        { k: "imagem", l: "Imagem (1110 × 555 px)", t: "img", dica: DICA_IMG },
        { k: "botao", l: "Botão", t: "text" },
        { k: "link", l: "Link", t: "link" },
        { k: "fundo", l: "Fundo sem imagem", t: "color" },
      ],
      novo: { titulo: "Novo banner", imagem: "", botao: "VER MAIS", fundo: "#333333", link: "/" },
    },
  ],
  contador: [
    { k: "titulo", l: "Título", t: "text" },
    { k: "texto", l: "Texto", t: "text" },
    { k: "termina", l: "Termina em", t: "datetime" },
  ],
  texto: [
    { k: "titulo", l: "Título", t: "text" },
    { k: "corpo", l: "Texto", t: "area" },
  ],
  video: [
    { k: "url", l: "Link do YouTube", t: "text" },
    { k: "legenda", l: "Legenda", t: "text" },
  ],
  perguntas: [
    { k: "titulo", l: "Título", t: "text" },
    { k: "itens", l: "Perguntas", t: "list", it: [{ k: "pergunta", l: "Pergunta", t: "text" }, { k: "resposta", l: "Resposta", t: "area" }], novo: { pergunta: "Nova pergunta", resposta: "Resposta" } },
  ],
  espaco: [{ k: "altura", l: "Altura", t: "range", min: 8, max: 160, step: 8, u: " px" }],
};

export const CAMPOS_CABECALHO: Campo[] = [
  { k: "busca", l: "Texto da busca", t: "text" },
  {
    k: "atalhos",
    l: "Atalhos do topo",
    t: "list",
    it: [
      { k: "linha1", l: "Linha 1", t: "text" },
      { k: "linha2", l: "Linha 2 (negrito)", t: "text" },
      { k: "link", l: "Link", t: "link" },
      { k: "icone", l: "Ícone", t: "select", o: { atendimento: "Atendimento", conta: "Conta", favoritos: "Favoritos" } },
    ],
    novo: { linha1: "Novo", linha2: "Atalho", icone: "conta", link: "/" },
  },
  { k: "menu", l: "Menu vermelho", t: "list", it: [{ k: "texto", l: "Texto", t: "text" }, { k: "link", l: "Link", t: "link" }, { k: "submenu", l: "Mostrar seta de submenu", t: "toggle" }], novo: { texto: "NOVO ITEM", link: "/", submenu: false } },
];

export const CAMPOS_RODAPE: Campo[] = [
  { k: "colunas", l: "Colunas de links", t: "list", it: [{ k: "titulo", l: "Título", t: "text" }, { k: "links", l: "Links (um por linha: Texto | /endereco)", t: "area" }], novo: { titulo: "Nova coluna", links: "Link 1\nLink 2" } },
  { k: "whatsapp", l: "WhatsApp", t: "text" },
  { k: "telefone", l: "Telefone", t: "text" },
  { k: "email", l: "E-mail", t: "text" },
  { k: "horarios", l: "Horários", t: "area" },
  { k: "selos", l: "Selos (separados por vírgula)", t: "text" },
  { k: "dadosEmpresa", l: "Dados da empresa", t: "area" },
];

export const GRUPOS: { titulo: string; tipos: TipoBloco[] }[] = [
  { titulo: "Blocos da loja", tipos: ["banner", "beneficios", "categorias", "produtos", "marcasDestaque", "outrasCategorias", "institucional", "marcas", "cadastro", "bannersDuplos"] },
  { titulo: "Básicos", tipos: ["avisos", "contador", "texto", "video", "perguntas", "espaco"] },
];
