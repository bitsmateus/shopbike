CREATE TABLE "link_pagamento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token" text NOT NULL,
	"modo" text NOT NULL,
	"vendedor_id" uuid,
	"vendedor_nome" text NOT NULL,
	"cliente_nome" text NOT NULL,
	"cliente_whatsapp" text,
	"descricao" text DEFAULT '' NOT NULL,
	"subtotal_centavos" integer NOT NULL,
	"desconto_bp" integer DEFAULT 0 NOT NULL,
	"desconto_centavos" integer DEFAULT 0 NOT NULL,
	"entrega" text DEFAULT 'retirada' NOT NULL,
	"frete_centavos" integer DEFAULT 0 NOT NULL,
	"desconto_pix" boolean DEFAULT false NOT NULL,
	"parcelas_max" integer NOT NULL,
	"valido_ate" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'ativo' NOT NULL,
	"pedido_id" uuid,
	"cancelado_por" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "link_pagamento_token_unique" UNIQUE("token"),
	CONSTRAINT "link_pagamento_pedido_id_unique" UNIQUE("pedido_id"),
	CONSTRAINT "link_pagamento_modo" CHECK ("link_pagamento"."modo" in ('valor', 'produtos')),
	CONSTRAINT "link_pagamento_status_valido" CHECK ("link_pagamento"."status" in ('ativo', 'cancelado', 'expirado')),
	CONSTRAINT "link_pagamento_entrega" CHECK ("link_pagamento"."entrega" in ('retirada', 'envio')),
	CONSTRAINT "link_pagamento_valores" CHECK ("link_pagamento"."subtotal_centavos" > 0 and "link_pagamento"."desconto_centavos" >= 0 and "link_pagamento"."desconto_centavos" < "link_pagamento"."subtotal_centavos" and "link_pagamento"."frete_centavos" >= 0 and "link_pagamento"."desconto_bp" between 0 and 10000),
	CONSTRAINT "link_pagamento_parcelas" CHECK ("link_pagamento"."parcelas_max" between 1 and 21)
);
--> statement-breakpoint
CREATE TABLE "link_pagamento_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"link_id" uuid NOT NULL,
	"produto_id" uuid,
	"variacao_id" uuid NOT NULL,
	"sku" text NOT NULL,
	"nome" text NOT NULL,
	"variacao_texto" text DEFAULT '' NOT NULL,
	"qtd" integer NOT NULL,
	"preco_centavos" integer NOT NULL,
	"preco_de_centavos" integer,
	"peso_gramas" integer,
	CONSTRAINT "link_pagamento_item_valores" CHECK ("link_pagamento_item"."qtd" > 0 and "link_pagamento_item"."preco_centavos" > 0)
);
--> statement-breakpoint
ALTER TABLE "pedido" DROP CONSTRAINT "pedido_valores";--> statement-breakpoint
ALTER TABLE "pedido" DROP CONSTRAINT "pedido_total_confere";--> statement-breakpoint
ALTER TABLE "pedido" ADD COLUMN "desconto_vendedor_centavos" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pedido" ADD COLUMN "vendedor_id" uuid;--> statement-breakpoint
ALTER TABLE "link_pagamento" ADD CONSTRAINT "link_pagamento_vendedor_id_usuario_id_fk" FOREIGN KEY ("vendedor_id") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_pagamento" ADD CONSTRAINT "link_pagamento_pedido_id_pedido_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_pagamento_item" ADD CONSTRAINT "link_pagamento_item_link_id_link_pagamento_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."link_pagamento"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_pagamento_item" ADD CONSTRAINT "link_pagamento_item_produto_id_produto_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produto"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_pagamento_item" ADD CONSTRAINT "link_pagamento_item_variacao_id_variacao_id_fk" FOREIGN KEY ("variacao_id") REFERENCES "public"."variacao"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "link_pagamento_status" ON "link_pagamento" USING btree ("status");--> statement-breakpoint
CREATE INDEX "link_pagamento_vendedor" ON "link_pagamento" USING btree ("vendedor_id");--> statement-breakpoint
CREATE INDEX "link_pagamento_criado" ON "link_pagamento" USING btree ("criado_em");--> statement-breakpoint
CREATE INDEX "link_pagamento_item_link" ON "link_pagamento_item" USING btree ("link_id");--> statement-breakpoint
ALTER TABLE "pedido" ADD CONSTRAINT "pedido_vendedor_id_usuario_id_fk" FOREIGN KEY ("vendedor_id") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pedido_vendedor" ON "pedido" USING btree ("vendedor_id");--> statement-breakpoint
ALTER TABLE "pedido" ADD CONSTRAINT "pedido_valores" CHECK ("pedido"."subtotal_centavos" >= 0 and "pedido"."frete_centavos" >= 0 and "pedido"."desconto_cupom_centavos" >= 0 and "pedido"."desconto_pagamento_centavos" >= 0 and "pedido"."desconto_vendedor_centavos" >= 0 and "pedido"."total_centavos" >= 0);--> statement-breakpoint
ALTER TABLE "pedido" ADD CONSTRAINT "pedido_total_confere" CHECK ("pedido"."total_centavos" = "pedido"."subtotal_centavos" - "pedido"."desconto_cupom_centavos" - "pedido"."desconto_pagamento_centavos" - "pedido"."desconto_vendedor_centavos" + "pedido"."frete_centavos");