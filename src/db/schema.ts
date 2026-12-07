/*
 * Esquema do banco (PostgreSQL + Drizzle).
 * Toda mudança aqui vira migração versionada: `npm run db:gerar` e o arquivo novo em drizzle/ vai para o Git.
 * As migrações rodam sozinhas quando o servidor sobe (src/instrumentation.ts).
 *
 * Convenções: nomes em português e snake_case; dinheiro em centavos (integer/bigint);
 * datas com fuso (timestamptz).
 */
import { sql } from "drizzle-orm";
import { boolean, check, type AnyPgColumn, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/** Parâmetros da loja (dados da loja, parcelas, faixas do antifraude…), chave → valor. */
export const configuracao = pgTable("configuracao", {
  chave: text("chave").primaryKey(),
  valor: jsonb("valor").notNull(),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  atualizadoPor: text("atualizado_por"),
});

/** Perfis de acesso do painel. "Administrador" é fixo e sempre tem todas as permissões. */
export const perfil = pgTable("perfil", {
  nome: text("nome").primaryKey(),
  /** chaves de src/modules/auth/permissoes.ts */
  permissoes: jsonb("permissoes").$type<string[]>().notNull().default([]),
  /** desconto máximo no link de pagamento, em %; null = livre */
  descontoMax: integer("desconto_max"),
  sistema: boolean("sistema").notNull().default(false),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
});

/** Usuários do painel (equipe da loja e NX). Clientes da loja ficam em outra tabela. */
export const usuario = pgTable(
  "usuario",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nome: text("nome").notNull(),
    /** sempre minúsculo e sem espaços (normalizado no módulo auth) */
    email: text("email").notNull(),
    /** Argon2id no formato PHC ($argon2id$v=19$m=…) */
    senhaHash: text("senha_hash").notNull(),
    perfil: text("perfil")
      .notNull()
      .default("Administrador")
      .references(() => perfil.nome, { onUpdate: "cascade" }),
    ativo: boolean("ativo").notNull().default(true),
    deveTrocarSenha: boolean("deve_trocar_senha").notNull().default(false),
    tentativasFalhas: integer("tentativas_falhas").notNull().default(0),
    bloqueadoAte: timestamp("bloqueado_ate", { withTimezone: true }),
    ultimoAcesso: timestamp("ultimo_acesso", { withTimezone: true }),
    /** segredo do app autenticador, criptografado com AES-256-GCM (TOTP_CHAVE) */
    totpSegredo: text("totp_segredo"),
    totpAtivo: boolean("totp_ativo").notNull().default(false),
    /** último passo de 30 s aceito: o mesmo código não serve duas vezes */
    totpUltimoPasso: integer("totp_ultimo_passo").notNull().default(0),
    senhaAlteradaEm: timestamp("senha_alterada_em", { withTimezone: true }).notNull().defaultNow(),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("usuario_email_unico").on(t.email)],
);

/** Sessões do painel. Guarda só o hash SHA-256 do token; o token fica apenas no cookie. */
export const sessao = pgTable(
  "sessao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    criadaEm: timestamp("criada_em", { withTimezone: true }).notNull().defaultNow(),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
    ultimoUso: timestamp("ultimo_uso", { withTimezone: true }).notNull().defaultNow(),
    ip: text("ip"),
    navegador: text("navegador"),
  },
  (t) => [uniqueIndex("sessao_token_unico").on(t.tokenHash), index("sessao_usuario").on(t.usuarioId)],
);

/** Login no meio do caminho: senha certa, falta o código do autenticador. Vale 10 minutos. */
export const desafioLogin = pgTable("desafio_login", {
  id: uuid("id").primaryKey().defaultRandom(),
  tokenHash: text("token_hash").notNull().unique(),
  usuarioId: uuid("usuario_id")
    .notNull()
    .references(() => usuario.id, { onDelete: "cascade" }),
  expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
  tentativas: integer("tentativas").notNull().default(0),
});

