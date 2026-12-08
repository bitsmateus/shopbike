CREATE TABLE "crm_venda" (
	"pedido_id" uuid PRIMARY KEY NOT NULL,
	"situacao" text DEFAULT 'pendente' NOT NULL,
	"oportunidade_id" text,
	"tentativas" integer DEFAULT 0 NOT NULL,
	"ultimo_erro" text,
	"proxima_tentativa" timestamp with time zone DEFAULT now(),
	"enviado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "crm_venda_situacao_valida" CHECK ("crm_venda"."situacao" in ('pendente', 'enviado', 'erro', 'ignorado'))
);
--> statement-breakpoint
ALTER TABLE "lead" DROP CONSTRAINT "lead_crm";--> statement-breakpoint
ALTER TABLE "lead" ADD COLUMN "crm_tentativas" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "lead" ADD COLUMN "crm_proxima_tentativa" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "crm_venda" ADD CONSTRAINT "crm_venda_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "crm_venda_situacao" ON "crm_venda" USING btree ("situacao","proxima_tentativa");--> statement-breakpoint
ALTER TABLE "lead" ADD CONSTRAINT "lead_crm" CHECK ("lead"."crm_status" in ('pendente', 'enviado', 'erro', 'ignorado'));