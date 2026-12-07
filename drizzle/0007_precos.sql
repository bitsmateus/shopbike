CREATE TABLE "promocao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nome" text NOT NULL,
	"tipo" text NOT NULL,
	"valor" integer NOT NULL,
	"inicio" timestamp with time zone NOT NULL,
	"fim" timestamp with time zone NOT NULL,
	"filtro" text DEFAULT '' NOT NULL,
	"cancelada_em" timestamp with time zone,
	"cancelada_por" text,
	"criado_por" uuid,
	"criado_por_nome" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promocao_periodo" CHECK ("promocao"."fim" > "promocao"."inicio"),
	CONSTRAINT "promocao_valor" CHECK ("promocao"."valor" > 0)
);
--> statement-breakpoint
CREATE TABLE "promocao_item" (
	"promocao_id" uuid NOT NULL,
	"produto_id" uuid NOT NULL,
	"preco_base_centavos" integer NOT NULL,
	"preco_promocional_centavos" integer NOT NULL,
	"removido_em" timestamp with time zone,
	CONSTRAINT "promocao_item_promocao_id_produto_id_pk" PRIMARY KEY("promocao_id","produto_id"),
	CONSTRAINT "promocao_item_preco" CHECK ("promocao_item"."preco_promocional_centavos" > 0)
);
--> statement-breakpoint
CREATE TABLE "regra_parcelamento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tipo" text NOT NULL,
	"categoria_id" uuid,
	"marca_id" uuid,
	"max_parcelas" integer NOT NULL,
	"parcela_minima_centavos" integer,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "regra_parcelamento_alvo" CHECK (("regra_parcelamento"."tipo" = 'categoria' and "regra_parcelamento"."categoria_id" is not null and "regra_parcelamento"."marca_id" is null) or ("regra_parcelamento"."tipo" = 'marca' and "regra_parcelamento"."marca_id" is not null and "regra_parcelamento"."categoria_id" is null)),
	CONSTRAINT "regra_parcelamento_parcelas" CHECK ("regra_parcelamento"."max_parcelas" between 1 and 21 and coalesce("regra_parcelamento"."parcela_minima_centavos", 0) >= 0)
);
--> statement-breakpoint
ALTER TABLE "produto" ADD COLUMN "sob_consulta" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "promocao" ADD CONSTRAINT "promocao_criado_por_usuario_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promocao_item" ADD CONSTRAINT "promocao_item_promocao_id_promocao_id_fk" FOREIGN KEY ("promocao_id") REFERENCES "public"."promocao"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promocao_item" ADD CONSTRAINT "promocao_item_produto_id_produto_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produto"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regra_parcelamento" ADD CONSTRAINT "regra_parcelamento_categoria_id_categoria_id_fk" FOREIGN KEY ("categoria_id") REFERENCES "public"."categoria"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regra_parcelamento" ADD CONSTRAINT "regra_parcelamento_marca_id_marca_id_fk" FOREIGN KEY ("marca_id") REFERENCES "public"."marca"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "promocao_item_produto" ON "promocao_item" USING btree ("produto_id");--> statement-breakpoint
CREATE UNIQUE INDEX "regra_parcelamento_categoria" ON "regra_parcelamento" USING btree ("categoria_id");--> statement-breakpoint
CREATE UNIQUE INDEX "regra_parcelamento_marca" ON "regra_parcelamento" USING btree ("marca_id");