/** Códigos de recuperação (uso único), para quando o celular some. Só o hash fica no banco. */
export const codigoRecuperacao = pgTable(
  "codigo_recuperacao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    codigoHash: text("codigo_hash").notNull(),
    usadoEm: timestamp("usado_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("codigo_recuperacao_usuario").on(t.usuarioId)],
);

/** "Lembrar este computador por 30 dias": dispensa o código do autenticador nesse navegador. */
export const dispositivoConfiavel = pgTable(
  "dispositivo_confiavel",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
    ultimoUso: timestamp("ultimo_uso", { withTimezone: true }).notNull().defaultNow(),
    ip: text("ip"),
    navegador: text("navegador"),
  },
  (t) => [index("dispositivo_usuario").on(t.usuarioId)],
);

/** Pedidos de "esqueci a senha". Link de uso único, vale 30 minutos. */
export const redefinicaoSenha = pgTable(
  "redefinicao_senha",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
    usadoEm: timestamp("usado_em", { withTimezone: true }),
    ip: text("ip"),
    /** "redefinicao" (esqueci a senha, 30 min) ou "convite" (usuário novo cria a senha, 7 dias) */
    tipo: text("tipo").notNull().default("redefinicao"),
  },
  (t) => [index("redefinicao_usuario").on(t.usuarioId)],
);

/**
 * Auditoria: quem fez o quê, quando e de onde (CLAUDE.md: toda ação sensível do painel).
 * Guarda o nome de quem fez no momento, para o registro continuar legível se o usuário sair.
 * Nunca guarda senha, token ou dado de cartão.
 */
export const auditoria = pgTable(
  "auditoria",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    quando: timestamp("quando", { withTimezone: true }).notNull().defaultNow(),
    /** "acesso" (login, sair, senha, autenticador) ou "acao" (o resto) */
    categoria: text("categoria").notNull(),
    acao: text("acao").notNull(),
    descricao: text("descricao").notNull(),
    usuarioId: uuid("usuario_id").references(() => usuario.id, { onDelete: "set null" }),
    usuarioNome: text("usuario_nome"),
    alvo: text("alvo"),
    detalhe: jsonb("detalhe"),
    ip: text("ip"),
    sucesso: boolean("sucesso").notNull().default(true),
  },
  (t) => [index("auditoria_quando").on(t.quando), index("auditoria_usuario").on(t.usuarioId)],
);

/**
 * Erros do sistema, agrupados pela "assinatura" (onde + mensagem). Sem dados pessoais:
 * e-mails, números longos (CPF, cartão) e tokens são apagados antes de gravar.
 */
export const erroSistema = pgTable(
  "erro_sistema",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assinatura: text("assinatura").notNull().unique(),
    rota: text("rota").notNull(),
    tipo: text("tipo").notNull(),
    metodo: text("metodo"),
    mensagem: text("mensagem").notNull(),
    pilha: text("pilha"),
    digest: text("digest"),
    ocorrencias: integer("ocorrencias").notNull().default(1),
    primeiraVez: timestamp("primeira_vez", { withTimezone: true }).notNull().defaultNow(),
    ultimaVez: timestamp("ultima_vez", { withTimezone: true }).notNull().defaultNow(),
    resolvido: boolean("resolvido").notNull().default(false),
  },
  (t) => [index("erro_sistema_ultima_vez").on(t.ultimaVez)],
);

/* ===================================================================== catálogo (Etapa 2, Passo 8) */

export const marca = pgTable("marca", {
  id: uuid("id").primaryKey().defaultRandom(),
  nome: text("nome").notNull().unique(),
  slug: text("slug").notNull().unique(),
  ativo: boolean("ativo").notNull().default(true),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
});

