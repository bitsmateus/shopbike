/*
 * Nome do produto em caixa normal: a Bruning manda tudo em maiúsculas ("PNEU 29X2.2 KENDA REGIO
 * K1256 PRETO"). Regra pura, com teste. Só sugere para nome inteiro em maiúsculas: nome que alguém
 * já escreveu (com minúsculas) nunca é tocado.
 */

/** Palavras curtas que ficam minúsculas no meio do nome. */
const MINUSCULAS = new Set(["de", "da", "do", "das", "dos", "e", "com", "sem", "para", "em", "na", "no", "nas", "nos", "a", "o", "as", "os", "ou", "por"]);

/** Siglas e códigos que ficam em maiúsculas (além das palavras sem vogal, como KMC ou TSW). */
const SIGLAS = new Set([
  "MTB",
  "BMX",
  "XC",
  "DH",
  "AM",
  "EB",
  "LED",
  "USB",
  "GPS",
  "EVA",
  "PVC",
  "TPU",
  "ABS",
  "FSA",
  "SRAM",
  "XT",
  "XTR",
  "SLX",
  "DT",
  "NX",
  "SX",
  "GX",
  "AXS",
  "UST",
  "TLR",
  "SPD",
  "SPD-SL",
  "ISO",
  "BB",
  "PF",
  "OEM",
  "UV",
  "GG",
  "PP",
  "XG",
  "XGG",
  "EG",
  "EGG",
  "XS",
  "XL",
  "XXL",
  "II",
  "III",
  "IV",
  "VI",
  "MD",
  "UN",
]);

/** Tamanhos de uma letra (P, M, G) ficam maiúsculos quando estão sozinhos. */
const TAMANHOS = new Set(["P", "M", "G", "S", "L"]);

/** Acentos que a Bruning costuma deixar de fora, nas palavras mais comuns do catálogo. */
const ACENTOS: Record<string, string> = {
  aluminio: "alumínio",
  direcao: "direção",
  retencao: "retenção",
  conica: "cônica",
  conico: "cônico",
  termica: "térmica",
  termico: "térmico",
  guidao: "guidão",
  camara: "câmara",
  cambio: "câmbio",
  mao: "mão",
  maos: "mãos",
  aco: "aço",
  protecao: "proteção",
  suspensao: "suspensão",
  transmissao: "transmissão",
  eletrica: "elétrica",
  eletrico: "elétrico",
  unico: "único",
  unica: "única",
  agua: "água",
  oculos: "óculos",
  bone: "boné",
  lubrificacao: "lubrificação",
  rapido: "rápido",
  rapida: "rápida",
  plastico: "plástico",
  ceramica: "cerâmica",
  ceramico: "cerâmico",
  organica: "orgânica",
  organico: "orgânico",
  metalica: "metálica",
  metalico: "metálico",
  magnetico: "magnético",
  pneumatico: "pneumático",
  hidraulico: "hidráulico",
  hidraulica: "hidráulica",
  mecanico: "mecânico",
  mecanica: "mecânica",
  automatico: "automático",
  basico: "básico",
  basica: "básica",
  classico: "clássico",
  classica: "clássica",
  retro: "retrô",
  cacamba: "caçamba",
  pressao: "pressão",
  extensao: "extensão",
  adesao: "adesão",
  revisao: "revisão",
  reservatorio: "reservatório",
  hidratacao: "hidratação",
  assimetrica: "assimétrica",
  assimetrico: "assimétrico",
  eletronico: "eletrônico",
  eletronica: "eletrônica",
  titanio: "titânio",
  tecnico: "técnico",
  tecnica: "técnica",
  ate: "até",
  tras: "trás",
  atras: "atrás",
  oleo: "óleo",
  camera: "câmera",
  ergonomico: "ergonômico",
  ergonomica: "ergonômica",
  anatomico: "anatômico",
  anatomica: "anatômica",
  nautico: "náutico",
  tatico: "tático",
  acessorio: "acessório",
  acessorios: "acessórios",
  pecas: "peças",
  peca: "peça",
};

const temMinuscula = (s: string) => s !== s.toLocaleUpperCase("pt-BR");
const temLetra = (s: string) => /\p{L}/u.test(s);

/** O nome está todo em maiúsculas (e tem letras)? */
export function estaEmMaiusculas(nome: string): boolean {
  return temLetra(nome) && !temMinuscula(nome);
}

const capitalizar = (s: string) => s.charAt(0).toLocaleUpperCase("pt-BR") + s.slice(1);

