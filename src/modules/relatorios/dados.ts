/*
 * Base de dados dos relatórios (Etapa 0).
 * Sem banco ainda: gera um histórico de vendas, visitas, buscas e trocas desde 01/09/2025
 * até hoje, a partir do catálogo, dos clientes e dos cupons do protótipo, e junta os
 * pedidos fictícios da tela de Pedidos. É determinístico: o mesmo dia gera sempre os
 * mesmos números, então os relatórios batem entre si e com a exportação.
 * TODO(etapa1): trocar por consultas no Postgres (pedidos, sessões, buscas, trocas).
 */
import { buscar, estoqueTotal, produtos, type Produto } from "@/mock/catalogo";
import { pedidos as pedidosMock } from "@/mock/operacao";
import { clientes as clientesMock, motivosTroca } from "@/mock/painel";

/* ---------- datas (Brasília, UTC-3, sem horário de verão) ---------- */

const FUSO = 3 * 3600_000;
const DIA = 86_400_000;
/** Número do dia (dias desde 01/01/1970 no horário de Brasília). */
export const diaDe = (ms: number) => Math.floor((ms - FUSO) / DIA);
export const msDoDia = (dia: number) => dia * DIA + FUSO;
export const diaDeIso = (iso: string) => {
  const [a, m, d] = iso.split("-").map(Number);
  return Math.floor(Date.UTC(a, m - 1, d) / DIA);
};
export const isoDoDia = (dia: number) => new Date(dia * DIA).toISOString().slice(0, 10);
export const dataBr = (dia: number) => {
  const [a, m, d] = isoDoDia(dia).split("-");
  return `${d}/${m}/${a}`;
};
/** Partes da data (no fuso de Brasília) de um dia. */
export const partes = (dia: number) => {
  const d = new Date(dia * DIA);
  return { ano: d.getUTCFullYear(), mes: d.getUTCMonth() + 1, dia: d.getUTCDate(), semana: d.getUTCDay() };
};

/* ---------- aleatório determinístico ---------- */

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function gerador(semente: number) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rnd = () => number;
function sortear<T>(r: Rnd, itens: readonly (readonly [T, number])[]): T {
  const total = itens.reduce((s, [, p]) => s + p, 0);
  let x = r() * total;
  for (const [v, p] of itens) {
    x -= p;
    if (x <= 0) return v;
  }
  return itens[itens.length - 1][0];
}
const entre = (r: Rnd, min: number, max: number) => Math.round(min + r() * (max - min));

/* ---------- tipos ---------- */

export type Regiao = "Sul" | "Sudeste" | "Centro-Oeste" | "Nordeste" | "Norte";
export type Dispositivo = "Celular" | "Computador" | "Tablet";
export type CanalR = "Site" | "Link do vendedor" | "IA no WhatsApp";
export type GrupoCliente = "Varejo" | "Ciclista frequente" | "Equipe de pedal" | "Lojista (B2B)";

export type ClienteR = {
  id: string;
  nome: string;
  tipo: "PF" | "PJ";
  grupo: GrupoCliente;
  cidade: string;
  uf: string;
  regiao: Regiao;
  email: string;
  telefone: string; // "" = não informado
  nascimento: string; // "dd/mm" ou ""
  temEndereco: boolean;
  marketing: boolean;
  desde: number; // dia do cadastro
};

export type ItemR = { produtoId: string; nome: string; marca: string; categoria: string; qtd: number; preco: number };

export type StatusR = "Aguardando pagamento" | "Em análise" | "Pago" | "Em separação" | "Faturado" | "Enviado" | "Entregue" | "Cancelado" | "Bloqueado";

export type VendaR = {
  numero: string;
  dia: number;
  cliente: ClienteR;
  clienteNovo: boolean;
  canal: CanalR;
  origem: string;
  vendedor?: string;
  dispositivo: Dispositivo;
  pagamento: string; // faixa: "Pix", "Cartão 1x", "Cartão 2x a 12x", "Cartão 13x a 21x", "2 cartões", "Pix + cartão"
  parcelas: number;
  frete: { servico: string; valor: number; prazo: number };
  cupom?: string;
  desconto: number;
  subtotal: number;
  total: number;
  status: StatusR;
  itens: ItemR[];
};

