CREATE TABLE "busca_fixado" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"termo" text NOT NULL,
	"produto_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "busca_fixado_termo_unique" UNIQUE("termo")
);
--> statement-breakpoint
CREATE TABLE "busca_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"termo" text NOT NULL,
	"resultados" integer NOT NULL,
	"quando" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "busca_sinonimo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"termo" text NOT NULL,
	"equivalentes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "busca_sinonimo_termo_unique" UNIQUE("termo")
);
--> statement-breakpoint
CREATE INDEX "busca_log_quando" ON "busca_log" USING btree ("quando");--> statement-breakpoint
CREATE INDEX "busca_log_termo" ON "busca_log" USING btree ("termo");--> statement-breakpoint
-- sinônimos de partida (exemplos da ESPECIFICACAO §5.5); o resto a ShopBike cadastra no painel
INSERT INTO "busca_sinonimo" ("termo", "equivalentes") VALUES ('bike', '["bicicleta"]'::jsonb), ('mtb', '["mountain bike"]'::jsonb) ON CONFLICT DO NOTHING;
