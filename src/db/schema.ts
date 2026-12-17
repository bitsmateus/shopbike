/*
 * Esquema do banco (PostgreSQL + Drizzle).
 * Toda mudança aqui vira migração versionada: `npm run db:gerar` e o arquivo novo em drizzle/ vai para o Git.
 * As migrações rodam sozinhas quando o servidor sobe (src/instrumentation.ts).
 *
 * Convenções: nomes em português e snake_case; dinheiro em centavos (integer/bigint);
 * datas com fuso (timestamptz).
 */
import { sql } from "drizzle-orm";
import { boolean, check, type AnyPgColumn, index, integer, jsonb, pgSequence, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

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
    /** sino do painel: alertas depois disso contam como novos (null = desde a criação do usuário) */
    alertasLidosEm: timestamp("alertas_lidos_em", { withTimezone: true }),
    /** recebe por e-mail os alertas internos ligados (Minha conta) */
    alertasEmail: boolean("alertas_email").notNull().default(true),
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
    /** peso e caixa padrão para o frete: produto sem peso da categoria (ou de uma mãe) recebe estes, marcados como estimados */
    pesoPadraoGramas: integer("peso_padrao_gramas"),
    alturaPadraoCm: integer("altura_padrao_cm"),
    larguraPadraoCm: integer("largura_padrao_cm"),
    comprimentoPadraoCm: integer("comprimento_padrao_cm"),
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
    /** o que a Bruning diz do produto (grupo, subgrupo, referência, unidade): ajuda a equipe a categorizar (Passo 11) */
    erpDados: jsonb("erp_dados").$type<{ grupo: string; subgrupo: string; marca: string; referencia: string; unidade: string } | null>(),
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
    /** peso veio do padrão da categoria (não foi pesado). Digitar o peso no cadastro desmarca. */
    pesoEstimado: boolean("peso_estimado").notNull().default(false),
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
    /** última vez que entrou na loja (rascunho/inativo → ativo): ordena a vitrine "Lançamentos" */
    ativadoEm: timestamp("ativado_em", { withTimezone: true }),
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

/**
 * Grupo e subgrupo da Bruning → categoria da loja. Produto da Bruning sem categoria recebe a do seu
 * subgrupo (ou, sem ligação do subgrupo, a do grupo inteiro: subgrupo ""). Nunca troca categoria escolhida à mão.
 */
export const categoriaBruning = pgTable(
  "categoria_bruning",
  {
    grupo: text("grupo").notNull(),
    /** "" = o grupo inteiro */
    subgrupo: text("subgrupo").notNull().default(""),
    categoriaId: uuid("categoria_id")
      .notNull()
      .references(() => categoria.id, { onDelete: "cascade" }),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoPor: text("atualizado_por"),
  },
  (t) => [primaryKey({ columns: [t.grupo, t.subgrupo] }), index("categoria_bruning_categoria").on(t.categoriaId)],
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
    /** id do produto na Bruning (cada cor × tamanho é um produto lá); preço, estoque e ativo vêm dela (Passo 11) */
    codigoErp: text("codigo_erp").unique(),
    /** custo informado pela Bruning (margem, Passo 13) */
    custoCentavos: integer("custo_centavos"),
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

/* ===================================================================== carrinho, frete, cupom e pedido (Etapa 4, Passo 16) */

/**
 * Carrinho no servidor (logado ou não): o navegador guarda só o id num cookie httpOnly.
 * Não reserva estoque; a reserva nasce com o pedido. Sem dado pessoal.
 */
export const carrinho = pgTable(
  "carrinho",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cupomCodigo: text("cupom_codigo"),
    /** só os 8 dígitos, para recalcular o frete */
    cep: text("cep"),
    /** cliente logado que mexeu no carrinho (lembrete de carrinho, Passo 24); visitante = null */
    clienteId: uuid("cliente_id").references((): AnyPgColumn => cliente.id, { onDelete: "set null" }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("carrinho_atualizado").on(t.atualizadoEm), index("carrinho_cliente").on(t.clienteId)],
);

export const carrinhoItem = pgTable(
  "carrinho_item",
  {
    carrinhoId: uuid("carrinho_id")
      .notNull()
      .references(() => carrinho.id, { onDelete: "cascade" }),
    variacaoId: uuid("variacao_id")
      .notNull()
      .references(() => variacao.id, { onDelete: "cascade" }),
    qtd: integer("qtd").notNull(),
    adicionadoEm: timestamp("adicionado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.carrinhoId, t.variacaoId] }), check("carrinho_item_qtd", sql`${t.qtd} between 1 and 99`)],
);

/** Formas de entrega: retirada na loja ou tabela própria por faixa de CEP (Correios por API no Passo 22). */
export const freteForma = pgTable(
  "frete_forma",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nome: text("nome").notNull(),
    /** retirada | tabela */
    tipo: text("tipo").notNull(),
    /** retirada: "Pronta para retirar em 1 dia útil" */
    prazoTexto: text("prazo_texto").notNull().default(""),
    ativo: boolean("ativo").notNull().default(true),
    ordem: integer("ordem").notNull().default(0),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("frete_forma_tipo", sql`${t.tipo} in ('retirada', 'tabela')`)],
);

/** Preço e prazo de uma forma para uma faixa de CEP (8 dígitos como número). A faixa mais estreita vence. */
export const freteFaixa = pgTable(
  "frete_faixa",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    formaId: uuid("forma_id")
      .notNull()
      .references(() => freteForma.id, { onDelete: "cascade" }),
    nome: text("nome").notNull().default(""),
    cepInicio: integer("cep_inicio").notNull(),
    cepFim: integer("cep_fim").notNull(),
    valorCentavos: integer("valor_centavos").notNull(),
    pesoIncluidoGramas: integer("peso_incluido_gramas").notNull().default(0),
    adicionalPorKgCentavos: integer("adicional_por_kg_centavos").notNull().default(0),
    prazoDias: integer("prazo_dias").notNull(),
  },
  (t) => [
    index("frete_faixa_forma").on(t.formaId),
    check("frete_faixa_cep", sql`${t.cepInicio} between 1000000 and 99999999 and ${t.cepFim} between ${t.cepInicio} and 99999999`),
    check("frete_faixa_valores", sql`${t.valorCentavos} >= 0 and ${t.pesoIncluidoGramas} >= 0 and ${t.adicionalPorKgCentavos} >= 0 and ${t.prazoDias} between 0 and 90`),
  ],
);

/** Frete grátis automático numa forma: por região (faixa de CEP), valor mínimo e/ou só com bicicleta. */
export const freteGratis = pgTable(
  "frete_gratis",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nome: text("nome").notNull(),
    formaId: uuid("forma_id")
      .notNull()
      .references(() => freteForma.id, { onDelete: "cascade" }),
    cepInicio: integer("cep_inicio"),
    cepFim: integer("cep_fim"),
    minimoCentavos: integer("minimo_centavos").notNull().default(0),
    somenteBicicletas: boolean("somente_bicicletas").notNull().default(false),
    ativo: boolean("ativo").notNull().default(true),
  },
  (t) => [check("frete_gratis_cep", sql`(${t.cepInicio} is null and ${t.cepFim} is null) or (${t.cepInicio} is not null and ${t.cepFim} >= ${t.cepInicio})`), check("frete_gratis_minimo", sql`${t.minimoCentavos} >= 0`)],
);

export const cupom = pgTable(
  "cupom",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** maiúsculas, sem espaço */
    codigo: text("codigo").notNull().unique(),
    descricao: text("descricao").notNull().default(""),
    /** percentual | valor | frete_gratis */
    tipo: text("tipo").notNull(),
    /** % inteiro ou centavos */
    valor: integer("valor").notNull().default(0),
    /** todos | categoria | marca | produtos */
    abrangencia: text("abrangencia").notNull().default("todos"),
    alvoIds: jsonb("alvo_ids").$type<string[]>().notNull().default([]),
    minimoCentavos: integer("minimo_centavos").notNull().default(0),
    limiteUsos: integer("limite_usos"),
    usosPorDocumento: integer("usos_por_documento"),
    primeiraCompra: boolean("primeira_compra").notNull().default(false),
    acumulaPix: boolean("acumula_pix").notNull().default(false),
    /** aplicado sozinho no carrinho, sem digitar (Passo 25); o cliente pode trocar por outro código */
    automatico: boolean("automatico").notNull().default(false),
    /** cupom do vendedor: a venda feita com ele fica atribuída a este usuário (Passo 25) */
    vendedorId: uuid("vendedor_id").references(() => usuario.id, { onDelete: "set null" }),
    /** vale-compra (troca ou saldo de outro vale): o que sobrar numa compra menor vira um vale novo */
    vale: boolean("vale").notNull().default(false),
    inicio: timestamp("inicio", { withTimezone: true }),
    fim: timestamp("fim", { withTimezone: true }),
    ativo: boolean("ativo").notNull().default(true),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("cupom_tipo", sql`${t.tipo} in ('percentual', 'valor', 'frete_gratis')`),
    check("cupom_abrangencia", sql`${t.abrangencia} in ('todos', 'categoria', 'marca', 'produtos')`),
    check("cupom_valor", sql`(${t.tipo} = 'percentual' and ${t.valor} between 1 and 90) or (${t.tipo} = 'valor' and ${t.valor} > 0) or ${t.tipo} = 'frete_gratis'`),
    check("cupom_limites", sql`${t.minimoCentavos} >= 0 and coalesce(${t.limiteUsos}, 1) > 0 and coalesce(${t.usosPorDocumento}, 1) > 0`),
  ],
);

