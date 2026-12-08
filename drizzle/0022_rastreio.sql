CREATE TABLE "conversao_envio" (
	"pedido_id" uuid NOT NULL,
	"destino" text NOT NULL,
	"situacao" text DEFAULT 'pendente' NOT NULL,
	"tentativas" integer DEFAULT 0 NOT NULL,
	"ultimo_erro" text,
	"proxima_tentativa" timestamp with time zone DEFAULT now(),
	"enviado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversao_envio_pedido_id_destino_pk" PRIMARY KEY("pedido_id","destino"),
	CONSTRAINT "conversao_envio_destino" CHECK ("conversao_envio"."destino" in ('meta', 'ga4')),
	CONSTRAINT "conversao_envio_situacao" CHECK ("conversao_envio"."situacao" in ('pendente', 'enviado', 'erro'))
);
--> statement-breakpoint
ALTER TABLE "pedido" ADD COLUMN "rastreio" jsonb;--> statement-breakpoint
ALTER TABLE "conversao_envio" ADD CONSTRAINT "conversao_envio_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversao_envio_fila" ON "conversao_envio" USING btree ("situacao","proxima_tentativa");