export const STATUS_VALIDOS: ReadonlySet<StatusR> = new Set(["Pago", "Em separação", "Faturado", "Enviado", "Entregue"]);
export const valida = (v: VendaR) => STATUS_VALIDOS.has(v.status);

export type VisitaDia = { dia: number; dispositivo: Dispositivo; visitas: number; carrinhos: number };
export type BuscaDia = { dia: number; termo: string; buscas: number; resultados: number; vendas: number };
export type VisualizacaoDia = { dia: number; produtoId: string; visualizacoes: number; carrinhos: number; favoritos: number };
export type SemEstoqueDia = { dia: number; produtoId: string; sku: string; variacao: string; tentativas: number; aviseMe: number };
export type TrocaR = { dia: number; numero: string; produtoId: string; motivo: string; tipo: "Troca" | "Devolução"; valor: number };

export type Base = {
  inicio: number;
  hoje: number;
  vendas: VendaR[];
  clientes: ClienteR[];
  visitas: VisitaDia[];
  buscas: BuscaDia[];
  visualizacoes: VisualizacaoDia[];
  semEstoque: SemEstoqueDia[];
  trocas: TrocaR[];
};

/* ---------- geografia ---------- */

const REGIAO: Record<string, Regiao> = { SC: "Sul", RS: "Sul", PR: "Sul", SP: "Sudeste", RJ: "Sudeste", MG: "Sudeste", ES: "Sudeste", GO: "Centro-Oeste", DF: "Centro-Oeste", MT: "Centro-Oeste", MS: "Centro-Oeste", BA: "Nordeste", PE: "Nordeste", CE: "Nordeste", AM: "Norte", PA: "Norte" };
export const regiaoDe = (uf: string): Regiao => REGIAO[uf] ?? "Sul";
const CIDADES: Record<string, readonly (readonly [string, number])[]> = {
  SC: [["Tubarão", 30], ["Criciúma", 12], ["Florianópolis", 11], ["Laguna", 6], ["Capivari de Baixo", 5], ["Braço do Norte", 5], ["Gravatal", 3], ["Imbituba", 4], ["Joinville", 6], ["Palhoça", 4], ["São José", 5], ["Jaguaruna", 3], ["Blumenau", 4], ["Içara", 3]],
  RS: [["Porto Alegre", 6], ["Caxias do Sul", 3], ["Torres", 2], ["Pelotas", 2]],
  PR: [["Curitiba", 7], ["Londrina", 2], ["Maringá", 2], ["Cascavel", 1]],
  SP: [["São Paulo", 9], ["Campinas", 3], ["Guarulhos", 2], ["Santos", 2], ["Sorocaba", 1]],
  RJ: [["Rio de Janeiro", 5], ["Niterói", 2], ["Duque de Caxias", 1]],
  MG: [["Belo Horizonte", 5], ["Uberlândia", 2], ["Juiz de Fora", 1]],
  GO: [["Goiânia", 1]],
  DF: [["Brasília", 1]],
  BA: [["Salvador", 1]],
};
const UFS: readonly (readonly [string, number])[] = [["SC", 60], ["RS", 9], ["PR", 9], ["SP", 11], ["RJ", 4], ["MG", 4], ["GO", 1], ["DF", 1], ["BA", 1]];
const PERTO = new Set(["Tubarão", "Capivari de Baixo", "Gravatal", "Laguna", "Braço do Norte", "Jaguaruna", "Imbituba"]);