/**
 * Grupo de cliente (Lojista, Equipe de pedal...). Sem grupo = Varejo.
 * Só organiza: sem preço por grupo (decisão de 10/12/2026: a ShopBike não vende para lojista pelo site).
 */
export const clienteGrupo = pgTable("cliente_grupo", {
  id: uuid("id").primaryKey().defaultRandom(),
  nome: text("nome").notNull().unique(),
  descricao: text("descricao").notNull().default(""),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Cliente criado por trás na compra sem cadastro (CPF/CNPJ só com dígitos), ou pelo "Criar conta".
 * A compra seguinte com o mesmo documento não sobrescreve os dados: cada pedido guarda os seus.
 * Área do cliente (Passo 23): entra com e-mail ou documento + senha, ou com código no e-mail.
 * `emailsConfirmados`: e-mails que o cliente provou ser dele (código). A área só mostra pedidos
 * feitos com um deles: quem cadastrar o CPF de outra pessoa não vê os pedidos dela.
 */
export const cliente = pgTable("cliente", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** pf | pj */
  tipo: text("tipo").notNull(),
  documento: text("documento").notNull().unique(),
  nome: text("nome").notNull(),
  email: text("email").notNull(),
  whatsapp: text("whatsapp").notNull(),
  /** AAAA-MM-DD (aniversariantes); opcional */
  nascimento: text("nascimento"),
  senhaHash: text("senha_hash"),
  emailsConfirmados: jsonb("emails_confirmados").$type<string[]>().notNull().default([]),
  tentativasFalhas: integer("tentativas_falhas").notNull().default(0),
  bloqueadoAte: timestamp("bloqueado_ate", { withTimezone: true }),
  /** consentimento atual de marketing (o histórico fica em cliente_consentimento) */
  marketingEmail: boolean("marketing_email").notNull().default(false),
  marketingWhatsapp: boolean("marketing_whatsapp").notNull().default(false),
  /** dados apagados a pedido do cliente (LGPD): sobra o que a lei manda guardar nos pedidos */
  anonimizadoEm: timestamp("anonimizado_em", { withTimezone: true }),
  grupoId: uuid("grupo_id").references(() => clienteGrupo.id, { onDelete: "set null" }),
  /** quem criou pelo painel (null = loja: compra ou "Criar conta") */
  criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
  /** observações internas da equipe (não aparecem para o cliente) */
  observacoes: text("observacoes").notNull().default(""),
  observacoesPor: text("observacoes_por"),
  observacoesEm: timestamp("observacoes_em", { withTimezone: true }),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("cliente_email").on(sql`lower(${t.email})`), index("cliente_grupo_id").on(t.grupoId)]);

/** Sessão da área do cliente (cookie sb_cliente). Só o hash do token fica no banco. */
export const clienteSessao = pgTable(
  "cliente_sessao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    clienteId: uuid("cliente_id")
      .notNull()
      .references(() => cliente.id, { onDelete: "cascade" }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
  },
  (t) => [index("cliente_sessao_cliente").on(t.clienteId)],
);

/**
 * Código de 6 dígitos mandado por e-mail: entrar, confirmar o cadastro (leva a senha escolhida) ou
 * trocar de e-mail (vai para o e-mail novo). Só o hash; 10 minutos; 5 tentativas.
 */
export const clienteCodigo = pgTable(
  "cliente_codigo",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clienteId: uuid("cliente_id")
      .notNull()
      .references(() => cliente.id, { onDelete: "cascade" }),
    /** entrar | cadastro | email */
    finalidade: text("finalidade").notNull(),
    codigoHash: text("codigo_hash").notNull(),
    /** para onde foi o código (o e-mail novo, na troca de e-mail) */
    email: text("email").notNull(),
    /** cadastro: a senha escolhida, já em hash, que vale quando o código for confirmado */
    senhaHash: text("senha_hash"),
    tentativas: integer("tentativas").notNull().default(0),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
    usadoEm: timestamp("usado_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cliente_codigo_cliente").on(t.clienteId, t.criadoEm), check("cliente_codigo_finalidade", sql`${t.finalidade} in ('entrar', 'cadastro', 'email')`)],
);

export const clienteEndereco = pgTable(
  "cliente_endereco",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clienteId: uuid("cliente_id")
      .notNull()
      .references(() => cliente.id, { onDelete: "cascade" }),
    apelido: text("apelido").notNull().default(""),
    destinatario: text("destinatario").notNull(),
    cep: text("cep").notNull(),
    logradouro: text("logradouro").notNull(),
    numero: text("numero").notNull(),
    complemento: text("complemento").notNull().default(""),
    bairro: text("bairro").notNull(),
    cidade: text("cidade").notNull(),
    uf: text("uf").notNull(),
    principal: boolean("principal").notNull().default(false),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cliente_endereco_cliente").on(t.clienteId), uniqueIndex("cliente_endereco_principal").on(t.clienteId).where(sql`${t.principal}`)],
);

/** Histórico de consentimentos (LGPD): cada "sim" ou "não", de onde veio e quando. */
export const clienteConsentimento = pgTable(
  "cliente_consentimento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clienteId: uuid("cliente_id")
      .notNull()
      .references(() => cliente.id, { onDelete: "cascade" }),
    /** marketing_email | marketing_whatsapp */
    tipo: text("tipo").notNull(),
    aceito: boolean("aceito").notNull(),
    /** checkout | cadastro | area | painel */
    origem: text("origem").notNull(),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cliente_consentimento_cliente").on(t.clienteId, t.criadoEm)],
);

/** Pedido de exportação ou exclusão dos dados (LGPD). Exportar é na hora; excluir a equipe conclui. */
export const clienteSolicitacao = pgTable(
  "cliente_solicitacao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clienteId: uuid("cliente_id")
      .notNull()
      .references(() => cliente.id, { onDelete: "cascade" }),
    /** exportar | excluir */
    tipo: text("tipo").notNull(),
    /** aberta | concluida | recusada */
    status: text("status").notNull().default("aberta"),
    observacao: text("observacao").notNull().default(""),
    concluidoPor: uuid("concluido_por").references(() => usuario.id, { onDelete: "set null" }),
    concluidoEm: timestamp("concluido_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cliente_solicitacao_status").on(t.status), check("cliente_solicitacao_tipo", sql`${t.tipo} in ('exportar', 'excluir')`)],
);

/**
 * Números dos pedidos novos. Decisão de 10/12/2026: continua a numeração da Climba (último + 1). Na virada,
 * o Passo 12 ajusta com setval('pedido_numero', último da Climba) depois de importar o histórico (só leitura).
 */
export const pedidoNumero = pgSequence("pedido_numero", { startWith: 100001 });

export type EnderecoPedido = { destinatario: string; cep: string; logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string };
export type ContatoPedido = { nome: string; documento: string; email: string; whatsapp: string };

