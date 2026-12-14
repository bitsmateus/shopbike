ALTER TABLE "pagamento" ADD COLUMN "pix_centavos" integer;--> statement-breakpoint
ALTER TABLE "pagamento_pix" ADD COLUMN "grupo" text;--> statement-breakpoint
CREATE INDEX "pagamento_pix_grupo" ON "pagamento_pix" USING btree ("grupo");--> statement-breakpoint
ALTER TABLE "pagamento" ADD CONSTRAINT "pagamento_pix_centavos" CHECK ("pagamento"."pix_centavos" is null or "pagamento"."pix_centavos" > 0);