const NOMES = ["Ana", "Bruno", "Carla", "Diego", "Eduardo", "Fernanda", "Gustavo", "Helena", "Igor", "Juliana", "Kleber", "Larissa", "Marcelo", "Natália", "Otávio", "Patrícia", "Rafael", "Sabrina", "Thiago", "Vanessa", "William", "Aline", "Caio", "Daniela", "Felipe", "Gabriela", "Henrique", "Isabela", "João", "Letícia", "Mateus", "Paula", "Rodrigo", "Simone", "Vinícius", "Bianca"];
const SOBRENOMES = ["Silva", "Souza", "Pereira", "Costa", "Oliveira", "Medeiros", "Bez", "Nunes", "Rocha", "Martins", "Fernandes", "Lopes", "Vieira", "Machado", "Cardoso", "Teixeira", "Schmitz", "Della Giustina", "Mendes", "Goulart", "Pacheco", "Coelho", "Borges", "Warmling", "Brasil", "Ramos", "Duarte", "Rech", "Fontana", "Zanette"];
// nome de empresa = prefixo + cidade do cliente (ex.: "Ciclo Center Joinville")
const EQUIPES = ["Assessoria Pedal", "Equipe Serra Bike", "Clube do Pedal", "Trilheiros de", "Bike Team", "Grupo Giro"];
const LOJISTAS = ["Bike Point", "Ciclo Center", "Pedal Shop", "Rodas Bike", "Bike House", "Mundo da Bike"];

/* ---------- geração ---------- */

const INICIO = diaDeIso("2025-09-01");
const SAZONAL = [0.85, 0.8, 0.9, 0.9, 0.95, 0.9, 0.95, 1, 1, 1.05, 1.2, 1.35];
const SEMANA = [0.55, 1.05, 1, 1, 1, 0.95, 0.8];
const BLACK = [
  [diaDeIso("2025-11-21"), diaDeIso("2025-12-01")],
  [diaDeIso("2026-11-20"), diaDeIso("2026-11-30")],
];
const naBlack = (d: number) => BLACK.some(([a, b]) => d >= a && d <= b);

function novoCliente(r: Rnd, id: number, dia: number): ClienteR {
  const grupo = sortear<GrupoCliente>(r, [["Varejo", 78], ["Ciclista frequente", 14], ["Equipe de pedal", 5], ["Lojista (B2B)", 3]]);
  const uf = grupo === "Lojista (B2B)" ? sortear(r, [["SC", 6], ["PR", 2], ["RS", 2]]) : sortear(r, UFS);
  const cidade = sortear(r, CIDADES[uf] ?? [["Tubarão", 1]]);
  const pj = grupo === "Lojista (B2B)" || (grupo === "Equipe de pedal" && r() < 0.4);
  const n1 = NOMES[Math.floor(r() * NOMES.length)];
  const n2 = SOBRENOMES[Math.floor(r() * SOBRENOMES.length)];
  const nome = pj ? `${(grupo === "Lojista (B2B)" ? LOJISTAS : EQUIPES)[Math.floor(r() * LOJISTAS.length)]} ${cidade}` : `${n1} ${n2}`;
  const slug = nome.toLowerCase().normalize("NFD").replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "");
  return {
    id: `g${id}`,
    nome,
    tipo: pj ? "PJ" : "PF",
    grupo,
    cidade,
    uf,
    regiao: regiaoDe(uf),
    email: `${slug}${id % 97}@exemplo.com.br`,
    telefone: r() < 0.07 ? "" : `(48) 9${entre(r, 8000, 9999)}-${entre(r, 1000, 9999)}`,
    nascimento: pj || r() < 0.18 ? "" : `${String(entre(r, 1, 28)).padStart(2, "0")}/${String(entre(r, 1, 12)).padStart(2, "0")}`,
    temEndereco: r() > 0.09,
    marketing: r() < 0.64,
    desde: dia,
  };
}

function clienteDoMock(c: (typeof clientesMock)[number], i: number): ClienteR {
  const [mm, aa] = c.desde.split("/");
  return {
    id: c.id,
    nome: c.nome,
    tipo: c.tipo,
    grupo: c.grupo,
    cidade: c.cidade,
    uf: c.uf,
    regiao: regiaoDe(c.uf),
    email: c.email,
    telefone: c.tel,
    nascimento: c.aniversario === "—" ? "" : c.aniversario,
    temEndereco: i !== 5,
    marketing: c.marketing,
    desde: Math.max(INICIO - 400, diaDeIso(`${aa}-${mm}-01`)),
  };
}

