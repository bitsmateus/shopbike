CREATE TABLE "conteudo_climba" (
	"climba_id" integer PRIMARY KEY NOT NULL,
	"caminho" text NOT NULL,
	"nome" text DEFAULT '' NOT NULL,
	"marca" text DEFAULT '' NOT NULL,
	"categoria" text DEFAULT '' NOT NULL,
	"descricao" text DEFAULT '' NOT NULL,
	"imagens" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"lido_em" timestamp with time zone,
	"erro" text,
	"sugestao_id" uuid,
	"sugestao_nota" integer,
	"provavel" boolean DEFAULT false NOT NULL,
	"produto_id" uuid,
	"sem_par" boolean DEFAULT false NOT NULL,
	"confirmado_em" timestamp with time zone,
	"confirmado_por" text
);
--> statement-breakpoint
ALTER TABLE "conteudo_climba" ADD CONSTRAINT "conteudo_climba_sugestao_id_produto_id_fk" FOREIGN KEY ("sugestao_id") REFERENCES "public"."produto"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conteudo_climba" ADD CONSTRAINT "conteudo_climba_produto_id_produto_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produto"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conteudo_climba_produto" ON "conteudo_climba" USING btree ("produto_id");