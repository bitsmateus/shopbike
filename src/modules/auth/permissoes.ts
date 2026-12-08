/*
 * Permissões do painel e quais telas cada uma libera. Funções puras (usadas no servidor e no menu).
 * O perfil "Administrador" sempre tem todas; os outros são editáveis em Usuários e perfis.
 */

export const PERMISSOES = [
  { chave: "pedidos.ver", rotulo: "Ver pedidos" },
  { chave: "pedidos.alterar", rotulo: "Alterar e cancelar pedidos" },
  { chave: "pagamentos.estornar", rotulo: "Estornar pagamentos" },
  { chave: "expedicao", rotulo: "Expedição e etiquetas" },
  { chave: "trocas", rotulo: "Trocas e devoluções" },
  { chave: "clientes", rotulo: "Clientes, leads e avaliações" },
  { chave: "catalogo", rotulo: "Editar produtos e fotos" },
  { chave: "marketing", rotulo: "Promoções, cupons e vitrine da loja" },
  { chave: "links", rotulo: "Gerar link de pagamento" },
  { chave: "vendas.proprias", rotulo: "Ver só as próprias vendas" },
  { chave: "antifraude.fila", rotulo: "Fila do antifraude" },
  { chave: "antifraude.regras", rotulo: "Regras do antifraude" },
  { chave: "relatorios", rotulo: "Relatórios financeiros" },
  { chave: "usuarios", rotulo: "Usuários e configurações" },
] as const;

export type Permissao = (typeof PERMISSOES)[number]["chave"];
export const PERFIL_ADMIN = "Administrador";
export const CHAVES: Permissao[] = PERMISSOES.map((p) => p.chave);
export const ehPermissao = (v: string): v is Permissao => (CHAVES as string[]).includes(v);

/** Os 5 perfis aprovados em 07/12/2026 (valores iniciais; a tela edita). */
export const PERFIS_PADRAO: { nome: string; permissoes: Permissao[]; descontoMax: number | null }[] = [
  { nome: PERFIL_ADMIN, permissoes: CHAVES.filter((c) => c !== "vendas.proprias"), descontoMax: null },
  { nome: "Operação/expedição", permissoes: ["pedidos.ver", "pedidos.alterar", "expedicao", "trocas", "clientes"], descontoMax: null },
  { nome: "Cadastro/catálogo", permissoes: ["catalogo", "marketing"], descontoMax: null },
  { nome: "Vendedor", permissoes: ["links", "vendas.proprias", "clientes"], descontoMax: 5 },
  { nome: "Analista de risco", permissoes: ["pedidos.ver", "antifraude.fila", "antifraude.regras"], descontoMax: null },
];

/** Tela (prefixo do caminho) → permissão exigida. A primeira que casar vale. */
const ROTAS: [string, Permissao][] = [
  ["/admin/pedidos", "pedidos.ver"],
  ["/admin/expedicao", "expedicao"],
  ["/admin/trocas", "trocas"],
  ["/admin/links", "links"],
  ["/admin/antifraude", "antifraude.fila"],
  ["/admin/clientes", "clientes"],
  ["/admin/leads", "clientes"],
  ["/admin/avaliacoes", "clientes"],
  ["/admin/oficina", "clientes"],
  ["/admin/catalogo", "catalogo"],
  ["/admin/precos", "catalogo"],
  ["/admin/categorias", "catalogo"],
  ["/admin/busca", "catalogo"],
  ["/admin/importacao", "catalogo"],
  ["/admin/enderecos-climba", "catalogo"],
  ["/admin/seminovas", "catalogo"],
  ["/admin/cupons", "marketing"],
  ["/admin/promocoes", "marketing"],
  ["/admin/vitrine", "marketing"],
  ["/admin/editor", "marketing"],
  ["/admin/conteudo", "marketing"],
  ["/admin/recuperacao", "marketing"],
  ["/admin/afiliados", "marketing"],
  ["/admin/relatorios", "relatorios"],
  ["/admin/vendedores", "relatorios"],
  ["/admin/configuracoes", "usuarios"],
  ["/admin/notificacoes", "usuarios"],
  ["/admin/usuarios", "usuarios"],
  ["/admin/auditoria", "usuarios"],
  ["/admin/integracoes", "usuarios"],
  ["/admin/sistema", "usuarios"],
];

/** Permissão exigida pelo caminho, ou null (Visão geral, Minha conta, Mapa: todos podem). */
export function permissaoDaRota(caminho: string): Permissao | null {
  const limpo = caminho.split("?")[0];
  const achou = ROTAS.find(([p]) => limpo === p || limpo.startsWith(p + "/"));
  return achou ? achou[1] : null;
}

export function pode(permissoes: readonly string[], p: Permissao | null) {
  return p === null || permissoes.includes(p);
}

/** Permissões efetivas de um perfil: Administrador tem todas (menos o recorte "só as próprias vendas"). */
export function permissoesEfetivas(perfil: string, gravadas: readonly string[]): Permissao[] {
  if (perfil === PERFIL_ADMIN) return CHAVES.filter((c) => c !== "vendas.proprias");
  return gravadas.filter(ehPermissao);
}
