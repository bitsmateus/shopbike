CREATE TABLE "alerta" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chave" text NOT NULL,
	"tipo" text NOT NULL,
	"titulo" text NOT NULL,
	"texto" text NOT NULL,
	"link" text,
	"permissao" text NOT NULL,
	"pedido_id" uuid,
	"email_status" text,
	"email_tentativas" integer DEFAULT 0 NOT NULL,
	"email_feitos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"email_erro" text,
	"email_atualizado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alerta_tipo" CHECK ("alerta"."tipo" in ('pedido_novo', 'pedido_analise', 'integracao_parada', 'estoque_baixo')),
	CONSTRAINT "alerta_email_status" CHECK ("alerta"."email_status" is null or "alerta"."email_status" in ('enviando', 'enviado', 'bloqueado', 'sem_destino', 'erro'))
);
--> statement-breakpoint
ALTER TABLE "usuario" ADD COLUMN "alertas_lidos_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "usuario" ADD COLUMN "alertas_email" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "alerta" ADD CONSTRAINT "alerta_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alerta_chave" ON "alerta" USING btree ("chave");--> statement-breakpoint
CREATE INDEX "alerta_criado" ON "alerta" USING btree ("criado_em");--> statement-breakpoint
CREATE INDEX "alerta_email" ON "alerta" USING btree ("email_status");