CREATE TABLE "api_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_id" uuid,
	"metodo" text NOT NULL,
	"rota" text NOT NULL,
	"status" integer NOT NULL,
	"ms" integer,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "token_api" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nome" text NOT NULL,
	"token_hash" text NOT NULL,
	"prefixo" text NOT NULL,
	"escopos" text[] NOT NULL,
	"limite_por_minuto" integer DEFAULT 60 NOT NULL,
	"criado_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"ultimo_uso_em" timestamp with time zone,
	"revogado_em" timestamp with time zone,
	"revogado_por" text,
	CONSTRAINT "token_api_limite" CHECK ("token_api"."limite_por_minuto" between 1 and 600)
);
--> statement-breakpoint
ALTER TABLE "api_log" ADD CONSTRAINT "api_log_token_id_token_api_id_fk" FOREIGN KEY ("token_id") REFERENCES "public"."token_api"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "token_api" ADD CONSTRAINT "token_api_criado_por_usuario_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_log_token" ON "api_log" USING btree ("token_id","criado_em");--> statement-breakpoint
CREATE INDEX "api_log_criado" ON "api_log" USING btree ("criado_em");--> statement-breakpoint
CREATE UNIQUE INDEX "token_api_hash" ON "token_api" USING btree ("token_hash");