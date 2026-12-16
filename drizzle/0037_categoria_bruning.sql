CREATE TABLE "categoria_bruning" (
	"grupo" text NOT NULL,
	"subgrupo" text DEFAULT '' NOT NULL,
	"categoria_id" uuid NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_por" text,
	CONSTRAINT "categoria_bruning_grupo_subgrupo_pk" PRIMARY KEY("grupo","subgrupo")
);
--> statement-breakpoint
ALTER TABLE "categoria_bruning" ADD CONSTRAINT "categoria_bruning_categoria_id_categoria_id_fk" FOREIGN KEY ("categoria_id") REFERENCES "public"."categoria"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "categoria_bruning_categoria" ON "categoria_bruning" USING btree ("categoria_id");