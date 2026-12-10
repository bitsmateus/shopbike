ALTER TABLE "pagamento" ADD COLUMN "grupo" text;--> statement-breakpoint
UPDATE "pagamento" SET "grupo" = "referencia" WHERE "grupo" IS NULL;--> statement-breakpoint
ALTER TABLE "pagamento" ALTER COLUMN "grupo" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "pagamento" ADD COLUMN "url_autenticacao" text;--> statement-breakpoint
CREATE INDEX "pagamento_grupo" ON "pagamento" USING btree ("grupo");