/** Categorias em árvore (pai → filhas). A ordem vale para o menu da loja. */
export const categoria = pgTable(
  "categoria",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nome: text("nome").notNull(),
    slug: text("slug").notNull().unique(),
    paiId: uuid("pai_id").references((): AnyPgColumn => categoria.id, { onDelete: "restrict" }),
    ordem: integer("ordem").notNull().default(0),
    ativo: boolean("ativo").notNull().default(true),
    noMenu: boolean("no_menu").notNull().default(true),
    descricao: text("descricao"),
    seoTitulo: text("seo_titulo"),
    seoDescricao: text("seo_descricao"),
    /** imagem da categoria (vitrine "categorias com imagem") */
    imagemId: uuid("imagem_id").references((): AnyPgColumn => midia.id, { onDelete: "set null" }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("categoria_pai").on(t.paiId)],
);

/**
 * Produto (o "pai" das variações). Dinheiro em centavos.
 * Preço e estoque passam a vir da Bruning na integração (Passo 11); até lá são editados no painel.
 */
export const produto = pgTable(
  "produto",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    codigo: text("codigo").notNull().unique(),
    codigoErp: text("codigo_erp").unique(),
    nome: text("nome").notNull(),
    slug: text("slug").notNull().unique(),
    marcaId: uuid("marca_id").references(() => marca.id, { onDelete: "restrict" }),
    /** rascunho | ativo | inativo */
    status: text("status").notNull().default("rascunho"),
    descricaoCurta: text("descricao_curta").notNull().default(""),
    descricao: text("descricao").notNull().default(""),
    /** ficha técnica: [{ nome, valor }] */
    ficha: jsonb("ficha").$type<{ nome: string; valor: string }[]>().notNull().default([]),
    garantia: text("garantia").notNull().default(""),
    disponibilidade: text("disponibilidade").notNull().default("Pronta entrega"),
    tabelaTamanhos: text("tabela_tamanhos"),
    ean: text("ean"),
    precoCentavos: integer("preco_centavos").notNull().default(0),
    /** sem preço na loja: mostra "Consulte" e chama no WhatsApp */
    sobConsulta: boolean("sob_consulta").notNull().default(false),
    /** preço "de" (riscado), quando há promoção */
    precoDeCentavos: integer("preco_de_centavos"),
    /** limite de parcelas deste produto (null = regra geral) */
    limiteParcelas: integer("limite_parcelas"),
    pesoGramas: integer("peso_gramas"),
    alturaCm: integer("altura_cm"),
    larguraCm: integer("largura_cm"),
    comprimentoCm: integer("comprimento_cm"),
    manuseioDias: integer("manuseio_dias").notNull().default(1),
    seoTitulo: text("seo_titulo").notNull().default(""),
    seoDescricao: text("seo_descricao").notNull().default(""),
    videoUrl: text("video_url"),
    selos: jsonb("selos").$type<string[]>().notNull().default([]),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    /** laudo da seminova (null = produto novo) */
    seminova: jsonb("seminova").$type<{ estado: string; laudo: string; ano: string; revisadoPor: string; garantia: string } | null>(),
    /** qualidade do cadastro 0–100, recalculada a cada gravação (aba "Revisão do cadastro") */
    notaCadastro: integer("nota_cadastro").notNull().default(0),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("produto_status").on(t.status),
    index("produto_nota_cadastro").on(t.notaCadastro),
    index("produto_marca").on(t.marcaId),
    check("produto_preco_positivo", sql`${t.precoCentavos} >= 0 and coalesce(${t.precoDeCentavos}, 0) >= 0`),
    check("produto_status_valido", sql`${t.status} in ('rascunho', 'ativo', 'inativo')`),
    check("produto_parcelas_validas", sql`${t.limiteParcelas} is null or ${t.limiteParcelas} between 1 and 21`),
  ],
);

/** Um produto pode estar em várias categorias; uma é a principal (trilha de navegação, URL canônica). */
export const produtoCategoria = pgTable(
  "produto_categoria",
  {
    produtoId: uuid("produto_id")
      .notNull()
      .references(() => produto.id, { onDelete: "cascade" }),
    categoriaId: uuid("categoria_id")
      .notNull()
      .references(() => categoria.id, { onDelete: "restrict" }),
    principal: boolean("principal").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.produtoId, t.categoriaId] }), index("produto_categoria_categoria").on(t.categoriaId)],
);

