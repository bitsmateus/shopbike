CREATE TABLE "vitrine" (
	"id" text PRIMARY KEY NOT NULL,
	"rascunho" jsonb NOT NULL,
	"publicado" jsonb NOT NULL,
	"revisao" integer DEFAULT 1 NOT NULL,
	"rascunho_em" timestamp with time zone DEFAULT now() NOT NULL,
	"rascunho_por" uuid,
	"publicado_em" timestamp with time zone,
	"publicado_por" uuid
);
--> statement-breakpoint
CREATE TABLE "vitrine_versao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site" jsonb NOT NULL,
	"publicado_em" timestamp with time zone,
	"publicado_por" uuid,
	"substituido_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "vitrine" ADD CONSTRAINT "vitrine_rascunho_por_usuario_id_fk" FOREIGN KEY ("rascunho_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vitrine" ADD CONSTRAINT "vitrine_publicado_por_usuario_id_fk" FOREIGN KEY ("publicado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vitrine_versao" ADD CONSTRAINT "vitrine_versao_publicado_por_usuario_id_fk" FOREIGN KEY ("publicado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vitrine_versao_substituido_idx" ON "vitrine_versao" USING btree ("substituido_em");