export const pedido = pgTable(
  "pedido",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    numero: integer("numero").notNull().unique().default(sql`nextval('pedido_numero')`),
    /** link público da tela do pedido (não dá para adivinhar) */
    token: text("token").notNull().unique(),
    /** site | link | ia */
    canal: text("canal").notNull().default("site"),
    clienteId: uuid("cliente_id")
      .notNull()
      .references(() => cliente.id, { onDelete: "restrict" }),
    contato: jsonb("contato").$type<ContatoPedido>().notNull(),
    entrega: jsonb("entrega").$type<EnderecoPedido | null>(),
    cobranca: jsonb("cobranca").$type<EnderecoPedido | null>(),
    aceitaWhatsapp: boolean("aceita_whatsapp").notNull().default(false),
    freteFormaId: uuid("frete_forma_id").references(() => freteForma.id, { onDelete: "set null" }),
    freteNome: text("frete_nome").notNull(),
    /** retirada | tabela */
    freteTipo: text("frete_tipo").notNull(),
    fretePrazo: text("frete_prazo").notNull().default(""),
    freteCentavos: integer("frete_centavos").notNull(),
    subtotalCentavos: integer("subtotal_centavos").notNull(),
    descontoCupomCentavos: integer("desconto_cupom_centavos").notNull().default(0),
    descontoPagamentoCentavos: integer("desconto_pagamento_centavos").notNull().default(0),
    /** desconto dado pelo vendedor no link de pagamento (Passo 25), dentro do limite do perfil */
    descontoVendedorCentavos: integer("desconto_vendedor_centavos").notNull().default(0),
    totalCentavos: integer("total_centavos").notNull(),
    cupomId: uuid("cupom_id").references(() => cupom.id, { onDelete: "set null" }),
    cupomCodigo: text("cupom_codigo"),
    /** pix | cartao */
    formaPagamento: text("forma_pagamento").notNull(),
    parcelas: integer("parcelas").notNull().default(1),
    status: text("status").notNull().default("aguardando_pagamento"),
    /** sem pagamento até aqui: cancela e devolve a reserva */
    expiraEm: timestamp("expira_em", { withTimezone: true }),
    pagoEm: timestamp("pago_em", { withTimezone: true }),
    /** para o antifraude (Passo 20); não vai para log */
    ip: text("ip"),
    navegador: text("navegador"),
    /** última nota do antifraude (0–100) e a faixa que ela deu; o histórico fica em analise_risco */
    notaRisco: integer("nota_risco"),
    /** aprova | revisao | bloqueia */
    faixaRisco: text("faixa_risco"),
    /** aprovado na fila antes de pagar: no pagamento, nota até este valor passa sem voltar para a fila (Passo 21) */
    riscoLiberadoAte: integer("risco_liberado_ate"),
    /** recusado depois de pago: pendente até o dinheiro voltar ao cliente (Rede/Pix nos Passos 17 e 18; até lá, manual) */
    estorno: text("estorno"),
    estornoEm: timestamp("estorno_em", { withTimezone: true }),
    /** venda atribuída a um vendedor (link de pagamento) */
    vendedorId: uuid("vendedor_id").references(() => usuario.id, { onDelete: "set null" }),
    /** consentimento de cookies e ids de navegador (_fbp, _fbc, _ga) para a compra pelo servidor (Passo 26); sem dado pessoal */
    rastreio: jsonb("rastreio").$type<{ consentiu: boolean; fbp?: string; fbc?: string; gaCliente?: string } | null>(),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("pedido_status").on(t.status),
    index("pedido_vendedor").on(t.vendedorId),
    index("pedido_faixa_risco").on(t.faixaRisco),
    check("pedido_nota_risco", sql`${t.notaRisco} is null or ${t.notaRisco} between 0 and 100`),
    index("pedido_cliente").on(t.clienteId),
    index("pedido_criado").on(t.criadoEm),
    index("pedido_expira").on(t.expiraEm),
    index("pedido_cupom").on(t.cupomId),
    check("pedido_status_valido", sql`${t.status} in ('aguardando_pagamento', 'em_analise', 'pago', 'em_separacao', 'faturado', 'enviado', 'entregue', 'cancelado', 'bloqueado')`),
    check("pedido_forma_valida", sql`${t.formaPagamento} in ('pix', 'cartao', 'retirada')`),
    check("pedido_valores", sql`${t.subtotalCentavos} >= 0 and ${t.freteCentavos} >= 0 and ${t.descontoCupomCentavos} >= 0 and ${t.descontoPagamentoCentavos} >= 0 and ${t.descontoVendedorCentavos} >= 0 and ${t.totalCentavos} >= 0`),
    check("pedido_total_confere", sql`${t.totalCentavos} = ${t.subtotalCentavos} - ${t.descontoCupomCentavos} - ${t.descontoPagamentoCentavos} - ${t.descontoVendedorCentavos} + ${t.freteCentavos}`),
    check("pedido_parcelas", sql`${t.parcelas} between 1 and 21`),
    check("pedido_estorno", sql`${t.estorno} is null or ${t.estorno} in ('pendente', 'feito')`),
  ],
);

/** Item do pedido: cópia do que foi vendido (nome, variação e preço do momento). */
export const pedidoItem = pgTable(
  "pedido_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedido.id, { onDelete: "cascade" }),
    produtoId: uuid("produto_id").references(() => produto.id, { onDelete: "set null" }),
    variacaoId: uuid("variacao_id").references(() => variacao.id, { onDelete: "restrict" }),
    sku: text("sku").notNull(),
    nome: text("nome").notNull(),
    /** "Tamanho M · Preto" */
    variacaoTexto: text("variacao_texto").notNull().default(""),
    qtd: integer("qtd").notNull(),
    precoUnitarioCentavos: integer("preco_unitario_centavos").notNull(),
    precoDeCentavos: integer("preco_de_centavos"),
    /** parte do cupom nesta linha */
    descontoCentavos: integer("desconto_centavos").notNull().default(0),
    pesoGramas: integer("peso_gramas"),
  },
  (t) => [index("pedido_item_pedido").on(t.pedidoId), index("pedido_item_produto").on(t.produtoId), check("pedido_item_valores", sql`${t.qtd} > 0 and ${t.precoUnitarioCentavos} >= 0 and ${t.descontoCentavos} >= 0`)],
);

/** Histórico de status: de, para, por quê e quem (usuário do painel, "cliente" ou "sistema"). */
export const pedidoHistorico = pgTable(
  "pedido_historico",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedido.id, { onDelete: "cascade" }),
    de: text("de"),
    para: text("para").notNull(),
    motivo: text("motivo").notNull().default(""),
    quem: text("quem").notNull(),
    usuarioId: uuid("usuario_id").references(() => usuario.id, { onDelete: "set null" }),
    quando: timestamp("quando", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("pedido_historico_pedido").on(t.pedidoId)],
);

/**
 * Expedição do pedido (Passo 22): o que não cabe no status. Pago → separação → faturado (NF da
 * Bruning ou informada à mão) → etiqueta/pronto → enviado (código de rastreio) → entregue.
 * Uma linha por pedido, criada na primeira ação da expedição.
 */
export const envio = pgTable(
  "envio",
  {
    pedidoId: uuid("pedido_id")
      .primaryKey()
      .references(() => pedido.id, { onDelete: "cascade" }),
    /** número da NF informado no painel (enquanto o envio de vendas à Bruning está desligado) */
    nf: text("nf"),
    separadoEm: timestamp("separado_em", { withTimezone: true }),
    /** etiqueta impressa e embalado, ou pronto para retirada na loja */
    prontoEm: timestamp("pronto_em", { withTimezone: true }),
    /** quem leva (Correios, transportadora, entrega própria), informado ao despachar */
    transportadora: text("transportadora"),
    /** código de rastreio (Correios) ou número da minuta/coleta da transportadora */
    codigo: text("codigo"),
    enviadoEm: timestamp("enviado_em", { withTimezone: true }),
    entregueEm: timestamp("entregue_em", { withTimezone: true }),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("envio_nf", sql`${t.nf} is null or ${t.nf} ~ '^[0-9]{1,9}$'`), check("envio_codigo", sql`${t.codigo} is null or length(${t.codigo}) between 3 and 40`)],
);

/**
 * Cobranças no cartão pela Rede (Passo 17): uma linha por tentativa. Nunca guarda número, CVV,
 * validade nem o nome impresso: só os 6 primeiros e os 4 últimos (rede de vínculos) e se o titular
 * confere com o comprador. Autoriza sem capturar; a captura e o cancelamento seguem o antifraude.
 */
