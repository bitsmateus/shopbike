CREATE TABLE "auditoria" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quando" timestamp with time zone DEFAULT now() NOT NULL,
	"categoria" text NOT NULL,
	"acao" text NOT NULL,
	"descricao" text NOT NULL,
	"usuario_id" uuid,
	"usuario_nome" text,
	"alvo" text,
	"detalhe" jsonb,
	"ip" text,
	"sucesso" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "perfil" (
	"nome" text PRIMARY KEY NOT NULL,
	"permissoes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"desconto_max" integer,
	"sistema" boolean DEFAULT false NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "redefinicao_senha" ADD COLUMN "tipo" text DEFAULT 'redefinicao' NOT NULL;--> statement-breakpoint
-- os 5 perfis aprovados em 07/12/2026 (antes da chave estrangeira em usuario.perfil)
INSERT INTO "perfil" ("nome", "permissoes", "desconto_max", "sistema") VALUES
  ('Administrador', '["pedidos.ver","pedidos.alterar","pagamentos.estornar","expedicao","trocas","clientes","catalogo","marketing","links","antifraude.fila","antifraude.regras","relatorios","usuarios"]'::jsonb, NULL, true),
  ('Operação/expedição', '["pedidos.ver","pedidos.alterar","expedicao","trocas","clientes"]'::jsonb, NULL, false),
  ('Cadastro/catálogo', '["catalogo","marketing"]'::jsonb, NULL, false),
  ('Vendedor', '["links","vendas.proprias","clientes"]'::jsonb, 5, false),
  ('Analista de risco', '["pedidos.ver","antifraude.fila","antifraude.regras"]'::jsonb, NULL, false)
ON CONFLICT ("nome") DO NOTHING;--> statement-breakpoint
ALTER TABLE "auditoria" ADD CONSTRAINT "auditoria_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auditoria_quando" ON "auditoria" USING btree ("quando");--> statement-breakpoint
CREATE INDEX "auditoria_usuario" ON "auditoria" USING btree ("usuario_id");--> statement-breakpoint
ALTER TABLE "usuario" ADD CONSTRAINT "usuario_perfil_perfil_nome_fk" FOREIGN KEY ("perfil") REFERENCES "public"."perfil"("nome") ON DELETE no action ON UPDATE cascade;