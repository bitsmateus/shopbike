CREATE SEQUENCE "public"."pedido_numero" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 100001 CACHE 1;--> statement-breakpoint
CREATE TABLE "carrinho" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cupom_codigo" text,
	"cep" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "carrinho_item" (
	"carrinho_id" uuid NOT NULL,
	"variacao_id" uuid NOT NULL,
	"qtd" integer NOT NULL,
	"adicionado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "carrinho_item_carrinho_id_variacao_id_pk" PRIMARY KEY("carrinho_id","variacao_id"),
	CONSTRAINT "carrinho_item_qtd" CHECK ("carrinho_item"."qtd" between 1 and 99)
);
--> statement-breakpoint
CREATE TABLE "cliente" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tipo" text NOT NULL,
	"documento" text NOT NULL,
	"nome" text NOT NULL,
	"email" text NOT NULL,
	"whatsapp" text NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cliente_documento_unique" UNIQUE("documento")
);
--> statement-breakpoint
CREATE TABLE "cupom" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"codigo" text NOT NULL,
	"descricao" text DEFAULT '' NOT NULL,
	"tipo" text NOT NULL,
	"valor" integer DEFAULT 0 NOT NULL,
	"abrangencia" text DEFAULT 'todos' NOT NULL,
	"alvo_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"minimo_centavos" integer DEFAULT 0 NOT NULL,
	"limite_usos" integer,
	"usos_por_documento" integer,
	"primeira_compra" boolean DEFAULT false NOT NULL,
	"acumula_pix" boolean DEFAULT false NOT NULL,
	"inicio" timestamp with time zone,
	"fim" timestamp with time zone,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cupom_codigo_unique" UNIQUE("codigo"),
	CONSTRAINT "cupom_tipo" CHECK ("cupom"."tipo" in ('percentual', 'valor', 'frete_gratis')),
	CONSTRAINT "cupom_abrangencia" CHECK ("cupom"."abrangencia" in ('todos', 'categoria', 'marca', 'produtos')),
	CONSTRAINT "cupom_valor" CHECK (("cupom"."tipo" = 'percentual' and "cupom"."valor" between 1 and 90) or ("cupom"."tipo" = 'valor' and "cupom"."valor" > 0) or "cupom"."tipo" = 'frete_gratis'),
	CONSTRAINT "cupom_limites" CHECK ("cupom"."minimo_centavos" >= 0 and coalesce("cupom"."limite_usos", 1) > 0 and coalesce("cupom"."usos_por_documento", 1) > 0)
);
--> statement-breakpoint
CREATE TABLE "frete_faixa" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"forma_id" uuid NOT NULL,
	"nome" text DEFAULT '' NOT NULL,
	"cep_inicio" integer NOT NULL,
	"cep_fim" integer NOT NULL,
	"valor_centavos" integer NOT NULL,
	"peso_incluido_gramas" integer DEFAULT 0 NOT NULL,
	"adicional_por_kg_centavos" integer DEFAULT 0 NOT NULL,
	"prazo_dias" integer NOT NULL,
	CONSTRAINT "frete_faixa_cep" CHECK ("frete_faixa"."cep_inicio" between 1000000 and 99999999 and "frete_faixa"."cep_fim" between "frete_faixa"."cep_inicio" and 99999999),
	CONSTRAINT "frete_faixa_valores" CHECK ("frete_faixa"."valor_centavos" >= 0 and "frete_faixa"."peso_incluido_gramas" >= 0 and "frete_faixa"."adicional_por_kg_centavos" >= 0 and "frete_faixa"."prazo_dias" between 0 and 90)
);
--> statement-breakpoint
CREATE TABLE "frete_forma" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nome" text NOT NULL,
	"tipo" text NOT NULL,
	"prazo_texto" text DEFAULT '' NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"ordem" integer DEFAULT 0 NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "frete_forma_tipo" CHECK ("frete_forma"."tipo" in ('retirada', 'tabela'))
);
--> statement-breakpoint
CREATE TABLE "frete_gratis" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nome" text NOT NULL,
	"forma_id" uuid NOT NULL,
	"cep_inicio" integer,
	"cep_fim" integer,
	"minimo_centavos" integer DEFAULT 0 NOT NULL,
	"somente_bicicletas" boolean DEFAULT false NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	CONSTRAINT "frete_gratis_cep" CHECK (("frete_gratis"."cep_inicio" is null and "frete_gratis"."cep_fim" is null) or ("frete_gratis"."cep_inicio" is not null and "frete_gratis"."cep_fim" >= "frete_gratis"."cep_inicio")),
	CONSTRAINT "frete_gratis_minimo" CHECK ("frete_gratis"."minimo_centavos" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pedido" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"numero" integer DEFAULT nextval('pedido_numero') NOT NULL,
	"token" text NOT NULL,
	"canal" text DEFAULT 'site' NOT NULL,
	"cliente_id" uuid NOT NULL,
	"contato" jsonb NOT NULL,
	"entrega" jsonb,
	"cobranca" jsonb,
	"aceita_whatsapp" boolean DEFAULT false NOT NULL,
	"frete_forma_id" uuid,
	"frete_nome" text NOT NULL,
	"frete_tipo" text NOT NULL,
	"frete_prazo" text DEFAULT '' NOT NULL,
	"frete_centavos" integer NOT NULL,
	"subtotal_centavos" integer NOT NULL,
	"desconto_cupom_centavos" integer DEFAULT 0 NOT NULL,
	"desconto_pagamento_centavos" integer DEFAULT 0 NOT NULL,
	"total_centavos" integer NOT NULL,
	"cupom_id" uuid,
	"cupom_codigo" text,
	"forma_pagamento" text NOT NULL,
	"parcelas" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'aguardando_pagamento' NOT NULL,
	"expira_em" timestamp with time zone,
	"pago_em" timestamp with time zone,
	"ip" text,
	"navegador" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pedido_numero_unique" UNIQUE("numero"),
	CONSTRAINT "pedido_token_unique" UNIQUE("token"),
	CONSTRAINT "pedido_status_valido" CHECK ("pedido"."status" in ('aguardando_pagamento', 'em_analise', 'pago', 'em_separacao', 'faturado', 'autorizado', 'enviado', 'entregue', 'cancelado', 'bloqueado')),
	CONSTRAINT "pedido_forma_valida" CHECK ("pedido"."forma_pagamento" in ('pix', 'cartao')),
	CONSTRAINT "pedido_valores" CHECK ("pedido"."subtotal_centavos" >= 0 and "pedido"."frete_centavos" >= 0 and "pedido"."desconto_cupom_centavos" >= 0 and "pedido"."desconto_pagamento_centavos" >= 0 and "pedido"."total_centavos" >= 0),
	CONSTRAINT "pedido_total_confere" CHECK ("pedido"."total_centavos" = "pedido"."subtotal_centavos" - "pedido"."desconto_cupom_centavos" - "pedido"."desconto_pagamento_centavos" + "pedido"."frete_centavos"),
	CONSTRAINT "pedido_parcelas" CHECK ("pedido"."parcelas" between 1 and 21)
);
--> statement-breakpoint
CREATE TABLE "pedido_historico" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pedido_id" uuid NOT NULL,
	"de" text,
	"para" text NOT NULL,
	"motivo" text DEFAULT '' NOT NULL,
	"quem" text NOT NULL,
	"usuario_id" uuid,
	"quando" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pedido_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pedido_id" uuid NOT NULL,
	"produto_id" uuid,
	"variacao_id" uuid,
	"sku" text NOT NULL,
	"nome" text NOT NULL,
	"variacao_texto" text DEFAULT '' NOT NULL,
	"qtd" integer NOT NULL,
	"preco_unitario_centavos" integer NOT NULL,
	"preco_de_centavos" integer,
	"desconto_centavos" integer DEFAULT 0 NOT NULL,
	"peso_gramas" integer,
	CONSTRAINT "pedido_item_valores" CHECK ("pedido_item"."qtd" > 0 and "pedido_item"."preco_unitario_centavos" >= 0 and "pedido_item"."desconto_centavos" >= 0)
);
--> statement-breakpoint
ALTER TABLE "carrinho_item" ADD CONSTRAINT "carrinho_item_carrinho_id_carrinho_id_fk" FOREIGN KEY ("carrinho_id") REFERENCES "public"."carrinho"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "carrinho_item" ADD CONSTRAINT "carrinho_item_variacao_id_variacao_id_fk" FOREIGN KEY ("variacao_id") REFERENCES "public"."variacao"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frete_faixa" ADD CONSTRAINT "frete_faixa_forma_id_frete_forma_id_fk" FOREIGN KEY ("forma_id") REFERENCES "public"."frete_forma"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frete_gratis" ADD CONSTRAINT "frete_gratis_forma_id_frete_forma_id_fk" FOREIGN KEY ("forma_id") REFERENCES "public"."frete_forma"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedido" ADD CONSTRAINT "pedido_cliente_id_cliente_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedido" ADD CONSTRAINT "pedido_frete_forma_id_frete_forma_id_fk" FOREIGN KEY ("frete_forma_id") REFERENCES "public"."frete_forma"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedido" ADD CONSTRAINT "pedido_cupom_id_cupom_id_fk" FOREIGN KEY ("cupom_id") REFERENCES "public"."cupom"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedido_historico" ADD CONSTRAINT "pedido_historico_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedido_historico" ADD CONSTRAINT "pedido_historico_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedido_item" ADD CONSTRAINT "pedido_item_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedido_item" ADD CONSTRAINT "pedido_item_produto_id_produto_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produto"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedido_item" ADD CONSTRAINT "pedido_item_variacao_id_variacao_id_fk" FOREIGN KEY ("variacao_id") REFERENCES "public"."variacao"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "carrinho_atualizado" ON "carrinho" USING btree ("atualizado_em");--> statement-breakpoint
CREATE INDEX "frete_faixa_forma" ON "frete_faixa" USING btree ("forma_id");--> statement-breakpoint
CREATE INDEX "pedido_status" ON "pedido" USING btree ("status");--> statement-breakpoint
CREATE INDEX "pedido_cliente" ON "pedido" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "pedido_criado" ON "pedido" USING btree ("criado_em");--> statement-breakpoint
CREATE INDEX "pedido_expira" ON "pedido" USING btree ("expira_em");--> statement-breakpoint
CREATE INDEX "pedido_cupom" ON "pedido" USING btree ("cupom_id");--> statement-breakpoint
CREATE INDEX "pedido_historico_pedido" ON "pedido_historico" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "pedido_item_pedido" ON "pedido_item" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "pedido_item_produto" ON "pedido_item" USING btree ("produto_id");--> statement-breakpoint
-- retirada na loja de partida (texto do protótipo, a confirmar com a ShopBike); as tabelas de frete se cadastram no painel
INSERT INTO "frete_forma" ("nome", "tipo", "prazo_texto", "ordem") VALUES ('Retirar na loja (Tubarão/SC)', 'retirada', 'Pronta para retirar em até 1 dia útil, já montada', 0);