const PESO_PRODUTO = produtos.map((p) => [p, Math.max(4, p.vendidos30d)] as const);
const PESO_COMPLEMENTO = produtos.filter((p) => ["pecas", "acessorios", "vestuario"].includes(p.categoria)).map((p) => [p, Math.max(4, p.vendidos30d)] as const);
const ehBike = (p: Produto) => ["mtb", "speed", "urbana", "eletrica", "infantil", "seminovas"].includes(p.categoria);
const item = (p: Produto, qtd: number): ItemR => ({ produtoId: p.id, nome: p.nome, marca: p.marca, categoria: p.categoria, qtd, preco: p.preco });

function produtoDoNome(nome: string) {
  const base = nome.split(" · ")[0].toLowerCase();
  return produtos.find((p) => base.startsWith(p.nome.toLowerCase()) || p.nome.toLowerCase().startsWith(base)) ?? produtos.find((p) => base.includes(p.nome.toLowerCase().split(" ").slice(0, 2).join(" ")));
}

function faixaPagamento(forma: string, parcelas: number) {
  if (forma === "Cartão") return parcelas <= 1 ? "Cartão 1x" : parcelas <= 12 ? "Cartão 2x a 12x" : "Cartão 13x a 21x";
  return forma;
}

const TERMOS: readonly (readonly [string, number])[] = [
  ["mtb aro 29", 30], ["capacete", 22], ["bike eletrica", 18], ["oggi 7.2", 12], ["pneu 29", 12], ["corrente 12v", 9], ["cassete", 8], ["speed", 10], ["bike infantil", 9], ["camisa ciclismo", 7], ["garrafa", 6], ["seminova", 8],
  ["specialized", 11], ["caloi", 9], ["pedal clip", 7], ["sapatilha", 6], ["selim", 6], ["camara 29", 8], ["bike dobravel", 5], ["patinete eletrico", 4], ["rolo de treino", 4], ["luva", 6], ["oculos ciclismo", 4], ["suporte celular bike", 3],
];

let cache: { hoje: number; base: Base } | null = null;

