CREATE TABLE "aviso_estoque" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"variacao_id" uuid NOT NULL,
	"email" text NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"avisado_em" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "lead" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nome" text DEFAULT '' NOT NULL,
	"email" text,
	"whatsapp" text,
	"origem" text NOT NULL,
	"interesse" text DEFAULT '' NOT NULL,
	"pagina" text DEFAULT '' NOT NULL,
	"consentimento" text NOT NULL,
	"crm_status" text DEFAULT 'pendente' NOT NULL,
	"crm_erro" text,
	"crm_enviado_em" timestamp with time zone,
	"ip_hash" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lead_contato" CHECK ("lead"."email" is not null or "lead"."whatsapp" is not null),
	CONSTRAINT "lead_origem" CHECK ("lead"."origem" in ('popup', 'rodape', 'avise_me', 'outro')),
	CONSTRAINT "lead_crm" CHECK ("lead"."crm_status" in ('pendente', 'enviado', 'erro'))
);
--> statement-breakpoint
ALTER TABLE "cupom" ADD COLUMN "automatico" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cupom" ADD COLUMN "vendedor_id" uuid;--> statement-breakpoint
ALTER TABLE "aviso_estoque" ADD CONSTRAINT "aviso_estoque_variacao_id_variacao_id_fk" FOREIGN KEY ("variacao_id") REFERENCES "public"."variacao"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "aviso_estoque_unico" ON "aviso_estoque" USING btree ("variacao_id","email") WHERE "aviso_estoque"."avisado_em" is null;--> statement-breakpoint
CREATE INDEX "aviso_estoque_pendente" ON "aviso_estoque" USING btree ("avisado_em");--> statement-breakpoint
CREATE UNIQUE INDEX "lead_email_unico" ON "lead" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "lead_whatsapp_unico" ON "lead" USING btree ("whatsapp");--> statement-breakpoint
CREATE INDEX "lead_criado" ON "lead" USING btree ("criado_em");--> statement-breakpoint
CREATE INDEX "lead_ip_hash" ON "lead" USING btree ("ip_hash","criado_em");--> statement-breakpoint
ALTER TABLE "cupom" ADD CONSTRAINT "cupom_vendedor_id_usuario_id_fk" FOREIGN KEY ("vendedor_id") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;