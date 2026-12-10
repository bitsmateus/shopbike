CREATE TABLE "pagamento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pedido_id" uuid NOT NULL,
	"gateway" text DEFAULT 'rede' NOT NULL,
	"referencia" text NOT NULL,
	"valor_centavos" integer NOT NULL,
	"parcelas" integer NOT NULL,
	"status" text DEFAULT 'enviando' NOT NULL,
	"bin" text NOT NULL,
	"final" text NOT NULL,
	"titular_confere" boolean NOT NULL,
	"tres_ds" boolean DEFAULT false NOT NULL,
	"tid" text,
	"nsu" text,
	"autorizacao" text,
	"codigo_retorno" text,
	"mensagem_retorno" text,
	"recusa_parcelas" boolean DEFAULT false NOT NULL,
	"tentativas_acerto" integer DEFAULT 0 NOT NULL,
	"proximo_acerto_em" timestamp with time zone,
	"capturado_em" timestamp with time zone,
	"cancelado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pagamento_referencia_unique" UNIQUE("referencia"),
	CONSTRAINT "pagamento_status_valido" CHECK ("pagamento"."status" in ('enviando', 'autenticando', 'autorizado', 'capturado', 'cancelado', 'recusado', 'desconhecido', 'abandonado', 'erro')),
	CONSTRAINT "pagamento_valor" CHECK ("pagamento"."valor_centavos" > 0),
	CONSTRAINT "pagamento_parcelas" CHECK ("pagamento"."parcelas" between 1 and 21),
	CONSTRAINT "pagamento_cartao" CHECK ("pagamento"."bin" ~ '^[0-9]{6}$' and "pagamento"."final" ~ '^[0-9]{4}$')
);
--> statement-breakpoint
ALTER TABLE "pagamento" ADD CONSTRAINT "pagamento_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pagamento_pedido" ON "pagamento" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "pagamento_status" ON "pagamento" USING btree ("status");