export function baseRelatorios(agora = Date.now()): Base {
  const hoje = diaDe(agora);
  if (cache?.hoje === hoje) return cache.base;

  const clientes: ClienteR[] = clientesMock.map(clienteDoMock);
  const recorrentes: ClienteR[] = [...clientes];
  const fieis: ClienteR[] = clientes.filter((c) => c.grupo !== "Varejo");
  const vendas: VendaR[] = [];
  const visitas: VisitaDia[] = [];
  const buscas: BuscaDia[] = [];
  const visualizacoes: VisualizacaoDia[] = [];
  const semEstoque: SemEstoqueDia[] = [];
  const trocas: TrocaR[] = [];
  const compras = new Map<string, number>();
  let seq = 30_000;
  const total = Math.max(1, hoje - INICIO);
  const resultadosTermo = new Map(TERMOS.map(([t]) => [t, buscar(t).length]));
  const motivos = motivosTroca.map((m) => [m.motivo, m.qtd] as const);
  const semEstoqueSkus = produtos.flatMap((p) => p.variacoes.filter((v) => v.estoque === 0).map((v) => ({ p, v })));

  for (let d = INICIO; d <= hoje; d++) {
    const r = gerador(hash(`sb-${d}`));
    const { mes, semana } = partes(d);
    const tendencia = 0.85 + 0.3 * ((d - INICIO) / total);
    const black = naBlack(d) ? 2.1 : 1;
    const media = 11 * SEMANA[semana] * SAZONAL[mes - 1] * tendencia * black;
    const n = Math.max(0, Math.round(media * (0.7 + r() * 0.6)));
    const porDispositivo: Record<Dispositivo, number> = { Celular: 0, Computador: 0, Tablet: 0 };

    for (let k = 0; k < n; k++) {
      // cliente: novo ou recorrente
      let cliente: ClienteR;
      let novo = false;
      if (recorrentes.length < 40 || r() < 0.36) {
        cliente = novoCliente(r, clientes.length + 1, d);
        clientes.push(cliente);
        recorrentes.push(cliente);
        if (cliente.grupo !== "Varejo") fieis.push(cliente);
        novo = true;
      } else {
        cliente = r() < 0.35 && fieis.length ? fieis[Math.floor(r() * fieis.length)] : recorrentes[Math.floor(r() * recorrentes.length)];
      }
      const anteriores = compras.get(cliente.id) ?? 0;
      compras.set(cliente.id, anteriores + 1);

      // itens
      const principal = sortear(r, PESO_PRODUTO);
      const itens: ItemR[] = [item(principal, ehBike(principal) ? 1 : r() < 0.25 ? 2 : 1)];
      const extras = sortear(r, [[0, 70], [1, 22], [2, 8]]);
      for (let e = 0; e < extras; e++) {
        const c = sortear(r, PESO_COMPLEMENTO);
        if (!itens.some((i) => i.produtoId === c.id)) itens.push(item(c, r() < 0.2 ? 2 : 1));
      }
      const subtotal = itens.reduce((s, i) => s + i.preco * i.qtd, 0);

      // canal, origem e dispositivo
      const canal = sortear<CanalR>(r, [["Site", 70], ["Link do vendedor", 17], ["IA no WhatsApp", 13]]);
      const vendedor = canal === "Link do vendedor" ? sortear(r, [["Diego", 5], ["Carla", 4], ["Marcelo", 3]]) : undefined;
      const origem = canal === "Site" ? sortear(r, [["Google orgânico", 32], ["Google Ads", 22], ["Meta Ads", 17], ["Acesso direto", 21], ["E-mail", 8]]) : canal;
      const dispositivo = sortear<Dispositivo>(r, canal === "Site" ? [["Celular", 58], ["Computador", 37], ["Tablet", 5]] : [["Celular", 85], ["Computador", 13], ["Tablet", 2]]);
      porDispositivo[dispositivo]++;

      // cupom
      let cupom: string | undefined;
      let desconto = 0;
      const acessorios = itens.filter((i) => i.categoria === "acessorios" || i.categoria === "vestuario").reduce((s, i) => s + i.preco * i.qtd, 0);
      const oggiBike = itens.find((i) => i.marca === "Oggi" && ehBike(produtos.find((p) => p.id === i.produtoId)!) && i.preco >= 300_000);
      if (naBlack(d) && d >= diaDeIso("2026-11-20") && acessorios >= 10_000 && r() < 0.55) {
        cupom = "BLACKSB";
        desconto = Math.round(acessorios * 0.15);
      } else if (oggiBike && d >= diaDeIso("2026-11-01") && d <= diaDeIso("2026-11-30")) {
        cupom = "OGGI300";
        desconto = 30_000;
      } else if (vendedor === "Diego" && r() < 0.6) {
        cupom = "DIEGO10";
        desconto = Math.round(subtotal * 0.03);
      } else if (novo && r() < 0.28) {
        cupom = "PRIMEIRA";
        desconto = Math.round(subtotal * 0.05);
      } else if (d >= diaDeIso("2026-06-01") && d <= diaDeIso("2026-08-31") && itens.some((i) => i.categoria === "vestuario") && r() < 0.5) {
        cupom = "INVERNO26";
        desconto = Math.round(itens.filter((i) => i.categoria === "vestuario").reduce((s, i) => s + i.preco * i.qtd, 0) * 0.2);
      } else if (d >= diaDeIso("2026-10-01") && subtotal >= 20_000 && r() < 0.04) {
        cupom = "PEDAL5";
        desconto = Math.round(subtotal * 0.05);
      }

      // frete
      const temBike = itens.some((i) => ehBike(produtos.find((p) => p.id === i.produtoId)!));
      const fator = cliente.regiao === "Sul" ? 1 : cliente.regiao === "Sudeste" ? 1.5 : 2.2;
      let frete: VendaR["frete"];
      if (PERTO.has(cliente.cidade) && cliente.uf === "SC") frete = r() < 0.55 ? { servico: "Retirada na loja", valor: 0, prazo: 0 } : { servico: "Entrega ShopBike", valor: 1_500, prazo: 1 };
      else if (temBike) frete = r() < 0.5 ? { servico: "Jamef Econômico", valor: Math.round(entre(r, 9_000, 14_000) * fator), prazo: entre(r, 6, 12) } : { servico: "Rodonaves", valor: Math.round(entre(r, 8_500, 13_000) * fator), prazo: entre(r, 5, 9) };
      else frete = r() < 0.6 ? { servico: "PAC", valor: Math.round(entre(r, 2_200, 3_400) * fator), prazo: entre(r, 6, 10) } : { servico: "Sedex", valor: Math.round(entre(r, 3_600, 5_400) * fator), prazo: entre(r, 2, 4) };
      if (!cupom && cliente.regiao === "Sul" && subtotal >= 29_900 && frete.valor > 0 && frete.servico !== "Entrega ShopBike") {
        cupom = "FRETESUL";
        desconto = frete.valor;
      }
      const freteCobrado = cupom === "FRETESUL" ? 0 : frete.valor;

      // pagamento
      const forma = sortear(r, subtotal >= 150_000 ? [["Pix", 34], ["Cartão 1x", 5], ["Cartão 2x a 12x", 44], ["Cartão 13x a 21x", 9], ["2 cartões", 5], ["Pix + cartão", 3]] : [["Pix", 42], ["Cartão 1x", 13], ["Cartão 2x a 12x", 39], ["2 cartões", 3], ["Pix + cartão", 3]]);
      const parcelas = forma === "Cartão 2x a 12x" ? entre(r, 2, 12) : forma === "Cartão 13x a 21x" ? entre(r, 13, 21) : forma === "2 cartões" ? entre(r, 1, 10) : 1;
      const produtosLiquido = subtotal - (cupom === "FRETESUL" ? 0 : desconto);
      const totalPedido = (forma === "Pix" ? Math.round(produtosLiquido * 0.9) : produtosLiquido) + freteCobrado;

      // status pela idade do pedido
      const idade = hoje - d;
      const s = r();
      let status: StatusR;
      if (s < 0.035) status = "Cancelado";
      else if (s < 0.045) status = "Bloqueado";
      else if (idade === 0) status = forma === "Pix" && s < 0.3 ? "Aguardando pagamento" : s < 0.12 ? "Em análise" : "Pago";
      else if (idade === 1) status = forma === "Pix" && s < 0.08 ? "Cancelado" : s < 0.5 ? "Em separação" : "Faturado";
      else if (idade <= 3) status = s < 0.4 ? "Faturado" : "Enviado";
      else if (idade <= 10) status = s < 0.5 + idade * 0.04 ? "Entregue" : "Enviado";
      else status = "Entregue";

      seq++;
      const venda: VendaR = { numero: String(seq), dia: d, cliente, clienteNovo: anteriores === 0, canal, origem, vendedor, dispositivo, pagamento: forma, parcelas, frete, cupom, desconto, subtotal, total: totalPedido, status, itens };
      vendas.push(venda);

      // trocas e devoluções
      if (status === "Entregue") {
        for (const it of itens) {
          const taxa = it.categoria === "vestuario" ? 0.06 : it.categoria === "acessorios" ? 0.03 : it.categoria === "pecas" ? 0.025 : 0.008;
          if (r() < taxa) {
            const quando = d + entre(r, 8, 20);
            if (quando <= hoje) {
              const motivo = sortear(r, motivos);
              trocas.push({ dia: quando, numero: venda.numero, produtoId: it.produtoId, motivo, tipo: motivo.startsWith("Arrependimento") ? "Devolução" : "Troca", valor: it.preco });
            }
          }
        }
      }
    }

    // visitas e carrinhos por dispositivo (a taxa de conversão sai daqui)
    const conv: Record<Dispositivo, number> = { Celular: 0.0095, Computador: 0.02, Tablet: 0.013 };
    const cart: Record<Dispositivo, number> = { Celular: 0.058, Computador: 0.085, Tablet: 0.07 };
    let totalVisitas = 0;
    for (const disp of ["Celular", "Computador", "Tablet"] as const) {
      const v = Math.round(Math.max(porDispositivo[disp], 1) / conv[disp] * (0.85 + r() * 0.3));
      totalVisitas += v;
      visitas.push({ dia: d, dispositivo: disp, visitas: v, carrinhos: Math.max(porDispositivo[disp], Math.round(v * cart[disp])) });
    }

    // buscas (resultados vêm da busca real do catálogo)
    const totalBuscas = Math.round(totalVisitas * 0.24);
    const pesoTotal = TERMOS.reduce((s, [, p]) => s + p, 0);
    for (const [termo, peso] of TERMOS) {
      const q = Math.round((totalBuscas * peso) / pesoTotal * (0.6 + r() * 0.8));
      if (!q) continue;
      const res = resultadosTermo.get(termo) ?? 0;
      buscas.push({ dia: d, termo, buscas: q, resultados: res, vendas: res ? Math.round(q * (0.05 + r() * 0.05)) : 0 });
    }

    // visualizações, carrinhos e favoritos por produto
    for (const p of produtos) {
      const vz = Math.round((Math.max(3, p.vendidos30d) / 30) * 55 * black * (0.6 + r() * 0.8));
      visualizacoes.push({ dia: d, produtoId: p.id, visualizacoes: vz, carrinhos: Math.round(vz * (0.05 + r() * 0.04)), favoritos: Math.round(vz * (0.01 + r() * 0.015)) });
    }

    // tentativas de compra em variações sem estoque
    for (const { p, v } of semEstoqueSkus) {
      const t = Math.round((Math.max(3, p.vendidos30d) / 30) * (0.4 + r() * 1.2));
      if (t > 0) semEstoque.push({ dia: d, produtoId: p.id, sku: v.sku, variacao: [v.tamanho, v.cor].filter(Boolean).join(" · "), tentativas: t, aviseMe: Math.round(t * 0.3 + r() * 0.6) });
    }
  }

  // pedidos fictícios da tela de Pedidos entram como estão
  for (const pm of pedidosMock) {
    const dia = diaDe(new Date(pm.data).getTime());
    if (dia > hoje) continue;
    const c = clientes.find((x) => x.nome === pm.cliente.nome) ?? { ...novoCliente(gerador(hash(pm.numero)), clientes.length + 1, dia - 30), nome: pm.cliente.nome, cidade: pm.cliente.cidade, uf: pm.cliente.uf, regiao: regiaoDe(pm.cliente.uf), email: pm.cliente.email, telefone: pm.cliente.tel };
    if (!clientes.includes(c)) clientes.push(c);
    const itens = pm.itens.map((i) => {
      const p = produtoDoNome(i.nome);
      return { produtoId: p?.id ?? i.sku, nome: p?.nome ?? i.nome.split(" · ")[0], marca: p?.marca ?? "Outras", categoria: p?.categoria ?? "pecas", qtd: i.qtd, preco: i.preco };
    });
    const subtotal = itens.reduce((s, i) => s + i.preco * i.qtd, 0);
    const status: StatusR = (["Autorizado"].includes(pm.status) ? "Pago" : pm.status) as StatusR;
    vendas.push({
      numero: pm.numero,
      dia,
      cliente: c,
      clienteNovo: pm.cliente.pedidosAnteriores === 0,
      canal: pm.canal === "Link" ? "Link do vendedor" : pm.canal === "IA" ? "IA no WhatsApp" : "Site",
      origem: pm.canal === "Link" ? "Link do vendedor" : pm.canal === "IA" ? "IA no WhatsApp" : "Acesso direto",
      vendedor: pm.vendedor,
      dispositivo: "Celular",
      pagamento: faixaPagamento(pm.pagamento.forma, pm.pagamento.parcelas),
      parcelas: pm.pagamento.parcelas,
      frete: { servico: pm.frete.servico, valor: pm.frete.valor, prazo: Number(/\d+/.exec(pm.frete.prazo)?.[0] ?? 0) },
      desconto: Math.max(0, subtotal + pm.frete.valor - pm.total),
      subtotal,
      total: pm.total,
      status,
      itens,
    });
  }
  vendas.sort((a, b) => a.dia - b.dia || Number(a.numero) - Number(b.numero));

  const base: Base = { inicio: INICIO, hoje, vendas, clientes, visitas, buscas, visualizacoes, semEstoque, trocas };
  cache = { hoje, base };
  return base;
}

export { estoqueTotal, produtos };
