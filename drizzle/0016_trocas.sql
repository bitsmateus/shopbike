CREATE SEQUENCE "public"."troca_numero" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1001 CACHE 1;--> statement-breakpoint
CREATE TABLE "troca" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"numero" integer DEFAULT nextval('troca_numero') NOT NULL,
	"pedido_id" uuid NOT NULL,
	"cliente_id" uuid,
	"tipo" text NOT NULL,
	"motivo_id" uuid,
	"motivo" text NOT NULL,
	"descricao" text DEFAULT '' NOT NULL,
	"origem" text NOT NULL,
	"status" text DEFAULT 'solicitada' NOT NULL,
	"resolucao" text,
	"valor_centavos" integer NOT NULL,
	"credito_centavos" integer,
	"cupom_id" uuid,
	"reversa" text DEFAULT '' NOT NULL,
	"recusa" text DEFAULT '' NOT NULL,
	"observacao" text DEFAULT '' NOT NULL,
	"criado_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"concluido_em" timestamp with time zone,
	CONSTRAINT "troca_numero_unique" UNIQUE("numero"),
	CONSTRAINT "troca_tipo" CHECK ("troca"."tipo" in ('troca', 'devolucao')),
	CONSTRAINT "troca_origem" CHECK ("troca"."origem" in ('cliente', 'painel')),
	CONSTRAINT "troca_status_valido" CHECK ("troca"."status" in ('solicitada', 'aprovada', 'recebida', 'concluida', 'recusada')),
	CONSTRAINT "troca_resolucao" CHECK ("troca"."resolucao" is null or "troca"."resolucao" in ('troca', 'vale', 'estorno')),
	CONSTRAINT "troca_valores" CHECK ("troca"."valor_centavos" >= 0 and coalesce("troca"."credito_centavos", 0) >= 0)
);
--> statement-breakpoint
CREATE TABLE "troca_historico" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"troca_id" uuid NOT NULL,
	"de" text,
	"para" text NOT NULL,
	"quem" text NOT NULL,
	"usuario_id" uuid,
	"observacao" text DEFAULT '' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "troca_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"troca_id" uuid NOT NULL,
	"pedido_item_id" uuid NOT NULL,
	"variacao_id" uuid,
	"nome" text NOT NULL,
	"variacao_texto" text DEFAULT '' NOT NULL,
	"qtd" integer NOT NULL,
	"valor_centavos" integer NOT NULL,
	"voltou_estoque" boolean DEFAULT false NOT NULL,
	"substituta_id" uuid,
	"substituta_texto" text,
	CONSTRAINT "troca_item_qtd" CHECK ("troca_item"."qtd" > 0)
);
--> statement-breakpoint
CREATE TABLE "troca_motivo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nome" text NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"ordem" integer DEFAULT 0 NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "troca_motivo_nome_unique" UNIQUE("nome")
);
--> statement-breakpoint
ALTER TABLE "troca" ADD CONSTRAINT "troca_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "troca" ADD CONSTRAINT "troca_cliente_id_cliente_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "troca" ADD CONSTRAINT "troca_motivo_id_troca_motivo_id_fk" FOREIGN KEY ("motivo_id") REFERENCES "public"."troca_motivo"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "troca" ADD CONSTRAINT "troca_cupom_id_cupom_id_fk" FOREIGN KEY ("cupom_id") REFERENCES "public"."cupom"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "troca" ADD CONSTRAINT "troca_criado_por_usuario_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "troca_historico" ADD CONSTRAINT "troca_historico_troca_id_troca_id_fk" FOREIGN KEY ("troca_id") REFERENCES "public"."troca"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "troca_historico" ADD CONSTRAINT "troca_historico_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "troca_item" ADD CONSTRAINT "troca_item_troca_id_troca_id_fk" FOREIGN KEY ("troca_id") REFERENCES "public"."troca"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "troca_item" ADD CONSTRAINT "troca_item_pedido_item_id_pedido_item_id_fk" FOREIGN KEY ("pedido_item_id") REFERENCES "public"."pedido_item"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "troca_item" ADD CONSTRAINT "troca_item_variacao_id_variacao_id_fk" FOREIGN KEY ("variacao_id") REFERENCES "public"."variacao"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "troca_item" ADD CONSTRAINT "troca_item_substituta_id_variacao_id_fk" FOREIGN KEY ("substituta_id") REFERENCES "public"."variacao"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "troca_pedido" ON "troca" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "troca_cliente" ON "troca" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "troca_status" ON "troca" USING btree ("status","criado_em");--> statement-breakpoint
CREATE INDEX "troca_historico_troca" ON "troca_historico" USING btree ("troca_id","criado_em");--> statement-breakpoint
CREATE INDEX "troca_item_troca" ON "troca_item" USING btree ("troca_id");--> statement-breakpoint
CREATE INDEX "troca_item_pedido_item" ON "troca_item" USING btree ("pedido_item_id");--> statement-breakpoint
INSERT INTO "troca_motivo" ("nome", "ordem") VALUES ('Tamanho não serviu', 1), ('Arrependimento (7 dias)', 2), ('Produto com defeito', 3), ('Avaria no transporte', 4), ('Produto diferente do anunciado', 5) ON CONFLICT ("nome") DO NOTHING;