/** Uma parte de palavra (entre espaços, "/" ou "-"), já sem pontuação nas pontas. */
function parte(p: string, primeira: boolean, sozinha: boolean): string {
  if (!p) return p;
  const baixo = p.toLocaleLowerCase("pt-BR");
  // com número: código ou medida. Mantém, só deixa a unidade minúscula ("12MM" → "12mm", "29X2.2" → "29x2.2")
  if (/\d/.test(p)) {
    return p
      .replace(/(\d)X(?=\d)/g, "$1x")
      .replace(/(\d)(MM|CM|ML|KG|GR|G)(?=$|X|\b)/g, (_, d: string, u: string) => d + u.toLowerCase())
      .replace(/(\d)M$/, "$1m")
      .replace(/(mm|cm)X(?=\d)/g, "$1x");
  }
  if (SIGLAS.has(p)) return p;
  if (sozinha && TAMANHOS.has(p)) return p;
  // sem vogal: sigla (KMC, TSW, GBK, BCD)
  if (p.length >= 2 && !/[AEIOUYÁÉÍÓÚÂÊÔÃÕÀ]/.test(p)) return p;
  const acentuada = ACENTOS[baixo] ?? baixo;
  if (!primeira && MINUSCULAS.has(acentuada)) return acentuada;
  return capitalizar(acentuada);
}

/**
 * Sugestão de nome em caixa normal, ou null se o nome não está todo em maiúsculas (ou não muda).
 * "PNEU 29X2.2 KENDA REGIO K1256 PRETO" → "Pneu 29x2.2 Kenda Regio K1256 Preto".
 */
export function nomeEmCaixaNormal(nome: string): string | null {
  const limpo = nome.replace(/\s+/g, " ").trim();
  if (!estaEmMaiusculas(limpo)) return null;
  let primeira = true;
  const palavras = limpo.split(" ").map((palavra) => {
    // "C/ARRUELA", "P/BL-T400", "C/": abreviação de com/para fica minúscula
    const m = /^([CP])\/(.*)$/.exec(palavra);
    if (m) {
      const resto = m[2] ? palavraInteira(m[2], false) : "";
      primeira = false;
      return `${m[1].toLowerCase()}/${resto}`;
    }
    const r = palavraInteira(palavra, primeira);
    if (temLetra(palavra) || /\d/.test(palavra)) primeira = false;
    return r;
  });
  const saida = palavras
    .join(" ")
    // unidade e "X" soltos entre números: "31,8 MM X 700 MM" → "31,8 mm x 700 mm"
    .replace(/(\d) (MM|CM|ML|KG)(?=\s|\)|$)/g, (_, d: string, u: string) => `${d} ${u.toLowerCase()}`)
    .replace(/(\d(?: ?(?:mm|cm))?) X (?=\d)/g, "$1 x ");
  return saida === limpo ? null : saida;
}

/** Palavra entre espaços: separa pontuação das pontas e as partes por "/" e "-". */
function palavraInteira(palavra: string, primeira: boolean): string {
  const m = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u.exec(palavra)!;
  const [, antes, miolo, depois] = m;
  if (!miolo) return palavra;
  // código com hífen e número (CN-HG53-9, SL-M3100, RM-29, T-17): fica como está
  if (/-/.test(miolo) && /\d/.test(miolo)) return antes + miolo.replace(/(\d)X(?=\d)/g, "$1x") + depois;
  if (SIGLAS.has(miolo)) return antes + miolo + depois;
  const pedacos = miolo.split(/([/-])/);
  const sozinha = pedacos.length === 1;
  const novo = pedacos.map((p, i) => (p === "/" || p === "-" ? p : parte(p, primeira && i === 0, sozinha))).join("");
  return antes + novo + depois;
}

/**
 * Acerto leve para nome já escrito em caixa mista (o da loja antiga): palavra toda minúscula ganha
 * inicial maiúscula, palavra curta no meio ("Com", "Para", "E") fica minúscula e as palavras sem
 * acento mais comuns ganham acento ("Suspensao" → "Suspensão"). Palavra com maiúscula no meio, sigla
 * ou número (GTS, X-Time, CL566R, 9v) fica como está.
 */
export function ajustarNome(nome: string): string {
  let primeira = true;
  return nome
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map((palavra) => {
      const m = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u.exec(palavra)!;
      const [, antes, miolo, depois] = m;
      if (!miolo) return palavra;
      const era = primeira;
      primeira = false;
      if (/\d/.test(miolo) || !/^\p{L}+$/u.test(miolo)) return palavra;
      const baixo = miolo.toLocaleLowerCase("pt-BR");
      const toda = miolo === baixo;
      const capitalizada = miolo === capitalizar(baixo);
      if (!toda && !capitalizada) return palavra; // sigla ou caixa mista: fica
      const acentuada = ACENTOS[baixo] ?? baixo;
      if (!era && MINUSCULAS.has(acentuada)) return antes + acentuada + depois;
      return antes + capitalizar(acentuada) + depois;
    })
    .join(" ");
}
