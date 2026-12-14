CREATE TABLE "envio" (
	"pedido_id" uuid PRIMARY KEY NOT NULL,
	"nf" text,
	"separado_em" timestamp with time zone,
	"pronto_em" timestamp with time zone,
	"transportadora" text,
	"codigo" text,
	"enviado_em" timestamp with time zone,
	"entregue_em" timestamp with time zone,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "envio_nf" CHECK ("envio"."nf" is null or "envio"."nf" ~ '^[0-9]{1,9}$'),
	CONSTRAINT "envio_codigo" CHECK ("envio"."codigo" is null or length("envio"."codigo") between 3 and 40)
);
--> statement-breakpoint
ALTER TABLE "envio" ADD CONSTRAINT "envio_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE cascade ON UPDATE no action;