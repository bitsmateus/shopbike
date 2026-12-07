CREATE TABLE "erro_sistema" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assinatura" text NOT NULL,
	"rota" text NOT NULL,
	"tipo" text NOT NULL,
	"metodo" text,
	"mensagem" text NOT NULL,
	"pilha" text,
	"digest" text,
	"ocorrencias" integer DEFAULT 1 NOT NULL,
	"primeira_vez" timestamp with time zone DEFAULT now() NOT NULL,
	"ultima_vez" timestamp with time zone DEFAULT now() NOT NULL,
	"resolvido" boolean DEFAULT false NOT NULL,
	CONSTRAINT "erro_sistema_assinatura_unique" UNIQUE("assinatura")
);
--> statement-breakpoint
CREATE INDEX "erro_sistema_ultima_vez" ON "erro_sistema" USING btree ("ultima_vez");