export const pagamento = pgTable(
  "pagamento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedido.id, { onDelete: "cascade" }),
    /** rede */
    gateway: text("gateway").notNull().default("rede"),
    /** referência única na Rede: número do pedido + tentativa (ex.: 10234-2) */
    referencia: text("referencia").notNull().unique(),
    /** cobrança dividida em 2 cartões: as duas partes têm o mesmo grupo (a referência da 1ª); 1 cartão: a própria referência */
    grupo: text("grupo").notNull(),
    /** página do banco (3DS) enquanto a autenticação está aberta: a do 2º cartão é oferecida na volta do 1º */
    urlAutenticacao: text("url_autenticacao"),
    valorCentavos: integer("valor_centavos").notNull(),
    /** Pix + cartão (Passo 19): quanto do pedido vai no Pix (QR com o mesmo grupo); a cobrança só fecha com ele pago */
    pixCentavos: integer("pix_centavos"),
    parcelas: integer("parcelas").notNull(),
    /** enviando | autenticando | autorizado | capturado | cancelado | recusado | desconhecido | abandonado | erro */
    status: text("status").notNull().default("enviando"),
    bin: text("bin").notNull(),
    final: text("final").notNull(),
    titularConfere: boolean("titular_confere").notNull(),
    /** a compra passou pela autenticação do banco (3DS) e foi aprovada */
    tresDS: boolean("tres_ds").notNull().default(false),
    tid: text("tid"),
    nsu: text("nsu"),
    autorizacao: text("autorizacao"),
    codigoRetorno: text("codigo_retorno"),
    mensagemRetorno: text("mensagem_retorno"),
    /** recusa pelo número de parcelas (o PV não aceita esse parcelamento) */
    recusaParcelas: boolean("recusa_parcelas").notNull().default(false),
    /** captura ou cancelamento que falhou: tenta de novo a partir daqui */
    tentativasAcerto: integer("tentativas_acerto").notNull().default(0),
    proximoAcertoEm: timestamp("proximo_acerto_em", { withTimezone: true }),
    /** quanto deste pagamento já voltou ao cliente pela Rede (estorno total ou parcial) */
    estornadoCentavos: integer("estornado_centavos").notNull().default(0),
    capturadoEm: timestamp("capturado_em", { withTimezone: true }),
    canceladoEm: timestamp("cancelado_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("pagamento_pedido").on(t.pedidoId),
    index("pagamento_status").on(t.status),
    index("pagamento_grupo").on(t.grupo),
    check("pagamento_status_valido", sql`${t.status} in ('enviando', 'autenticando', 'autorizado', 'capturado', 'cancelado', 'recusado', 'desconhecido', 'abandonado', 'erro')`),
    check("pagamento_valor", sql`${t.valorCentavos} > 0`),
    check("pagamento_pix_centavos", sql`${t.pixCentavos} is null or ${t.pixCentavos} > 0`),
    check("pagamento_estornado", sql`${t.estornadoCentavos} between 0 and ${t.valorCentavos}`),
    check("pagamento_parcelas", sql`${t.parcelas} between 1 and 21`),
    check("pagamento_cartao", sql`${t.bin} ~ '^[0-9]{6}$' and ${t.final} ~ '^[0-9]{4}$'`),
  ],
);

/**
 * Cobrança Pix pela Rede (Passo 18): um QR por linha. O pedido reaproveita o QR que ainda vale; QR vencido
 * ou com erro dá lugar a outro. Só um QR pago por pedido é o esperado; um 2º pago vira estorno pendente.
 */
export const pagamentoPix = pgTable(
  "pagamento_pix",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedido.id, { onDelete: "cascade" }),
    /** referência única na Rede: número do pedido + P + tentativa (ex.: 10234P2) */
    referencia: text("referencia").notNull().unique(),
    tid: text("tid").unique(),
    /** Pix + cartão: o grupo da cobrança no cartão que este Pix completa; null = pedido todo no Pix */
    grupo: text("grupo"),
    valorCentavos: integer("valor_centavos").notNull(),
    /** gerando | pendente | pago | expirado | cancelado | erro */
    status: text("status").notNull().default("gerando"),
    /** o "copia e cola" (o QR é desenhado a partir dele) */
    copiaECola: text("copia_e_cola"),
    venceEm: timestamp("vence_em", { withTimezone: true }).notNull(),
    pagoEm: timestamp("pago_em", { withTimezone: true }),
    /** TODO(confirmar): CPF/CNPJ de quem pagou, se a Rede devolver na consulta (sinal do antifraude) */
    pagadorDocumento: text("pagador_documento"),
    codigoRetorno: text("codigo_retorno"),
    mensagemRetorno: text("mensagem_retorno"),
    /** última consulta na Rede (a página e a rotina não repetem em menos de alguns segundos) */
    consultadoEm: timestamp("consultado_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("pagamento_pix_pedido").on(t.pedidoId),
    index("pagamento_pix_status").on(t.status),
    index("pagamento_pix_grupo").on(t.grupo),
    check("pagamento_pix_status_valido", sql`${t.status} in ('gerando', 'pendente', 'pago', 'expirado', 'cancelado', 'erro')`),
    check("pagamento_pix_valor", sql`${t.valorCentavos} > 0`),
  ],
);

/* ================================================================ antifraude (Passo 20) */

/** Regras da nota de risco: o código liga a regra à detecção (src/modules/antifraude); peso e liga/desliga são do painel. */
export const regraRisco = pgTable(
  "regra_risco",
  {
    codigo: text("codigo").primaryKey(),
    descricao: text("descricao").notNull(),
    peso: integer("peso").notNull(),
    ativa: boolean("ativa").notNull().default(true),
    /** valor da regra, quando tem (ex.: limite da primeira compra, em centavos) */
    parametro: integer("parametro"),
    ordem: integer("ordem").notNull().default(0),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoPor: text("atualizado_por"),
  },
  (t) => [check("regra_risco_peso", sql`${t.peso} between -100 and 100`), check("regra_risco_parametro", sql`${t.parametro} is null or ${t.parametro} >= 0`)],
);

/** Lista de bloqueio: dado normalizado (src/modules/antifraude/vinculos.ts), com origem e quem incluiu. */
export const bloqueio = pgTable(
  "bloqueio",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** documento | email | telefone | endereco | aparelho | cartao */
    tipo: text("tipo").notNull(),
    valor: text("valor").notNull(),
    motivo: text("motivo").notNull().default(""),
    /** manual | pedido | chargeback */
    origem: text("origem").notNull().default("manual"),
    pedidoId: uuid("pedido_id").references(() => pedido.id, { onDelete: "set null" }),
    usuarioId: uuid("usuario_id").references(() => usuario.id, { onDelete: "set null" }),
    usuarioNome: text("usuario_nome"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("bloqueio_dado").on(t.tipo, t.valor),
    check("bloqueio_tipo", sql`${t.tipo} in ('documento', 'email', 'telefone', 'endereco', 'aparelho', 'cartao')`),
    check("bloqueio_origem", sql`${t.origem} in ('manual', 'pedido', 'chargeback')`),
  ],
);

/** Rede de vínculos: cada dado normalizado de cada pedido. Mesmo dado em pedidos diferentes = pedidos ligados. */
export const vinculo = pgTable(
  "vinculo",
  {
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedido.id, { onDelete: "cascade" }),
    tipo: text("tipo").notNull(),
    valor: text("valor").notNull(),
    /** documento do comprador, para contar "outros CPFs" sem juntar com pedido */
    documento: text("documento").notNull(),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.pedidoId, t.tipo, t.valor] }), index("vinculo_dado").on(t.tipo, t.valor)],
);

/** Cada cálculo da nota de um pedido: no checkout, no pagamento, ao mudar regra ou lista de bloqueio. */
export const analiseRisco = pgTable(
  "analise_risco",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedido.id, { onDelete: "cascade" }),
    /** checkout | pagamento | regras | bloqueio */
    momento: text("momento").notNull(),
    nota: integer("nota").notNull(),
    faixa: text("faixa").notNull(),
    /** tudo o que foi detectado (inclusive regra desligada), para recalcular sem detectar de novo */
    sinais: jsonb("sinais").$type<{ codigo: string; detalhe?: string }[]>().notNull(),
    /** o que pontuou, com peso e motivo */
    motivos: jsonb("motivos").$type<{ codigo: string; descricao: string; peso: number; detalhe?: string }[]>().notNull(),
    ms: integer("ms"),
    quem: text("quem").notNull().default("sistema"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("analise_risco_pedido").on(t.pedidoId, t.criadoEm), check("analise_risco_nota", sql`${t.nota} between 0 and 100`)],
);

/* ================================================================ antifraude: decisões, documento e chargeback (Passo 21) */

