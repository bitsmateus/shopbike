ALTER TABLE "produto" ADD COLUMN "ativado_em" timestamp with time zone;--> statement-breakpoint
-- produtos já ativos: a data do cadastro serve de início para a vitrine "Lançamentos"
UPDATE "produto" SET "ativado_em" = "criado_em" WHERE "status" = 'ativo';
