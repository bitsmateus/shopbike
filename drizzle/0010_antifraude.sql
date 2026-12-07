CREATE TABLE "analise_risco" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pedido_id" uuid NOT NULL,
	"momento" text NOT NULL,
	"nota" integer NOT NULL,
	"faixa" text NOT NULL,
	"sinais" jsonb NOT NULL,
	"motivos" jsonb NOT NULL,
	"ms" integer,
	"quem" text DEFAULT 'sistema' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "analise_risco_nota" CHECK ("analise_risco"."nota" between 0 and 100)
);
--> statement-breakpoint
CREATE TABLE "bloqueio" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tipo" text NOT NULL,
	"valor" text NOT NULL,
	"motivo" text DEFAULT '' NOT NULL,
	"origem" text DEFAULT 'manual' NOT NULL,
	"pedido_id" uuid,
	"usuario_id" uuid,
	"usuario_nome" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bloqueio_tipo" CHECK ("bloqueio"."tipo" in ('documento', 'email', 'telefone', 'endereco', 'aparelho', 'cartao')),
	CONSTRAINT "bloqueio_origem" CHECK ("bloqueio"."origem" in ('manual', 'pedido', 'chargeback'))
);
--> statement-breakpoint
CREATE TABLE "regra_risco" (
	"codigo" text PRIMARY KEY NOT NULL,
	"descricao" text NOT NULL,
	"peso" integer NOT NULL,
	"ativa" boolean DEFAULT true NOT NULL,
	"parametro" integer,
	"ordem" integer DEFAULT 0 NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_por" text,
	CONSTRAINT "regra_risco_peso" CHECK ("regra_risco"."peso" between -100 and 100),
	CONSTRAINT "regra_risco_parametro" CHECK ("regra_risco"."parametro" is null or "regra_risco"."parametro" >= 0)
);
--> statement-breakpoint
CREATE TABLE "vinculo" (
	"pedido_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"valor" text NOT NULL,
	"documento" text NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vinculo_pedido_id_tipo_valor_pk" PRIMARY KEY("pedido_id","tipo","valor")
);
--> statement-breakpoint
ALTER TABLE "pedido" ADD COLUMN "nota_risco" integer;--> statement-breakpoint
ALTER TABLE "pedido" ADD COLUMN "faixa_risco" text;--> statement-breakpoint
ALTER TABLE "analise_risco" ADD CONSTRAINT "analise_risco_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bloqueio" ADD CONSTRAINT "bloqueio_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bloqueio" ADD CONSTRAINT "bloqueio_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vinculo" ADD CONSTRAINT "vinculo_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "analise_risco_pedido" ON "analise_risco" USING btree ("pedido_id","criado_em");--> statement-breakpoint
CREATE UNIQUE INDEX "bloqueio_dado" ON "bloqueio" USING btree ("tipo","valor");--> statement-breakpoint
CREATE INDEX "vinculo_dado" ON "vinculo" USING btree ("tipo","valor");--> statement-breakpoint
CREATE INDEX "pedido_faixa_risco" ON "pedido" USING btree ("faixa_risco");--> statement-breakpoint
ALTER TABLE "pedido" ADD CONSTRAINT "pedido_nota_risco" CHECK ("pedido"."nota_risco" is null or "pedido"."nota_risco" between 0 and 100);