/** Decisão humana na fila: o que foi feito, por quem, com que nota e quanto tempo o pedido esperou. */
export const decisaoRisco = pgTable(
  "decisao_risco",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedido.id, { onDelete: "cascade" }),
    /** aprovar | pedir_documento | recusar | recusar_bloquear */
    acao: text("acao").notNull(),
    motivo: text("motivo").notNull().default(""),
    /** nota e status no momento da decisão */
    nota: integer("nota"),
    statusAntes: text("status_antes").notNull(),
    /** minutos desde que o pedido entrou na fila (pago e retido, ou criado) até a decisão */
    esperaMin: integer("espera_min"),
    usuarioId: uuid("usuario_id").references(() => usuario.id, { onDelete: "set null" }),
    usuarioNome: text("usuario_nome").notNull(),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("decisao_risco_pedido").on(t.pedidoId), index("decisao_risco_criado").on(t.criadoEm), check("decisao_risco_acao", sql`${t.acao} in ('aprovar', 'pedir_documento', 'recusar', 'recusar_bloquear')`)],
);

/**
 * Pedido de documento com foto e selfie. O cliente envia pelo link (token só em hash para achar,
 * e cifrado para o painel mostrar de novo). Os arquivos ficam cifrados fora da pasta de mídia
 * (src/modules/antifraude/documentos.ts) e são apagados no prazo de retenção.
 */
export const documentoRisco = pgTable(
  "documento_risco",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedido.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    tokenCifrado: text("token_cifrado").notNull(),
    /** pendente | enviado | aprovado | recusado | cancelado */
    status: text("status").notNull().default("pendente"),
    /** quais fotos já chegaram: documento, selfie */
    recebidos: jsonb("recebidos").$type<string[]>().notNull().default([]),
    solicitadoPor: text("solicitado_por").notNull(),
    solicitadoEm: timestamp("solicitado_em", { withTimezone: true }).notNull().defaultNow(),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
    enviadoEm: timestamp("enviado_em", { withTimezone: true }),
    /** os arquivos somem nesta data (retenção); depois disso só fica o registro */
    apagarEm: timestamp("apagar_em", { withTimezone: true }),
    apagadoEm: timestamp("apagado_em", { withTimezone: true }),
  },
  (t) => [index("documento_risco_pedido").on(t.pedidoId), index("documento_risco_apagar").on(t.apagarEm), check("documento_risco_status", sql`${t.status} in ('pendente', 'enviado', 'aprovado', 'recusado', 'cancelado')`)],
);

/** Chargeback (contestação no cartão) ou fraude confirmada por outro meio. Alimenta a lista de bloqueio e o relatório. */
export const chargeback = pgTable(
  "chargeback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedido.id, { onDelete: "cascade" }),
    /** chargeback | fraude */
    tipo: text("tipo").notNull(),
    valorCentavos: integer("valor_centavos").notNull(),
    motivo: text("motivo").notNull(),
    /** data em que a loja foi avisada */
    recebidoEm: timestamp("recebido_em", { withTimezone: true }).notNull(),
    /** em_disputa | perdido | ganho (só chargeback; fraude fica null) */
    situacao: text("situacao"),
    bloqueouDados: boolean("bloqueou_dados").notNull().default(false),
    usuarioId: uuid("usuario_id").references(() => usuario.id, { onDelete: "set null" }),
    usuarioNome: text("usuario_nome").notNull(),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("chargeback_pedido").on(t.pedidoId),
    index("chargeback_recebido").on(t.recebidoEm),
    check("chargeback_tipo", sql`${t.tipo} in ('chargeback', 'fraude')`),
    check("chargeback_valor", sql`${t.valorCentavos} > 0`),
    check("chargeback_situacao", sql`${t.situacao} is null or ${t.situacao} in ('em_disputa', 'perdido', 'ganho')`),
  ],
);

/* ===================================================================== ERP Bruning (Etapa 2, Passo 11) */

/**
 * Venda do site na Bruning: uma linha por pedido pago que vai para o ERP.
 * pendente → enviado (aceita pela Bruning) → emitida (NF emitida) | cancelada (cancelada lá);
 * erro: não foi aceita (tenta de novo com espera crescente; depois de 5, só no reprocessamento manual).
 */
export const erpVenda = pgTable(
  "erp_venda",
  {
    pedidoId: uuid("pedido_id")
      .primaryKey()
      .references(() => pedido.id, { onDelete: "cascade" }),
    situacao: text("situacao").notNull().default("pendente"),
    /** número da venda na Bruning (vem da consulta, o envio não devolve) */
    idVenda: text("id_venda"),
    tentativas: integer("tentativas").notNull().default(0),
    ultimoErro: text("ultimo_erro"),
    /** null = não tenta sozinho (só reprocessando) */
    proximaTentativa: timestamp("proxima_tentativa", { withTimezone: true }).defaultNow(),
    enviadoEm: timestamp("enviado_em", { withTimezone: true }),
    emitidaEm: timestamp("emitida_em", { withTimezone: true }),
    consultadoEm: timestamp("consultado_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("erp_venda_situacao").on(t.situacao), check("erp_venda_situacao_valida", sql`${t.situacao} in ('pendente', 'enviado', 'emitida', 'cancelada', 'erro')`)],
);

/** Log de cada chamada às integrações (data, operação, resultado, erro), sem dado pessoal nem token. */
export const integracaoLog = pgTable(
  "integracao_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** bruning (Rede, Pix e Correios entram nos passos deles) */
    servico: text("servico").notNull(),
    /** produtos | venda | consulta */
    operacao: text("operacao").notNull(),
    pedidoId: uuid("pedido_id").references(() => pedido.id, { onDelete: "set null" }),
    /** ok | aviso | erro */
    resultado: text("resultado").notNull(),
    mensagem: text("mensagem").notNull(),
    /** contagens e avisos (ex.: { lidos, atualizados, criados }) */
    detalhe: jsonb("detalhe").$type<Record<string, unknown>>(),
    ms: integer("ms"),
    /** "sistema" ou o nome de quem mandou pelo painel */
    quem: text("quem").notNull().default("sistema"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("integracao_log_criado").on(t.criadoEm), index("integracao_log_servico").on(t.servico, t.operacao, t.criadoEm), check("integracao_log_resultado", sql`${t.resultado} in ('ok', 'aviso', 'erro')`)],
);

/*
 * Vitrine do editor visual (Passo 13): o site inteiro (cabeçalho, rodapé, estilos, páginas e blocos)
 * é um documento só, editado e publicado de uma vez. Uma linha ("loja") com o rascunho e o publicado;
 * cada publicação guarda o publicado anterior em vitrine_versao (para voltar).
 * `revisao` sobe a cada gravação do rascunho: duas abas editando não se sobrescrevem sem aviso.
 * O formato do documento é o `Site` de src/modules/vitrine/tipos.ts (validado por siteSchema).
 */
export const vitrine = pgTable("vitrine", {
  id: text("id").primaryKey(),
  rascunho: jsonb("rascunho").notNull(),
  publicado: jsonb("publicado").notNull(),
  revisao: integer("revisao").notNull().default(1),
  rascunhoEm: timestamp("rascunho_em", { withTimezone: true }).notNull().defaultNow(),
  rascunhoPor: uuid("rascunho_por").references(() => usuario.id, { onDelete: "set null" }),
  publicadoEm: timestamp("publicado_em", { withTimezone: true }),
  publicadoPor: uuid("publicado_por").references(() => usuario.id, { onDelete: "set null" }),
});

export const vitrineVersao = pgTable(
  "vitrine_versao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    site: jsonb("site").notNull(),
    /** quando esta versão foi ao ar (null = a versão inicial, de antes da primeira publicação) */
    publicadoEm: timestamp("publicado_em", { withTimezone: true }),
    publicadoPor: uuid("publicado_por").references(() => usuario.id, { onDelete: "set null" }),
    /** quando saiu do ar (substituída por outra publicação) */
    substituidoEm: timestamp("substituido_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("vitrine_versao_substituido_idx").on(t.substituidoEm)],
);

/** Favoritos do cliente (área do cliente, Passo 23). */
export const favorito = pgTable(
  "favorito",
  {
    clienteId: uuid("cliente_id")
      .notNull()
      .references(() => cliente.id, { onDelete: "cascade" }),
    produtoId: uuid("produto_id")
      .notNull()
      .references(() => produto.id, { onDelete: "cascade" }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.clienteId, t.produtoId] }), index("favorito_produto").on(t.produtoId)],
);

/* ---------------------------------------------------------------- trocas e devoluções (Passo 23) */

/** Motivos de troca cadastráveis no painel. Desativar esconde do cliente sem apagar o histórico. */
export const trocaMotivo = pgTable("troca_motivo", {
  id: uuid("id").primaryKey().defaultRandom(),
  nome: text("nome").notNull().unique(),
  ativo: boolean("ativo").notNull().default(true),
  ordem: integer("ordem").notNull().default(0),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
});

/** Números das trocas (T-1001...). */
export const trocaNumero = pgSequence("troca_numero", { startWith: 1001 });

/**
 * Troca ou devolução: solicitada → aprovada → recebida → concluída (troca, vale ou estorno), ou recusada.
 * O motivo é copiado (`motivo`) para o histórico não mudar se o cadastro do motivo mudar.
 */
export const troca = pgTable(
  "troca",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    numero: integer("numero")
      .notNull()
      .unique()
      .default(sql`nextval('troca_numero')`),
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedido.id, { onDelete: "restrict" }),
    clienteId: uuid("cliente_id").references(() => cliente.id, { onDelete: "set null" }),
    /** troca | devolucao (o que o cliente pediu) */
    tipo: text("tipo").notNull(),
    motivoId: uuid("motivo_id").references(() => trocaMotivo.id, { onDelete: "set null" }),
    motivo: text("motivo").notNull(),
    descricao: text("descricao").notNull().default(""),
    /** cliente | painel */
    origem: text("origem").notNull(),
    /** solicitada | aprovada | recebida | concluida | recusada */
    status: text("status").notNull().default("solicitada"),
    /** troca | vale | estorno (na conclusão) */
    resolucao: text("resolucao"),
    /** valor pago pelos itens devolvidos (sem frete), base do vale e do estorno */
    valorCentavos: integer("valor_centavos").notNull(),
    /** vale ou estorno de fato (pode ser menor que o valor, ex.: produto usado) */
    creditoCentavos: integer("credito_centavos"),
    cupomId: uuid("cupom_id").references(() => cupom.id, { onDelete: "set null" }),
    /** código da etiqueta reversa (à mão até a integração dos Correios, Passo 22) */
    reversa: text("reversa").notNull().default(""),
    recusa: text("recusa").notNull().default(""),
    /** observação interna da equipe */
    observacao: text("observacao").notNull().default(""),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
    concluidoEm: timestamp("concluido_em", { withTimezone: true }),
  },
  (t) => [
    index("troca_pedido").on(t.pedidoId),
    index("troca_cliente").on(t.clienteId),
    index("troca_status").on(t.status, t.criadoEm),
    check("troca_tipo", sql`${t.tipo} in ('troca', 'devolucao')`),
    check("troca_origem", sql`${t.origem} in ('cliente', 'painel')`),
    check("troca_status_valido", sql`${t.status} in ('solicitada', 'aprovada', 'recebida', 'concluida', 'recusada')`),
    check("troca_resolucao", sql`${t.resolucao} is null or ${t.resolucao} in ('troca', 'vale', 'estorno')`),
    check("troca_valores", sql`${t.valorCentavos} >= 0 and coalesce(${t.creditoCentavos}, 0) >= 0`),
  ],
);

