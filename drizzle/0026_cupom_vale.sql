ALTER TABLE "cupom" ADD COLUMN "vale" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- vales já gerados por trocas (decisão de 10/12/2026: o saldo de uma compra menor vira vale novo)
UPDATE "cupom" SET "vale" = true WHERE "id" IN (SELECT "cupom_id" FROM "troca" WHERE "cupom_id" IS NOT NULL);
