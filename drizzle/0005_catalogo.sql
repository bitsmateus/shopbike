CREATE TABLE "categoria" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nome" text NOT NULL,
	"slug" text NOT NULL,
	"pai_id" uuid,
	"ordem" integer DEFAULT 0 NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"no_menu" boolean DEFAULT true NOT NULL,
	"descricao" text,
	"seo_titulo" text,
	"seo_descricao" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categoria_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "marca" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nome" text NOT NULL,
	"slug" text NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marca_nome_unique" UNIQUE("nome"),
	CONSTRAINT "marca_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "produto" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"codigo" text NOT NULL,
	"codigo_erp" text,
	"nome" text NOT NULL,
	"slug" text NOT NULL,
	"marca_id" uuid,
	"status" text DEFAULT 'rascunho' NOT NULL,
	"descricao_curta" text DEFAULT '' NOT NULL,
	"descricao" text DEFAULT '' NOT NULL,
	"ficha" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"garantia" text DEFAULT '' NOT NULL,
	"disponibilidade" text DEFAULT 'Pronta entrega' NOT NULL,
	"tabela_tamanhos" text,
	"ean" text,
	"preco_centavos" integer DEFAULT 0 NOT NULL,
	"preco_de_centavos" integer,
	"limite_parcelas" integer,
	"peso_gramas" integer,
	"altura_cm" integer,
	"largura_cm" integer,
	"comprimento_cm" integer,
	"manuseio_dias" integer DEFAULT 1 NOT NULL,
	"seo_titulo" text DEFAULT '' NOT NULL,
	"seo_descricao" text DEFAULT '' NOT NULL,
	"video_url" text,
	"selos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"seminova" jsonb,
	"nota_cadastro" integer DEFAULT 0 NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "produto_codigo_unique" UNIQUE("codigo"),
	CONSTRAINT "produto_codigo_erp_unique" UNIQUE("codigo_erp"),
	CONSTRAINT "produto_slug_unique" UNIQUE("slug"),
	CONSTRAINT "produto_preco_positivo" CHECK ("produto"."preco_centavos" >= 0 and coalesce("produto"."preco_de_centavos", 0) >= 0),
	CONSTRAINT "produto_status_valido" CHECK ("produto"."status" in ('rascunho', 'ativo', 'inativo')),
	CONSTRAINT "produto_parcelas_validas" CHECK ("produto"."limite_parcelas" is null or "produto"."limite_parcelas" between 1 and 21)
);
--> statement-breakpoint
CREATE TABLE "produto_categoria" (
	"produto_id" uuid NOT NULL,
	"categoria_id" uuid NOT NULL,
	"principal" boolean DEFAULT false NOT NULL,
	CONSTRAINT "produto_categoria_produto_id_categoria_id_pk" PRIMARY KEY("produto_id","categoria_id")
);
--> statement-breakpoint
CREATE TABLE "slug_antigo_categoria" (
	"slug" text PRIMARY KEY NOT NULL,
	"categoria_id" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "slug_antigo_produto" (
	"slug" text PRIMARY KEY NOT NULL,
	"produto_id" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "variacao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"produto_id" uuid NOT NULL,
	"sku" text NOT NULL,
	"ean" text,
	"tamanho" text DEFAULT '' NOT NULL,
	"cor" text DEFAULT '' NOT NULL,
	"cor_hex" text,
	"aro" text,
	"estoque" integer DEFAULT 0 NOT NULL,
	"reservado" integer DEFAULT 0 NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"ordem" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "variacao_sku_unique" UNIQUE("sku"),
	CONSTRAINT "variacao_estoque_nao_negativo" CHECK ("variacao"."estoque" >= 0 and "variacao"."reservado" >= 0)
);
--> statement-breakpoint
ALTER TABLE "categoria" ADD CONSTRAINT "categoria_pai_id_categoria_id_fk" FOREIGN KEY ("pai_id") REFERENCES "public"."categoria"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produto" ADD CONSTRAINT "produto_marca_id_marca_id_fk" FOREIGN KEY ("marca_id") REFERENCES "public"."marca"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produto_categoria" ADD CONSTRAINT "produto_categoria_produto_id_produto_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produto"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produto_categoria" ADD CONSTRAINT "produto_categoria_categoria_id_categoria_id_fk" FOREIGN KEY ("categoria_id") REFERENCES "public"."categoria"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slug_antigo_categoria" ADD CONSTRAINT "slug_antigo_categoria_categoria_id_categoria_id_fk" FOREIGN KEY ("categoria_id") REFERENCES "public"."categoria"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slug_antigo_produto" ADD CONSTRAINT "slug_antigo_produto_produto_id_produto_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produto"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variacao" ADD CONSTRAINT "variacao_produto_id_produto_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produto"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "categoria_pai" ON "categoria" USING btree ("pai_id");--> statement-breakpoint
CREATE INDEX "produto_status" ON "produto" USING btree ("status");--> statement-breakpoint
CREATE INDEX "produto_nota_cadastro" ON "produto" USING btree ("nota_cadastro");--> statement-breakpoint
CREATE INDEX "produto_marca" ON "produto" USING btree ("marca_id");--> statement-breakpoint
CREATE INDEX "produto_categoria_categoria" ON "produto_categoria" USING btree ("categoria_id");--> statement-breakpoint
CREATE INDEX "variacao_produto" ON "variacao" USING btree ("produto_id");