export const trocaItem = pgTable(
  "troca_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trocaId: uuid("troca_id")
      .notNull()
      .references(() => troca.id, { onDelete: "cascade" }),
    pedidoItemId: uuid("pedido_item_id")
      .notNull()
      .references(() => pedidoItem.id, { onDelete: "restrict" }),
    variacaoId: uuid("variacao_id").references(() => variacao.id, { onDelete: "set null" }),
    nome: text("nome").notNull(),
    variacaoTexto: text("variacao_texto").notNull().default(""),
    qtd: integer("qtd").notNull(),
    valorCentavos: integer("valor_centavos").notNull(),
    /** a peça voltou para venda ao chegar (só produto sem ERP; com ERP o estoque vem da Bruning) */
    voltouEstoque: boolean("voltou_estoque").notNull().default(false),
    /** na troca: a variação que foi mandada no lugar */
    substitutaId: uuid("substituta_id").references(() => variacao.id, { onDelete: "set null" }),
    substitutaTexto: text("substituta_texto"),
  },
  (t) => [index("troca_item_troca").on(t.trocaId), index("troca_item_pedido_item").on(t.pedidoItemId), check("troca_item_qtd", sql`${t.qtd} > 0`)],
);

export const trocaHistorico = pgTable(
  "troca_historico",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trocaId: uuid("troca_id")
      .notNull()
      .references(() => troca.id, { onDelete: "cascade" }),
    de: text("de"),
    para: text("para").notNull(),
    quem: text("quem").notNull(),
    usuarioId: uuid("usuario_id").references(() => usuario.id, { onDelete: "set null" }),
    observacao: text("observacao").notNull().default(""),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("troca_historico_troca").on(t.trocaId, t.criadoEm)],
);

/* ---------------------------------------------------------------- link de pagamento (Passo 25) */

/**
 * Link de pagamento do vendedor: "Só o valor" (valor livre, sem produto) ou "Produtos do catálogo"
 * (itens reais, desconto do perfil, estoque reservado até vencer). O cliente abre /pagar/<token>,
 * confirma os dados e o pedido nasce dele (uso único). Depois disso o status segue o do pedido.
 */
export const linkPagamento = pgTable(
  "link_pagamento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: text("token").notNull().unique(),
    /** valor | produtos */
    modo: text("modo").notNull(),
    vendedorId: uuid("vendedor_id").references(() => usuario.id, { onDelete: "set null" }),
    vendedorNome: text("vendedor_nome").notNull(),
    clienteNome: text("cliente_nome").notNull(),
    clienteWhatsapp: text("cliente_whatsapp"),
    /** o que o cliente lê no "Só o valor" */
    descricao: text("descricao").notNull().default(""),
    subtotalCentavos: integer("subtotal_centavos").notNull(),
    /** desconto do vendedor em centésimos de % (50 = 0,5%) */
    descontoBp: integer("desconto_bp").notNull().default(0),
    descontoCentavos: integer("desconto_centavos").notNull().default(0),
    /** retirada | envio */
    entrega: text("entrega").notNull().default("retirada"),
    freteCentavos: integer("frete_centavos").notNull().default(0),
    /** dá o desconto do Pix da loja sobre o total */
    descontoPix: boolean("desconto_pix").notNull().default(false),
    parcelasMax: integer("parcelas_max").notNull(),
    validoAte: timestamp("valido_ate", { withTimezone: true }).notNull(),
    /** ativo | cancelado | expirado; com pedido, quem manda é o status do pedido */
    status: text("status").notNull().default("ativo"),
    pedidoId: uuid("pedido_id")
      .unique()
      .references(() => pedido.id, { onDelete: "set null" }),
    canceladoPor: text("cancelado_por"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("link_pagamento_status").on(t.status),
    index("link_pagamento_vendedor").on(t.vendedorId),
    index("link_pagamento_criado").on(t.criadoEm),
    check("link_pagamento_modo", sql`${t.modo} in ('valor', 'produtos')`),
    check("link_pagamento_status_valido", sql`${t.status} in ('ativo', 'cancelado', 'expirado')`),
    check("link_pagamento_entrega", sql`${t.entrega} in ('retirada', 'envio')`),
    check("link_pagamento_valores", sql`${t.subtotalCentavos} > 0 and ${t.descontoCentavos} >= 0 and ${t.descontoCentavos} < ${t.subtotalCentavos} and ${t.freteCentavos} >= 0 and ${t.descontoBp} between 0 and 10000`),
    check("link_pagamento_parcelas", sql`${t.parcelasMax} between 1 and 21`),
  ],
);

/** Itens do link (modo produtos): preço do momento em que o vendedor gerou. */
export const linkPagamentoItem = pgTable(
  "link_pagamento_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    linkId: uuid("link_id")
      .notNull()
      .references(() => linkPagamento.id, { onDelete: "cascade" }),
    produtoId: uuid("produto_id").references(() => produto.id, { onDelete: "set null" }),
    variacaoId: uuid("variacao_id")
      .notNull()
      .references(() => variacao.id, { onDelete: "restrict" }),
    sku: text("sku").notNull(),
    nome: text("nome").notNull(),
    variacaoTexto: text("variacao_texto").notNull().default(""),
    qtd: integer("qtd").notNull(),
    precoCentavos: integer("preco_centavos").notNull(),
    precoDeCentavos: integer("preco_de_centavos"),
    pesoGramas: integer("peso_gramas"),
  },
  (t) => [index("link_pagamento_item_link").on(t.linkId), check("link_pagamento_item_valores", sql`${t.qtd} > 0 and ${t.precoCentavos} > 0`)],
);

