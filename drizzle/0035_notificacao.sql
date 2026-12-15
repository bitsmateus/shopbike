CREATE TABLE "notificacao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chave" text NOT NULL,
	"evento" text NOT NULL,
	"canal" text DEFAULT 'email' NOT NULL,
	"pedido_id" uuid,
	"carrinho_id" uuid,
	"cliente_id" uuid,
	"status" text DEFAULT 'enviando' NOT NULL,
	"tentativas" integer DEFAULT 1 NOT NULL,
	"erro" text,
	"enviado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notificacao_chave_unique" UNIQUE("chave"),
	CONSTRAINT "notificacao_canal" CHECK ("notificacao"."canal" in ('email', 'whatsapp')),
	CONSTRAINT "notificacao_status" CHECK ("notificacao"."status" in ('enviando', 'enviado', 'bloqueado', 'erro'))
);
--> statement-breakpoint
ALTER TABLE "carrinho" ADD COLUMN "cliente_id" uuid;--> statement-breakpoint
ALTER TABLE "notificacao" ADD CONSTRAINT "notificacao_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notificacao" ADD CONSTRAINT "notificacao_carrinho_id_carrinho_id_fk" FOREIGN KEY ("carrinho_id") REFERENCES "public"."carrinho"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notificacao" ADD CONSTRAINT "notificacao_cliente_id_cliente_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notificacao_criado" ON "notificacao" USING btree ("criado_em");--> statement-breakpoint
CREATE INDEX "notificacao_pedido" ON "notificacao" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "notificacao_cliente" ON "notificacao" USING btree ("cliente_id","evento","criado_em");--> statement-breakpoint
ALTER TABLE "carrinho" ADD CONSTRAINT "carrinho_cliente_id_cliente_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "carrinho_cliente" ON "carrinho" USING btree ("cliente_id");