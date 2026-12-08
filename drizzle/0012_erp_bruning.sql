CREATE TABLE "erp_venda" (
	"pedido_id" uuid PRIMARY KEY NOT NULL,
	"situacao" text DEFAULT 'pendente' NOT NULL,
	"id_venda" text,
	"tentativas" integer DEFAULT 0 NOT NULL,
	"ultimo_erro" text,
	"proxima_tentativa" timestamp with time zone DEFAULT now(),
	"enviado_em" timestamp with time zone,
	"emitida_em" timestamp with time zone,
	"consultado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "erp_venda_situacao_valida" CHECK ("erp_venda"."situacao" in ('pendente', 'enviado', 'emitida', 'cancelada', 'erro'))
);
--> statement-breakpoint
CREATE TABLE "integracao_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"servico" text NOT NULL,
	"operacao" text NOT NULL,
	"pedido_id" uuid,
	"resultado" text NOT NULL,
	"mensagem" text NOT NULL,
	"detalhe" jsonb,
	"ms" integer,
	"quem" text DEFAULT 'sistema' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integracao_log_resultado" CHECK ("integracao_log"."resultado" in ('ok', 'aviso', 'erro'))
);
--> statement-breakpoint
ALTER TABLE "produto" ADD COLUMN "erp_dados" jsonb;--> statement-breakpoint
ALTER TABLE "variacao" ADD COLUMN "codigo_erp" text;--> statement-breakpoint
ALTER TABLE "variacao" ADD COLUMN "custo_centavos" integer;--> statement-breakpoint
ALTER TABLE "erp_venda" ADD CONSTRAINT "erp_venda_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integracao_log" ADD CONSTRAINT "integracao_log_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "erp_venda_situacao" ON "erp_venda" USING btree ("situacao");--> statement-breakpoint
CREATE INDEX "integracao_log_criado" ON "integracao_log" USING btree ("criado_em");--> statement-breakpoint
CREATE INDEX "integracao_log_servico" ON "integracao_log" USING btree ("servico","operacao","criado_em");--> statement-breakpoint
ALTER TABLE "variacao" ADD CONSTRAINT "variacao_codigo_erp_unique" UNIQUE("codigo_erp");