/* ---------------------------------------------------------------- leads e avise-me (Passo 25) */

/**
 * Lead: contato captado no site (pop-up, rodapé, avise-me) que aceitou receber ofertas. Um registro
 * por e-mail ou WhatsApp; cadastrar de novo só atualiza. O consentimento guarda o texto aceito e a data.
 */
export const lead = pgTable(
  "lead",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nome: text("nome").notNull().default(""),
    /** minúsculo */
    email: text("email"),
    /** só dígitos, com DDD */
    whatsapp: text("whatsapp"),
    /** popup | rodape | avise_me | outro */
    origem: text("origem").notNull(),
    /** produto ou categoria de interesse, quando houver */
    interesse: text("interesse").notNull().default(""),
    pagina: text("pagina").notNull().default(""),
    /** texto que a pessoa aceitou (LGPD) */
    consentimento: text("consentimento").notNull(),
    /** pendente | enviado | erro | ignorado (sem WhatsApp: o CRM NX identifica pelo número) — envio ao CRM NX, Passo 26 */
    crmStatus: text("crm_status").notNull().default("pendente"),
    crmErro: text("crm_erro"),
    crmEnviadoEm: timestamp("crm_enviado_em", { withTimezone: true }),
    crmTentativas: integer("crm_tentativas").notNull().default(0),
    /** null = não tenta sozinho (só pelo botão do painel) */
    crmProximaTentativa: timestamp("crm_proxima_tentativa", { withTimezone: true }).defaultNow(),
    /** hash do IP, só para limitar cadastros em sequência (não guarda o IP) */
    ipHash: text("ip_hash"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("lead_email_unico").on(t.email),
    uniqueIndex("lead_whatsapp_unico").on(t.whatsapp),
    index("lead_criado").on(t.criadoEm),
    index("lead_ip_hash").on(t.ipHash, t.criadoEm),
    check("lead_contato", sql`${t.email} is not null or ${t.whatsapp} is not null`),
    check("lead_origem", sql`${t.origem} in ('popup', 'rodape', 'avise_me', 'outro')`),
    check("lead_crm", sql`${t.crmStatus} in ('pendente', 'enviado', 'erro', 'ignorado')`),
  ],
);

/** "Avise-me quando chegar": um e-mail por variação; avisado uma vez quando volta a ter estoque. */
export const avisoEstoque = pgTable(
  "aviso_estoque",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    variacaoId: uuid("variacao_id")
      .notNull()
      .references(() => variacao.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    avisadoEm: timestamp("avisado_em", { withTimezone: true }),
  },
  (t) => [uniqueIndex("aviso_estoque_unico").on(t.variacaoId, t.email).where(sql`${t.avisadoEm} is null`), index("aviso_estoque_pendente").on(t.avisadoEm)],
);

/* ---------------------------------------------------------------- avaliações e perguntas (Passo 25) */

/**
 * Avaliação nativa do produto: só de quem comprou (pedido enviado ou entregue, na área do cliente).
 * Uma por cliente e produto; editar volta para a moderação. Nada aparece na loja antes de publicada.
 */
export const avaliacao = pgTable(
  "avaliacao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    produtoId: uuid("produto_id")
      .notNull()
      .references(() => produto.id, { onDelete: "cascade" }),
    clienteId: uuid("cliente_id").references(() => cliente.id, { onDelete: "set null" }),
    /** pedido que comprova a compra */
    pedidoId: uuid("pedido_id").references(() => pedido.id, { onDelete: "set null" }),
    /** como aparece na loja: primeiro nome e inicial ("Ana S.") */
    nomePublico: text("nome_publico").notNull(),
    nota: integer("nota").notNull(),
    titulo: text("titulo").notNull().default(""),
    texto: text("texto").notNull().default(""),
    /** pendente | publicada | recusada */
    status: text("status").notNull().default("pendente"),
    resposta: text("resposta").notNull().default(""),
    moderadoPor: text("moderado_por"),
    moderadoEm: timestamp("moderado_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("avaliacao_cliente_produto").on(t.clienteId, t.produtoId),
    index("avaliacao_produto").on(t.produtoId, t.status),
    index("avaliacao_status").on(t.status, t.criadoEm),
    check("avaliacao_nota", sql`${t.nota} between 1 and 5`),
    check("avaliacao_status_valido", sql`${t.status} in ('pendente', 'publicada', 'recusada')`),
  ],
);

/** Pergunta na página do produto (qualquer visitante). Só aparece na loja respondida e publicada. */
export const pergunta = pgTable(
  "pergunta",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    produtoId: uuid("produto_id")
      .notNull()
      .references(() => produto.id, { onDelete: "cascade" }),
    clienteId: uuid("cliente_id").references(() => cliente.id, { onDelete: "set null" }),
    nomePublico: text("nome_publico").notNull(),
    texto: text("texto").notNull(),
    /** pendente | publicada | recusada */
    status: text("status").notNull().default("pendente"),
    resposta: text("resposta").notNull().default(""),
    respondidoPor: text("respondido_por"),
    respondidoEm: timestamp("respondido_em", { withTimezone: true }),
    /** hash do IP do dia, só para limitar perguntas em sequência (apagado depois de 2 dias) */
    ipHash: text("ip_hash"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("pergunta_produto").on(t.produtoId, t.status),
    index("pergunta_status").on(t.status, t.criadoEm),
    index("pergunta_ip_hash").on(t.ipHash, t.criadoEm),
    check("pergunta_status_valido", sql`${t.status} in ('pendente', 'publicada', 'recusada')`),
  ],
);

/* ================================================================ API para integrações (Passo 26) */

/**
 * Token de API por integração (IA no n8n, CRM NX…). O token só aparece na criação; aqui fica o hash.
 * `escopos` diz o que ele lê (catalogo | pedidos); `limitePorMinuto` segura abuso e varredura.
 */
export const tokenApi = pgTable(
  "token_api",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nome: text("nome").notNull(),
    tokenHash: text("token_hash").notNull(),
    /** início do token, para reconhecer no painel (ex.: sb_live_a1b2) */
    prefixo: text("prefixo").notNull(),
    escopos: text("escopos").array().notNull(),
    limitePorMinuto: integer("limite_por_minuto").notNull().default(60),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    ultimoUsoEm: timestamp("ultimo_uso_em", { withTimezone: true }),
    revogadoEm: timestamp("revogado_em", { withTimezone: true }),
    revogadoPor: text("revogado_por"),
  },
  (t) => [uniqueIndex("token_api_hash").on(t.tokenHash), check("token_api_limite", sql`${t.limitePorMinuto} between 1 and 600`)],
);

/** Cada chamada à API: rota, resultado e tempo. Sem parâmetros (podem ter CPF). Apagado depois de 30 dias. */
export const apiLog = pgTable(
  "api_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenId: uuid("token_id").references(() => tokenApi.id, { onDelete: "cascade" }),
    metodo: text("metodo").notNull(),
    rota: text("rota").notNull(),
    status: integer("status").notNull(),
    ms: integer("ms"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("api_log_token").on(t.tokenId, t.criadoEm), index("api_log_criado").on(t.criadoEm)],
);

/* ===================================================================== CRM NX (Etapa 9, Passo 26) */

/**
 * Venda do site no CRM NX (Z-PRO): uma linha por pedido pago, enviada como oportunidade ganha.
 * pendente → enviado | erro (tenta de novo com espera crescente; depois de 5, só pelo painel) | ignorado (sem WhatsApp).
 */
