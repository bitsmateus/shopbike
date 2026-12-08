CREATE TABLE "cliente_grupo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nome" text NOT NULL,
	"descricao" text DEFAULT '' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cliente_grupo_nome_unique" UNIQUE("nome")
);
--> statement-breakpoint
ALTER TABLE "cliente" ADD COLUMN "grupo_id" uuid;--> statement-breakpoint
ALTER TABLE "cliente" ADD COLUMN "criado_por" uuid;--> statement-breakpoint
ALTER TABLE "cliente" ADD COLUMN "observacoes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "cliente" ADD COLUMN "observacoes_por" text;--> statement-breakpoint
ALTER TABLE "cliente" ADD COLUMN "observacoes_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cliente" ADD CONSTRAINT "cliente_grupo_id_cliente_grupo_id_fk" FOREIGN KEY ("grupo_id") REFERENCES "public"."cliente_grupo"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cliente" ADD CONSTRAINT "cliente_criado_por_usuario_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cliente_grupo_id" ON "cliente" USING btree ("grupo_id");