/** Variação vendável (tamanho × cor × aro). Estoque nunca negativo (CLAUDE.md). */
export const variacao = pgTable(
  "variacao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    produtoId: uuid("produto_id")
      .notNull()
      .references(() => produto.id, { onDelete: "cascade" }),
    sku: text("sku").notNull().unique(),
    ean: text("ean"),
    tamanho: text("tamanho").notNull().default(""),
    cor: text("cor").notNull().default(""),
    corHex: text("cor_hex"),
    aro: text("aro"),
    estoque: integer("estoque").notNull().default(0),
    reservado: integer("reservado").notNull().default(0),
    ativo: boolean("ativo").notNull().default(true),
    ordem: integer("ordem").notNull().default(0),
  },
  (t) => [
    index("variacao_produto").on(t.produtoId),
    check("variacao_estoque_nao_negativo", sql`${t.estoque} >= 0 and ${t.reservado} >= 0`),
  ],
);

/** Endereços antigos de produto: mudou o slug, o antigo responde 301 para o novo (SEO). */
export const slugAntigoProduto = pgTable("slug_antigo_produto", {
  slug: text("slug").primaryKey(),
  produtoId: uuid("produto_id")
    .notNull()
    .references(() => produto.id, { onDelete: "cascade" }),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
});

/** Endereço antigo de categoria → categoria atual (a loja responde 301). */
export const slugAntigoCategoria = pgTable("slug_antigo_categoria", {
  slug: text("slug").primaryKey(),
  categoriaId: uuid("categoria_id")
    .notNull()
    .references(() => categoria.id, { onDelete: "cascade" }),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
});

/* ===================================================================== mídia (Etapa 2, Passo 9) */

/**
 * Imagem enviada pelo painel. Os arquivos ficam no armazenamento (src/modules/midia): a pasta do
 * servidor por enquanto, o R2 depois. A pasta tem o id da mídia e uma versão por largura e formato
 * (480.webp, 480.avif…), mais o original sem metadados (para gerar tamanhos novos no futuro).
 */
export const midia = pgTable("midia", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** larguras geradas, em ordem crescente */
  larguras: jsonb("larguras").$type<number[]>().notNull(),
  largura: integer("largura").notNull(),
  altura: integer("altura").notNull(),
  /** formato do original (jpeg, png, webp, avif) */
  formato: text("formato").notNull(),
  bytesOriginal: integer("bytes_original").notNull(),
  nomeOriginal: text("nome_original").notNull().default(""),
  criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
});

/** Fotos do produto, em ordem (a primeira é a capa). Cor vazia = vale para todas as cores. */
export const produtoFoto = pgTable(
  "produto_foto",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    produtoId: uuid("produto_id")
      .notNull()
      .references(() => produto.id, { onDelete: "cascade" }),
    midiaId: uuid("midia_id")
      .notNull()
      .references(() => midia.id, { onDelete: "restrict" }),
    ordem: integer("ordem").notNull().default(0),
    /** texto alternativo (acessibilidade e SEO) */
    alt: text("alt").notNull().default(""),
    cor: text("cor").notNull().default(""),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("produto_foto_produto").on(t.produtoId, t.ordem), index("produto_foto_midia").on(t.midiaId)],
);

/* ===================================================================== preços (Etapa 2, Passo 10) */

/**
 * Regra de parcelamento por categoria ou marca. A do produto fica no próprio produto (limite_parcelas).
 * Vale a mais específica: produto → marca → categoria (principal, depois as de cima) → loja.
 */
