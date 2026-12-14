CREATE TABLE "pagamento_pix" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pedido_id" uuid NOT NULL,
	"referencia" text NOT NULL,
	"tid" text,
	"valor_centavos" integer NOT NULL,
	"status" text DEFAULT 'gerando' NOT NULL,
	"copia_e_cola" text,
	"vence_em" timestamp with time zone NOT NULL,
	"pago_em" timestamp with time zone,
	"pagador_documento" text,
	"codigo_retorno" text,
	"mensagem_retorno" text,
	"consultado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pagamento_pix_referencia_unique" UNIQUE("referencia"),
	CONSTRAINT "pagamento_pix_tid_unique" UNIQUE("tid"),
	CONSTRAINT "pagamento_pix_status_valido" CHECK ("pagamento_pix"."status" in ('gerando', 'pendente', 'pago', 'expirado', 'cancelado', 'erro')),
	CONSTRAINT "pagamento_pix_valor" CHECK ("pagamento_pix"."valor_centavos" > 0)
);
--> statement-breakpoint
ALTER TABLE "pagamento_pix" ADD CONSTRAINT "pagamento_pix_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pagamento_pix_pedido" ON "pagamento_pix" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "pagamento_pix_status" ON "pagamento_pix" USING btree ("status");