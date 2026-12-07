CREATE TABLE "midia" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"larguras" jsonb NOT NULL,
	"largura" integer NOT NULL,
	"altura" integer NOT NULL,
	"formato" text NOT NULL,
	"bytes_original" integer NOT NULL,
	"nome_original" text DEFAULT '' NOT NULL,
	"criado_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "produto_foto" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"produto_id" uuid NOT NULL,
	"midia_id" uuid NOT NULL,
	"ordem" integer DEFAULT 0 NOT NULL,
	"alt" text DEFAULT '' NOT NULL,
	"cor" text DEFAULT '' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "categoria" ADD COLUMN "imagem_id" uuid;--> statement-breakpoint
ALTER TABLE "midia" ADD CONSTRAINT "midia_criado_por_usuario_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produto_foto" ADD CONSTRAINT "produto_foto_produto_id_produto_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produto"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produto_foto" ADD CONSTRAINT "produto_foto_midia_id_midia_id_fk" FOREIGN KEY ("midia_id") REFERENCES "public"."midia"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "produto_foto_produto" ON "produto_foto" USING btree ("produto_id","ordem");--> statement-breakpoint
CREATE INDEX "produto_foto_midia" ON "produto_foto" USING btree ("midia_id");--> statement-breakpoint
ALTER TABLE "categoria" ADD CONSTRAINT "categoria_imagem_id_midia_id_fk" FOREIGN KEY ("imagem_id") REFERENCES "public"."midia"("id") ON DELETE set null ON UPDATE no action;