export const regraParcelamento = pgTable(
  "regra_parcelamento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** categoria | marca */
    tipo: text("tipo").notNull(),
    categoriaId: uuid("categoria_id").references(() => categoria.id, { onDelete: "cascade" }),
    marcaId: uuid("marca_id").references(() => marca.id, { onDelete: "cascade" }),
    maxParcelas: integer("max_parcelas").notNull(),
    /** null = a parcela mínima da loja */
    parcelaMinimaCentavos: integer("parcela_minima_centavos"),
    ativo: boolean("ativo").notNull().default(true),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("regra_parcelamento_categoria").on(t.categoriaId),
    uniqueIndex("regra_parcelamento_marca").on(t.marcaId),
    check("regra_parcelamento_alvo", sql`(${t.tipo} = 'categoria' and ${t.categoriaId} is not null and ${t.marcaId} is null) or (${t.tipo} = 'marca' and ${t.marcaId} is not null and ${t.categoriaId} is null)`),
    check("regra_parcelamento_parcelas", sql`${t.maxParcelas} between 1 and 21 and coalesce(${t.parcelaMinimaCentavos}, 0) >= 0`),
  ],
);

/** Promoção com início e fim, aplicada em massa. O preço promocional de cada produto fica em promocao_item. */
export const promocao = pgTable(
  "promocao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nome: text("nome").notNull(),
    /** percentual | valor */
    tipo: text("tipo").notNull(),
    /** % inteiro ou centavos */
    valor: integer("valor").notNull(),
    inicio: timestamp("inicio", { withTimezone: true }).notNull(),
    fim: timestamp("fim", { withTimezone: true }).notNull(),
    /** como os produtos foram escolhidos (para mostrar na lista) */
    filtro: text("filtro").notNull().default(""),
    canceladaEm: timestamp("cancelada_em", { withTimezone: true }),
    canceladaPor: text("cancelada_por"),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoPorNome: text("criado_por_nome"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("promocao_periodo", sql`${t.fim} > ${t.inicio}`), check("promocao_valor", sql`${t.valor} > 0`)],
);

export const promocaoItem = pgTable(
  "promocao_item",
  {
    promocaoId: uuid("promocao_id")
      .notNull()
      .references(() => promocao.id, { onDelete: "cascade" }),
    produtoId: uuid("produto_id")
      .notNull()
      .references(() => produto.id, { onDelete: "cascade" }),
    precoBaseCentavos: integer("preco_base_centavos").notNull(),
    precoPromocionalCentavos: integer("preco_promocional_centavos").notNull(),
    /** substituído por uma promoção mais nova no mesmo produto */
    removidoEm: timestamp("removido_em", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.promocaoId, t.produtoId] }), index("promocao_item_produto").on(t.produtoId), check("promocao_item_preco", sql`${t.precoPromocionalCentavos} > 0`)],
);

/* ===================================================================== busca (Etapa 3, Passo 15) */

/**
 * Sinônimos da busca: o termo e as palavras que valem o mesmo, nos dois sentidos
 * ("bike" = "bicicleta"). Vão para o Meilisearch a cada mudança.
 */
export const buscaSinonimo = pgTable("busca_sinonimo", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** minúsculo, sem espaço sobrando */
  termo: text("termo").notNull().unique(),
  equivalentes: jsonb("equivalentes").$type<string[]>().notNull().default([]),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
});

/** Produtos fixados no topo para um termo (curadoria), na ordem. O termo é comparado já normalizado. */
export const buscaFixado = pgTable("busca_fixado", {
  id: uuid("id").primaryKey().defaultRandom(),
  termo: text("termo").notNull().unique(),
  produtoIds: jsonb("produto_ids").$type<string[]>().notNull().default([]),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
});

/** Log de pesquisas da loja (só o termo e quantos resultados; nada do cliente, LGPD). */
export const buscaLog = pgTable(
  "busca_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    termo: text("termo").notNull(),
    resultados: integer("resultados").notNull(),
    quando: timestamp("quando", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("busca_log_quando").on(t.quando), index("busca_log_termo").on(t.termo)],
);
