CREATE TABLE "chargeback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pedido_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"valor_centavos" integer NOT NULL,
	"motivo" text NOT NULL,
	"recebido_em" timestamp with time zone NOT NULL,
	"situacao" text,
	"bloqueou_dados" boolean DEFAULT false NOT NULL,
	"usuario_id" uuid,
	"usuario_nome" text NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chargeback_tipo" CHECK ("chargeback"."tipo" in ('chargeback', 'fraude')),
	CONSTRAINT "chargeback_valor" CHECK ("chargeback"."valor_centavos" > 0),
	CONSTRAINT "chargeback_situacao" CHECK ("chargeback"."situacao" is null or "chargeback"."situacao" in ('em_disputa', 'perdido', 'ganho'))
);
--> statement-breakpoint
CREATE TABLE "decisao_risco" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pedido_id" uuid NOT NULL,
	"acao" text NOT NULL,
	"motivo" text DEFAULT '' NOT NULL,
	"nota" integer,
	"status_antes" text NOT NULL,
	"espera_min" integer,
	"usuario_id" uuid,
	"usuario_nome" text NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "decisao_risco_acao" CHECK ("decisao_risco"."acao" in ('aprovar', 'pedir_documento', 'recusar', 'recusar_bloquear'))
);
--> statement-breakpoint
CREATE TABLE "documento_risco" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pedido_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"token_cifrado" text NOT NULL,
	"status" text DEFAULT 'pendente' NOT NULL,
	"recebidos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"solicitado_por" text NOT NULL,
	"solicitado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	"enviado_em" timestamp with time zone,
	"apagar_em" timestamp with time zone,
	"apagado_em" timestamp with time zone,
	CONSTRAINT "documento_risco_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "documento_risco_status" CHECK ("documento_risco"."status" in ('pendente', 'enviado', 'aprovado', 'recusado', 'cancelado'))
);
--> statement-breakpoint
ALTER TABLE "pedido" ADD COLUMN "risco_liberado_ate" integer;--> statement-breakpoint
ALTER TABLE "pedido" ADD COLUMN "estorno" text;--> statement-breakpoint
ALTER TABLE "pedido" ADD COLUMN "estorno_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chargeback" ADD CONSTRAINT "chargeback_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chargeback" ADD CONSTRAINT "chargeback_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decisao_risco" ADD CONSTRAINT "decisao_risco_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decisao_risco" ADD CONSTRAINT "decisao_risco_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento_risco" ADD CONSTRAINT "documento_risco_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chargeback_pedido" ON "chargeback" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "chargeback_recebido" ON "chargeback" USING btree ("recebido_em");--> statement-breakpoint
CREATE INDEX "decisao_risco_pedido" ON "decisao_risco" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "decisao_risco_criado" ON "decisao_risco" USING btree ("criado_em");--> statement-breakpoint
CREATE INDEX "documento_risco_pedido" ON "documento_risco" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "documento_risco_apagar" ON "documento_risco" USING btree ("apagar_em");--> statement-breakpoint
ALTER TABLE "pedido" ADD CONSTRAINT "pedido_estorno" CHECK ("pedido"."estorno" is null or "pedido"."estorno" in ('pendente', 'feito'));