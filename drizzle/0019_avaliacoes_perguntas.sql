CREATE TABLE "avaliacao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"produto_id" uuid NOT NULL,
	"cliente_id" uuid,
	"pedido_id" uuid,
	"nome_publico" text NOT NULL,
	"nota" integer NOT NULL,
	"titulo" text DEFAULT '' NOT NULL,
	"texto" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pendente' NOT NULL,
	"resposta" text DEFAULT '' NOT NULL,
	"moderado_por" text,
	"moderado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "avaliacao_nota" CHECK ("avaliacao"."nota" between 1 and 5),
	CONSTRAINT "avaliacao_status_valido" CHECK ("avaliacao"."status" in ('pendente', 'publicada', 'recusada'))
);
--> statement-breakpoint
CREATE TABLE "pergunta" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"produto_id" uuid NOT NULL,
	"cliente_id" uuid,
	"nome_publico" text NOT NULL,
	"texto" text NOT NULL,
	"status" text DEFAULT 'pendente' NOT NULL,
	"resposta" text DEFAULT '' NOT NULL,
	"respondido_por" text,
	"respondido_em" timestamp with time zone,
	"ip_hash" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pergunta_status_valido" CHECK ("pergunta"."status" in ('pendente', 'publicada', 'recusada'))
);
--> statement-breakpoint
ALTER TABLE "avaliacao" ADD CONSTRAINT "avaliacao_produto_id_produto_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produto"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "avaliacao" ADD CONSTRAINT "avaliacao_cliente_id_cliente_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "avaliacao" ADD CONSTRAINT "avaliacao_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pergunta" ADD CONSTRAINT "pergunta_produto_id_produto_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produto"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pergunta" ADD CONSTRAINT "pergunta_cliente_id_cliente_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "avaliacao_cliente_produto" ON "avaliacao" USING btree ("cliente_id","produto_id");--> statement-breakpoint
CREATE INDEX "avaliacao_produto" ON "avaliacao" USING btree ("produto_id","status");--> statement-breakpoint
CREATE INDEX "avaliacao_status" ON "avaliacao" USING btree ("status","criado_em");--> statement-breakpoint
CREATE INDEX "pergunta_produto" ON "pergunta" USING btree ("produto_id","status");--> statement-breakpoint
CREATE INDEX "pergunta_status" ON "pergunta" USING btree ("status","criado_em");--> statement-breakpoint
CREATE INDEX "pergunta_ip_hash" ON "pergunta" USING btree ("ip_hash","criado_em");