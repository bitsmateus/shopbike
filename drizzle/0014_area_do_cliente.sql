CREATE TABLE "cliente_codigo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cliente_id" uuid NOT NULL,
	"finalidade" text NOT NULL,
	"codigo_hash" text NOT NULL,
	"email" text NOT NULL,
	"senha_hash" text,
	"tentativas" integer DEFAULT 0 NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	"usado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cliente_codigo_finalidade" CHECK ("cliente_codigo"."finalidade" in ('entrar', 'cadastro', 'email'))
);
--> statement-breakpoint
CREATE TABLE "cliente_consentimento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cliente_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"aceito" boolean NOT NULL,
	"origem" text NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cliente_endereco" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cliente_id" uuid NOT NULL,
	"apelido" text DEFAULT '' NOT NULL,
	"destinatario" text NOT NULL,
	"cep" text NOT NULL,
	"logradouro" text NOT NULL,
	"numero" text NOT NULL,
	"complemento" text DEFAULT '' NOT NULL,
	"bairro" text NOT NULL,
	"cidade" text NOT NULL,
	"uf" text NOT NULL,
	"principal" boolean DEFAULT false NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cliente_sessao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"cliente_id" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	CONSTRAINT "cliente_sessao_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "cliente_solicitacao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cliente_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"status" text DEFAULT 'aberta' NOT NULL,
	"observacao" text DEFAULT '' NOT NULL,
	"concluido_por" uuid,
	"concluido_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cliente_solicitacao_tipo" CHECK ("cliente_solicitacao"."tipo" in ('exportar', 'excluir'))
);
--> statement-breakpoint
CREATE TABLE "favorito" (
	"cliente_id" uuid NOT NULL,
	"produto_id" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favorito_cliente_id_produto_id_pk" PRIMARY KEY("cliente_id","produto_id")
);
--> statement-breakpoint
ALTER TABLE "cliente" ADD COLUMN "nascimento" text;--> statement-breakpoint
ALTER TABLE "cliente" ADD COLUMN "senha_hash" text;--> statement-breakpoint
ALTER TABLE "cliente" ADD COLUMN "emails_confirmados" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "cliente" ADD COLUMN "tentativas_falhas" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "cliente" ADD COLUMN "bloqueado_ate" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cliente" ADD COLUMN "marketing_email" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cliente" ADD COLUMN "marketing_whatsapp" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cliente" ADD COLUMN "anonimizado_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cliente" ADD COLUMN "atualizado_em" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "cliente_codigo" ADD CONSTRAINT "cliente_codigo_cliente_id_cliente_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cliente_consentimento" ADD CONSTRAINT "cliente_consentimento_cliente_id_cliente_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cliente_endereco" ADD CONSTRAINT "cliente_endereco_cliente_id_cliente_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cliente_sessao" ADD CONSTRAINT "cliente_sessao_cliente_id_cliente_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cliente_solicitacao" ADD CONSTRAINT "cliente_solicitacao_cliente_id_cliente_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cliente_solicitacao" ADD CONSTRAINT "cliente_solicitacao_concluido_por_usuario_id_fk" FOREIGN KEY ("concluido_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorito" ADD CONSTRAINT "favorito_cliente_id_cliente_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorito" ADD CONSTRAINT "favorito_produto_id_produto_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produto"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cliente_codigo_cliente" ON "cliente_codigo" USING btree ("cliente_id","criado_em");--> statement-breakpoint
CREATE INDEX "cliente_consentimento_cliente" ON "cliente_consentimento" USING btree ("cliente_id","criado_em");--> statement-breakpoint
CREATE INDEX "cliente_endereco_cliente" ON "cliente_endereco" USING btree ("cliente_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cliente_endereco_principal" ON "cliente_endereco" USING btree ("cliente_id") WHERE "cliente_endereco"."principal";--> statement-breakpoint
CREATE INDEX "cliente_sessao_cliente" ON "cliente_sessao" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "cliente_solicitacao_status" ON "cliente_solicitacao" USING btree ("status");--> statement-breakpoint
CREATE INDEX "favorito_produto" ON "favorito" USING btree ("produto_id");--> statement-breakpoint
CREATE INDEX "cliente_email" ON "cliente" USING btree (lower("email"));