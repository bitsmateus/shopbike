CREATE TABLE "endereco_climba" (
	"caminho" text PRIMARY KEY NOT NULL,
	"tipo" text NOT NULL,
	"climba_id" integer,
	"produto_id" uuid,
	"categoria_id" uuid,
	"destino_manual" text,
	"origem" text DEFAULT 'sitemap' NOT NULL,
	"acessos" integer DEFAULT 0 NOT NULL,
	"ultimo_acesso" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "endereco_climba_tipo" CHECK ("endereco_climba"."tipo" in ('produto', 'categoria', 'marca', 'busca', 'pagina')),
	CONSTRAINT "endereco_climba_origem" CHECK ("endereco_climba"."origem" in ('sitemap', 'exportacao', 'manual'))
);
--> statement-breakpoint
ALTER TABLE "endereco_climba" ADD CONSTRAINT "endereco_climba_produto_id_produto_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produto"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "endereco_climba" ADD CONSTRAINT "endereco_climba_categoria_id_categoria_id_fk" FOREIGN KEY ("categoria_id") REFERENCES "public"."categoria"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "endereco_climba_tipo_id" ON "endereco_climba" USING btree ("tipo","climba_id");