export const crmVenda = pgTable(
  "crm_venda",
  {
    pedidoId: uuid("pedido_id")
      .primaryKey()
      .references(() => pedido.id, { onDelete: "cascade" }),
    situacao: text("situacao").notNull().default("pendente"),
    /** id da oportunidade no CRM NX, quando a resposta traz */
    oportunidadeId: text("oportunidade_id"),
    tentativas: integer("tentativas").notNull().default(0),
    ultimoErro: text("ultimo_erro"),
    proximaTentativa: timestamp("proxima_tentativa", { withTimezone: true }).defaultNow(),
    enviadoEm: timestamp("enviado_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("crm_venda_situacao").on(t.situacao, t.proximaTentativa), check("crm_venda_situacao_valida", sql`${t.situacao} in ('pendente', 'enviado', 'erro', 'ignorado')`)],
);

/* ===================================================================== Rastreamento (Etapa 9, Passo 26) */

/**
 * Compra enviada pelo servidor à Meta (API de Conversões) e ao GA4 (Measurement Protocol): uma linha
 * por pedido pago e destino, só de quem aceitou os cookies de marketing.
 * pendente → enviado | erro (repete com espera crescente; depois de 5, só pelo painel).
 */
export const conversaoEnvio = pgTable(
  "conversao_envio",
  {
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedido.id, { onDelete: "cascade" }),
    /** meta | ga4 */
    destino: text("destino").notNull(),
    situacao: text("situacao").notNull().default("pendente"),
    tentativas: integer("tentativas").notNull().default(0),
    ultimoErro: text("ultimo_erro"),
    proximaTentativa: timestamp("proxima_tentativa", { withTimezone: true }).defaultNow(),
    enviadoEm: timestamp("enviado_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.pedidoId, t.destino] }),
    index("conversao_envio_fila").on(t.situacao, t.proximaTentativa),
    check("conversao_envio_destino", sql`${t.destino} in ('meta', 'ga4')`),
    check("conversao_envio_situacao", sql`${t.situacao} in ('pendente', 'enviado', 'erro')`),
  ],
);

/**
 * Avisos ao cliente (Passo 24): uma linha por aviso, que também é o log de envio.
 * `chave` impede o mesmo aviso duas vezes (ex.: pedido:<id>:enviado). Não guarda e-mail nem texto:
 * o destino sai do pedido ou do cliente na hora do envio.
 */
export const notificacao = pgTable(
  "notificacao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chave: text("chave").notNull().unique(),
    evento: text("evento").notNull(),
    /** email | whatsapp (WhatsApp da NX depois dos templates aprovados) */
    canal: text("canal").notNull().default("email"),
    pedidoId: uuid("pedido_id").references(() => pedido.id, { onDelete: "cascade" }),
    carrinhoId: uuid("carrinho_id").references(() => carrinho.id, { onDelete: "set null" }),
    clienteId: uuid("cliente_id").references(() => cliente.id, { onDelete: "set null" }),
    /** enviando | enviado | bloqueado (fora de EMAIL_PERMITIDOS) | erro */
    status: text("status").notNull().default("enviando"),
    tentativas: integer("tentativas").notNull().default(1),
    /** motivo da falha, sem endereço de e-mail */
    erro: text("erro"),
    enviadoEm: timestamp("enviado_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("notificacao_criado").on(t.criadoEm),
    index("notificacao_pedido").on(t.pedidoId),
    index("notificacao_cliente").on(t.clienteId, t.evento, t.criadoEm),
    check("notificacao_canal", sql`${t.canal} in ('email', 'whatsapp')`),
    check("notificacao_status", sql`${t.status} in ('enviando', 'enviado', 'bloqueado', 'erro')`),
  ],
);

/**
 * Alertas internos para a equipe (Passo 24): novo pedido, pedido em análise, integração parada e
 * estoque baixo. Aparecem no sino do painel para quem tem a permissão e, se ligado, vão por e-mail.
 * Sem dado pessoal do cliente: número do pedido, valor e produto. A chave única impede repetição.
 */
export const alerta = pgTable(
  "alerta",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** ex.: pedido:<id>:novo, bruning:produtos:<epoch>, estoque:<variacao>:<pedido> */
    chave: text("chave").notNull(),
    /** pedido_novo | pedido_analise | integracao_parada | estoque_baixo */
    tipo: text("tipo").notNull(),
    titulo: text("titulo").notNull(),
    texto: text("texto").notNull(),
    /** caminho do painel (ex.: /admin/pedidos?pedido=100026) */
    link: text("link"),
    /** quem vê: a permissão exigida (src/modules/auth/permissoes.ts) */
    permissao: text("permissao").notNull(),
    pedidoId: uuid("pedido_id").references(() => pedido.id, { onDelete: "set null" }),
    /** null = e-mail desligado para o tipo | enviando | enviado | bloqueado | sem_destino | erro */
    emailStatus: text("email_status"),
    emailTentativas: integer("email_tentativas").notNull().default(0),
    /** ids dos usuários que já receberam (a nova tentativa não repete para eles) */
    emailFeitos: jsonb("email_feitos").$type<string[]>().notNull().default([]),
    emailErro: text("email_erro"),
    emailAtualizadoEm: timestamp("email_atualizado_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("alerta_chave").on(t.chave),
    index("alerta_criado").on(t.criadoEm),
    index("alerta_email").on(t.emailStatus),
    check("alerta_tipo", sql`${t.tipo} in ('pedido_novo', 'pedido_analise', 'integracao_parada', 'estoque_baixo')`),
    check("alerta_email_status", sql`${t.emailStatus} is null or ${t.emailStatus} in ('enviando', 'enviado', 'bloqueado', 'sem_destino', 'erro')`),
  ],
);

/* ===================================================================== Migração da Climba (Etapa 9, Passo 28) */

/**
 * Endereço da loja antiga (Climba) e para onde ele vai na loja nova (301).
 * Entra pelo sitemap da Climba (todos os endereços públicos) e ganha o vínculo com o produto ou a
 * categoria na importação da exportação (id da Climba → código). O destino manual vence tudo.
 * Sem vínculo, a loja resolve pelo slug igual ou manda para a busca com 302 (provisório).
 */
export const enderecoClimba = pgTable(
  "endereco_climba",
  {
    /** caminho normalizado, sem domínio e sem query (ex.: /pedal-shimano-m520-clip/p/2366) */
    caminho: text("caminho").primaryKey(),
    /** produto | categoria | marca | tag | busca | pagina */
    tipo: text("tipo").notNull(),
    climbaId: integer("climba_id"),
    produtoId: uuid("produto_id").references(() => produto.id, { onDelete: "set null" }),
    categoriaId: uuid("categoria_id").references(() => categoria.id, { onDelete: "set null" }),
    destinoManual: text("destino_manual"),
    /** sitemap | exportacao | manual */
    origem: text("origem").notNull().default("sitemap"),
    /** visitas que chegaram pelo endereço antigo (depois da virada: o que ainda é usado) */
    acessos: integer("acessos").notNull().default(0),
    ultimoAcesso: timestamp("ultimo_acesso", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("endereco_climba_tipo_id").on(t.tipo, t.climbaId),
    check("endereco_climba_tipo", sql`${t.tipo} in ('produto', 'categoria', 'marca', 'tag', 'busca', 'pagina')`),
    check("endereco_climba_origem", sql`${t.origem} in ('sitemap', 'exportacao', 'manual')`),
  ],
);

/**
 * Conteúdo das páginas de produto da loja antiga (Climba), lido do site público para ligar cada uma a um
 * produto novo (redirecionamento 301 exato) e aproveitar a descrição. Uma linha por produto da Climba.
 */
export const conteudoClimba = pgTable(
  "conteudo_climba",
  {
    climbaId: integer("climba_id").primaryKey(),
    caminho: text("caminho").notNull(),
    nome: text("nome").notNull().default(""),
    marca: text("marca").notNull().default(""),
    /** "Peças › Pedivela" (trilha da página) */
    categoria: text("categoria").notNull().default(""),
    /** descrição em texto simples (parágrafos separados por linha em branco) */
    descricao: text("descricao").notNull().default(""),
    /** endereços das fotos na loja antiga (importadas depois, com o R2) */
    imagens: jsonb("imagens").$type<string[]>().notNull().default([]),
    /** quando a página foi lida; erro = motivo da última falha (404, fora do ar) */
    lidoEm: timestamp("lido_em", { withTimezone: true }),
    erro: text("erro"),
    /** melhor candidato pelo nome (calculado ao ler a página e ao recalcular), nota de 0 a 100 */
    sugestaoId: uuid("sugestao_id").references(() => produto.id, { onDelete: "set null" }),
    sugestaoNota: integer("sugestao_nota"),
    /** nota alta e bem à frente da segunda opção: pode ser confirmado em lote */
    provavel: boolean("provavel").notNull().default(false),
    /** produto novo escolhido pela equipe (sugestão confirmada ou escolha manual) */
    produtoId: uuid("produto_id").references(() => produto.id, { onDelete: "set null" }),
    /** a equipe disse que não há par (produto que não existe mais) */
    semPar: boolean("sem_par").notNull().default(false),
    confirmadoEm: timestamp("confirmado_em", { withTimezone: true }),
    confirmadoPor: text("confirmado_por"),
  },
  (t) => [index("conteudo_climba_produto").on(t.produtoId)],
);
